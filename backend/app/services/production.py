import json
import re
from collections import Counter
from datetime import date, datetime, timezone

from app.errors import BusinessError
from app.extensions import db
from app.models import (
    AssemblyBinding,
    AssemblyInstance,
    AssemblyLine,
    CompletionRecord,
    ComponentInstance,
    Defect,
    RepairRecord,
    SnCounter,
    StationRecord,
    WorkOrder,
    WorkOrderBom,
    WorkOrderRoute,
)
from app.services.kms import sign
from sqlalchemy.exc import IntegrityError


def counter_for_update(kind, scheme_id, date_key):
    counter = SnCounter.query.filter_by(kind=kind, scheme_id=scheme_id, date_key=date_key).with_for_update().first()
    if counter:
        return counter
    try:
        with db.session.begin_nested():
            counter = SnCounter(kind=kind, scheme_id=scheme_id, date_key=date_key, next_value=1)
            db.session.add(counter)
            db.session.flush()
        return SnCounter.query.filter_by(kind=kind, scheme_id=scheme_id, date_key=date_key).with_for_update().first()
    except IntegrityError:
        return SnCounter.query.filter_by(kind=kind, scheme_id=scheme_id, date_key=date_key).with_for_update().first()


def allocate_sn(scheme, kind, quantity, date_value=None):
    date_value = date_value or date.today()
    date_key = date_value.strftime("%Y%m%d")
    if quantity < 1 or quantity > 9999:
        raise BusinessError("INVALID_QUANTITY", "Quantity must be between 1 and 9999")
    counter = counter_for_update(kind, scheme.id, date_key)
    start = counter.next_value
    end = start + quantity - 1
    if end > 9999:
        raise BusinessError("SN_EXHAUSTED", "Daily serial number capacity exceeded", 409)
    counter.next_value = end + 1
    return [f"{scheme.code}-{date_key}-{value:04d}" for value in range(start, end + 1)]


def validate_manual_sn(scheme, sn):
    match = re.fullmatch(rf"{re.escape(scheme.code)}-(\d{{8}})-(\d{{4}})", sn)
    if not match:
        raise BusinessError("INVALID_SN", "SN must follow schemeCode-YYYYMMDD-0000")
    try:
        date_value = datetime.strptime(match.group(1), "%Y%m%d").date()
    except ValueError as error:
        raise BusinessError("INVALID_SN", "SN contains an invalid date") from error
    if ComponentInstance.query.filter_by(sn=sn).first() or AssemblyInstance.query.filter_by(sn=sn).first():
        raise BusinessError("DUPLICATE_SN", "Serial number already exists", 409)
    counter = counter_for_update("component", scheme.id, match.group(1))
    counter.next_value = max(counter.next_value, int(match.group(2)) + 1)
    return date_value


def release_work_order(order):
    if order.status != "draft":
        raise BusinessError("INVALID_WORK_ORDER_STATE", "Only draft work orders can be released", 409)
    scheme = order.assembly_scheme
    line = order.line_instance
    if scheme.status != "published":
        raise BusinessError("SCHEME_NOT_PUBLISHED", "Assembly scheme must be published")
    if line.status != "active":
        raise BusinessError("LINE_NOT_ACTIVE", "Line instance must be active")
    if not AssemblyLine.query.filter_by(assembly_scheme_id=scheme.id, line_scheme_id=line.line_scheme_id).first():
        raise BusinessError("LINE_NOT_ALLOWED", "Assembly scheme is not allowed on this line")
    if not scheme.bom_items:
        raise BusinessError("BOM_REQUIRED", "BOM is required")
    stations = sorted((item for item in line.stations if item.enabled), key=lambda item: item.sequence)
    if not stations:
        raise BusinessError("ROUTE_REQUIRED", "At least one enabled station is required")
    for item in scheme.bom_items:
        order.bom_snapshot.append(WorkOrderBom(component_scheme_id=item.component_scheme_id, quantity=item.quantity))
    for index, station in enumerate(stations, 1):
        order.route_snapshot.append(WorkOrderRoute(
            station_instance_id=station.id,
            station_scheme_id=station.station_scheme_id,
            sequence=index,
            require_bom=station.station_scheme.require_bom,
        ))
    serials = allocate_sn(scheme, "assembly", order.planned_quantity)
    for sn in serials:
        order.assemblies.append(AssemblyInstance(
            sn=sn,
            assembly_scheme_id=scheme.id,
            status="pending",
            current_sequence=1,
        ))
    order.status = "released"
    order.released_at = datetime.now(timezone.utc)
    db.session.flush()


def active_bom_counts(assembly):
    return Counter(
        binding.component.component_scheme_id
        for binding in assembly.bindings
        if binding.active
    )


def assert_bom_complete(assembly):
    required = Counter({item.component_scheme_id: item.quantity for item in assembly.work_order.bom_snapshot})
    actual = active_bom_counts(assembly)
    missing = {str(key): quantity - actual[key] for key, quantity in required.items() if actual[key] < quantity}
    if missing:
        raise BusinessError("BOM_INCOMPLETE", "Required components are not fully bound", details={"missing": missing})


def bind_component(assembly, component, station, user):
    if assembly.status == "completed":
        raise BusinessError("INVALID_ASSEMBLY_STATE", "Completed assemblies cannot accept components", 409)
    if assembly.status == "defect" and not Defect.query.filter_by(assembly_id=assembly.id, status="open").first():
        raise BusinessError("INVALID_ASSEMBLY_STATE", "Assembly cannot accept components in its current state", 409)
    if component.status != "available" or any(item.active for item in component.bindings):
        raise BusinessError("COMPONENT_UNAVAILABLE", "Component is already bound or unavailable", 409)
    expected = next((item for item in assembly.work_order.bom_snapshot if item.component_scheme_id == component.component_scheme_id), None)
    if not expected:
        raise BusinessError("COMPONENT_NOT_IN_BOM", "Component scheme is not in the work order BOM")
    actual = active_bom_counts(assembly)[component.component_scheme_id]
    if actual >= expected.quantity:
        raise BusinessError("BOM_QUANTITY_EXCEEDED", "Component quantity exceeds BOM", 409)
    current_route = next((item for item in assembly.work_order.route_snapshot if item.sequence == assembly.current_sequence), None)
    if not current_route or current_route.station_instance_id != station.id or station.line_instance_id != assembly.work_order.line_instance_id:
        raise BusinessError("INVALID_BINDING_STATION", "Components must be bound at the current station")
    binding = AssemblyBinding(assembly=assembly, component=component, station_instance=station, bound_by=user.id)
    component.status = "bound"
    db.session.add(binding)
    db.session.flush()
    return binding


def unbind_component(binding):
    if not binding.active:
        raise BusinessError("BINDING_INACTIVE", "Binding is already inactive", 409)
    has_open_defect = Defect.query.filter_by(assembly_id=binding.assembly_id, status="open").count() > 0
    if not has_open_defect:
        raise BusinessError("DEFECT_REQUIRED", "Component removal requires an open defect", 409)
    binding.active = False
    binding.unbound_at = datetime.now(timezone.utc)
    binding.component.status = "available"
    db.session.flush()


def pass_station(assembly, station, result, remark, user, defect_type="", phenomenon=""):
    order = assembly.work_order
    if order.status not in {"released", "in_progress"}:
        raise BusinessError("INVALID_WORK_ORDER_STATE", "Work order is not active", 409)
    if assembly.status == "completed":
        raise BusinessError("ASSEMBLY_COMPLETED", "Assembly is already completed", 409)
    if not AssemblyLine.query.filter_by(assembly_scheme_id=order.assembly_scheme_id, line_scheme_id=order.line_instance.line_scheme_id).first():
        raise BusinessError("LINE_NOT_ALLOWED", "Assembly scheme is not allowed on this line")
    if station.line_instance_id != order.line_instance_id or not station.enabled:
        raise BusinessError("STATION_LINE_MISMATCH", "Station does not belong to the active line")
    route = next((item for item in order.route_snapshot if item.sequence == assembly.current_sequence), None)
    if not route or route.station_instance_id != station.id:
        raise BusinessError("STATION_SEQUENCE_MISMATCH", "Station is not the next required station")
    open_defect = Defect.query.filter_by(assembly_id=assembly.id, status="open").first()
    if open_defect:
        raise BusinessError("OPEN_DEFECT", "Open defects must be closed before passing a station", 409)
    if route.require_bom:
        assert_bom_complete(assembly)
    if result not in {"pass", "fail"}:
        raise BusinessError("INVALID_RESULT", "Result must be pass or fail")
    now = datetime.now(timezone.utc)
    payload = json.dumps({
        "assembly_sn": assembly.sn,
        "work_order": order.code,
        "station_instance_id": station.id,
        "sequence": route.sequence,
        "result": result,
        "remark": remark,
        "operator_id": user.id,
        "created_at": now.isoformat(),
    }, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    signed = sign(payload.encode(), source="station")
    record = StationRecord(
        assembly=assembly,
        work_order_id=order.id,
        station_instance=station,
        sequence=route.sequence,
        result=result,
        remark=remark,
        operator_id=user.id,
        created_at=now,
        payload=payload,
        signature=signed["signature"],
        key_serial=signed["key_serial"],
        algorithm=signed["algorithm"],
    )
    db.session.add(record)
    order.status = "in_progress"
    if result == "fail":
        if not defect_type or not phenomenon:
            raise BusinessError("DEFECT_DETAILS_REQUIRED", "Defect type and phenomenon are required for failed passes")
        assembly.status = "defect"
        db.session.add(Defect(
            assembly=assembly,
            station_record=record,
            defect_type=defect_type,
            phenomenon=phenomenon,
        ))
    else:
        is_last = route.sequence == max(item.sequence for item in order.route_snapshot)
        if is_last:
            assembly.status = "completed"
            assembly.completed_at = now
            completion_payload = json.dumps({
                "assembly_sn": assembly.sn,
                "work_order": order.code,
                "completed_at": now.isoformat(),
                "last_station_record_payload": payload,
            }, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
            completion_signature = sign(completion_payload.encode(), source="completion")
            db.session.add(CompletionRecord(
                assembly=assembly,
                completed_at=now,
                payload=completion_payload,
                signature=completion_signature["signature"],
                key_serial=completion_signature["key_serial"],
                algorithm=completion_signature["algorithm"],
            ))
            if all(item.status == "completed" for item in order.assemblies):
                order.status = "completed"
                order.completed_at = now
        else:
            assembly.status = "in_progress"
            assembly.current_sequence += 1
    db.session.flush()
    return record


def repair_defect(defect, reason, action, close, user):
    if defect.status == "closed":
        raise BusinessError("DEFECT_CLOSED", "Defect is already closed", 409)
    record = RepairRecord(defect=defect, reason=reason, action=action, operator_id=user.id)
    db.session.add(record)
    if close:
        defect.status = "closed"
        defect.closed_at = datetime.now(timezone.utc)
        defect.assembly.status = "in_progress"
    db.session.flush()
    return record
