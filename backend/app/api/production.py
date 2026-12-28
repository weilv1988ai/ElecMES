from datetime import date, datetime
from functools import wraps
import random
import time

from flask import Blueprint, jsonify, request
from flask_login import current_user, login_required
from sqlalchemy.exc import IntegrityError, OperationalError

from app.api.auth import roles_required
from app.api.utils import integer, paginated, payload, required
from app.errors import BusinessError
from app.extensions import db
from app.models import (
    AssemblyBinding,
    AssemblyInstance,
    CompletionRecord,
    ComponentInstance,
    Defect,
    Scheme,
    StationInstance,
    StationRecord,
    WorkOrder,
)
from app.services import kms
from app.services.production import (
    allocate_sn,
    bind_component,
    pass_station,
    release_work_order,
    repair_defect,
    unbind_component,
    validate_manual_sn,
)

bp = Blueprint("production", __name__)


def retry_write(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        for attempt in range(8):
            try:
                return view(*args, **kwargs)
            except (IntegrityError, OperationalError):
                db.session.rollback()
                if attempt == 7:
                    raise
                time.sleep(0.025 * (attempt + 1) + random.uniform(0, 0.02))
        raise RuntimeError("unreachable")

    return wrapped


def apply_sn_search(query, model):
    if search := request.args.get("search", "").strip():
        query = query.filter(model.sn.ilike(f"%{search}%"))
    if status := request.args.get("status"):
        query = query.filter_by(status=status)
    return query


@bp.get("/component-instances")
@login_required
def components():
    query = apply_sn_search(ComponentInstance.query, ComponentInstance)
    if scheme_id := request.args.get("component_scheme_id", type=int):
        query = query.filter_by(component_scheme_id=scheme_id)
    return jsonify(paginated(query.order_by(ComponentInstance.id.desc()), lambda item: item.to_dict()))


@bp.post("/component-instances")
@roles_required("admin", "operator")
@retry_write
def create_component():
    data = payload()
    required(data, "component_scheme_id", "sn")
    scheme = db.get_or_404(Scheme, data["component_scheme_id"])
    if scheme.kind != "component" or scheme.status != "published":
        raise BusinessError("SCHEME_NOT_PUBLISHED", "A published component scheme is required")
    sn = data["sn"].strip()
    validate_manual_sn(scheme, sn)
    component = ComponentInstance(component_scheme=scheme, sn=sn)
    db.session.add(component)
    db.session.commit()
    return jsonify(component.to_dict()), 201


@bp.post("/component-instances/batch")
@roles_required("admin", "operator")
@retry_write
def create_component_batch():
    data = payload()
    required(data, "component_scheme_id", "quantity")
    scheme = db.get_or_404(Scheme, data["component_scheme_id"])
    if scheme.kind != "component" or scheme.status != "published":
        raise BusinessError("SCHEME_NOT_PUBLISHED", "A published component scheme is required")
    quantity = integer(data["quantity"], "quantity", 1)
    date_value = date.fromisoformat(data["date"]) if data.get("date") else date.today()
    serials = allocate_sn(scheme, "component", quantity, date_value)
    items = [ComponentInstance(component_scheme=scheme, sn=sn) for sn in serials]
    db.session.add_all(items)
    db.session.commit()
    return jsonify({"items": [item.to_dict() for item in items], "count": len(items)}), 201


@bp.get("/component-instances/<int:component_id>")
@login_required
def component_detail(component_id):
    return jsonify(db.get_or_404(ComponentInstance, component_id).to_dict(True))


@bp.patch("/component-instances/<int:component_id>")
@roles_required("admin", "operator")
def update_component(component_id):
    component = db.get_or_404(ComponentInstance, component_id)
    data = payload()
    if "status" in data:
        if data["status"] not in {"available", "hold"}:
            raise BusinessError("INVALID_STATUS", "Component status must be available or hold")
        if data["status"] == "available" and any(item.active for item in component.bindings):
            raise BusinessError("COMPONENT_BOUND", "Bound components must remain bound", 409)
        component.status = "bound" if data["status"] == "available" and any(item.active for item in component.bindings) else data["status"]
    db.session.commit()
    return jsonify(component.to_dict())


@bp.delete("/component-instances/<int:component_id>")
@roles_required("admin", "operator")
def delete_component(component_id):
    component = db.get_or_404(ComponentInstance, component_id)
    if component.bindings:
        raise BusinessError("COMPONENT_IN_USE", "Component has assembly history", 409)
    db.session.delete(component)
    db.session.commit()
    return jsonify({"ok": True})


@bp.get("/assembly-instances")
@login_required
def assemblies():
    query = apply_sn_search(AssemblyInstance.query, AssemblyInstance)
    if order_id := request.args.get("work_order_id", type=int):
        query = query.filter_by(work_order_id=order_id)
    return jsonify(paginated(query.order_by(AssemblyInstance.id.desc()), lambda item: item.to_dict()))


@bp.get("/assembly-instances/<int:assembly_id>")
@login_required
def assembly_detail(assembly_id):
    return jsonify(db.get_or_404(AssemblyInstance, assembly_id).to_dict(True))


@bp.post("/assembly-instances/<int:assembly_id>/bindings")
@roles_required("admin", "operator", "repair")
def bind(assembly_id):
    assembly = db.get_or_404(AssemblyInstance, assembly_id)
    data = payload()
    required(data, "component_sn", "station_instance_id")
    component = ComponentInstance.query.filter_by(sn=data["component_sn"].strip()).with_for_update().first()
    station = db.get_or_404(StationInstance, data["station_instance_id"])
    if not component:
        raise BusinessError("NOT_FOUND", "Component SN not found", 404)
    binding = bind_component(assembly, component, station, current_user)
    db.session.commit()
    return jsonify(binding.to_dict()), 201


@bp.post("/bindings/<int:binding_id>/unbind")
@roles_required("admin", "repair")
def unbind(binding_id):
    binding = db.get_or_404(AssemblyBinding, binding_id)
    unbind_component(binding)
    db.session.commit()
    return jsonify(binding.to_dict())


@bp.get("/work-orders")
@login_required
def work_orders():
    query = WorkOrder.query
    if search := request.args.get("search", "").strip():
        query = query.filter(WorkOrder.code.ilike(f"%{search}%"))
    if status := request.args.get("status"):
        query = query.filter_by(status=status)
    return jsonify(paginated(query.order_by(WorkOrder.id.desc()), lambda item: item.to_dict()))


@bp.post("/work-orders")
@roles_required("admin", "engineer")
def create_work_order():
    data = payload()
    required(data, "code", "assembly_scheme_id", "line_instance_id", "planned_quantity", "planned_date")
    scheme = db.get_or_404(Scheme, data["assembly_scheme_id"])
    if scheme.kind != "assembly":
        raise BusinessError("INVALID_SCHEME", "An assembly scheme is required")
    order = WorkOrder(
        code=data["code"].strip(),
        assembly_scheme=scheme,
        line_instance_id=data["line_instance_id"],
        planned_quantity=integer(data["planned_quantity"], "planned_quantity", 1),
        planned_date=date.fromisoformat(data["planned_date"]),
        status="draft",
    )
    db.session.add(order)
    db.session.commit()
    return jsonify(order.to_dict()), 201


@bp.get("/work-orders/<int:order_id>")
@login_required
def work_order_detail(order_id):
    return jsonify(db.get_or_404(WorkOrder, order_id).to_dict(True))


@bp.patch("/work-orders/<int:order_id>")
@roles_required("admin", "engineer")
def update_work_order(order_id):
    order = db.get_or_404(WorkOrder, order_id)
    data = payload()
    if data.get("status") == "cancelled":
        if order.status not in {"draft", "released"} or StationRecord.query.filter_by(work_order_id=order.id).count():
            raise BusinessError("INVALID_WORK_ORDER_STATE", "A started work order cannot be cancelled", 409)
        order.status = "cancelled"
    else:
        if order.status != "draft":
            raise BusinessError("INVALID_WORK_ORDER_STATE", "Only draft work orders can be edited", 409)
        for field in ("code", "assembly_scheme_id", "line_instance_id", "planned_quantity", "planned_date"):
            if field in data:
                value = date.fromisoformat(data[field]) if field == "planned_date" else data[field]
                setattr(order, field, value)
    db.session.commit()
    return jsonify(order.to_dict())


@bp.delete("/work-orders/<int:order_id>")
@roles_required("admin", "engineer")
def delete_work_order(order_id):
    order = db.get_or_404(WorkOrder, order_id)
    if order.status != "draft":
        raise BusinessError("INVALID_WORK_ORDER_STATE", "Only draft work orders can be deleted", 409)
    db.session.delete(order)
    db.session.commit()
    return jsonify({"ok": True})


@bp.post("/work-orders/<int:order_id>/release")
@roles_required("admin", "operator")
@retry_write
def release_order(order_id):
    order = db.session.get(WorkOrder, order_id, with_for_update=True)
    if not order:
        raise BusinessError("NOT_FOUND", "Resource not found", 404)
    release_work_order(order)
    db.session.commit()
    return jsonify(order.to_dict(True))


@bp.post("/production/pass")
@roles_required("admin", "operator")
def production_pass():
    data = payload()
    required(data, "assembly_sn", "station_instance_id", "result")
    assembly = AssemblyInstance.query.filter_by(sn=data["assembly_sn"].strip()).with_for_update().first()
    if not assembly:
        raise BusinessError("NOT_FOUND", "Assembly SN not found", 404)
    station = db.get_or_404(StationInstance, data["station_instance_id"])
    record = pass_station(
        assembly,
        station,
        data["result"],
        data.get("remark", ""),
        current_user,
        data.get("defect_type", ""),
        data.get("phenomenon", ""),
    )
    db.session.commit()
    return jsonify(record.to_dict()), 201


@bp.get("/station-records")
@login_required
def station_records():
    query = StationRecord.query.join(AssemblyInstance)
    if sn := request.args.get("assembly_sn"):
        query = query.filter(AssemblyInstance.sn.ilike(f"%{sn}%"))
    return jsonify(paginated(query.order_by(StationRecord.id.desc()), lambda item: item.to_dict()))


@bp.get("/defects")
@login_required
def defects():
    query = Defect.query.join(AssemblyInstance)
    if status := request.args.get("status"):
        query = query.filter(Defect.status == status)
    if search := request.args.get("search", "").strip():
        query = query.filter(AssemblyInstance.sn.ilike(f"%{search}%"))
    return jsonify(paginated(query.order_by(Defect.id.desc()), lambda item: item.to_dict()))


@bp.get("/defects/<int:defect_id>")
@login_required
def defect_detail(defect_id):
    return jsonify(db.get_or_404(Defect, defect_id).to_dict(True))


@bp.post("/defects/<int:defect_id>/repairs")
@roles_required("admin", "repair")
def repair(defect_id):
    defect = db.session.get(Defect, defect_id, with_for_update=True)
    if not defect:
        raise BusinessError("NOT_FOUND", "Resource not found", 404)
    data = payload()
    required(data, "reason", "action")
    record = repair_defect(defect, data["reason"], data["action"], data.get("close", False), current_user)
    db.session.commit()
    return jsonify(record.to_dict()), 201


@bp.post("/records/<kind>/<int:record_id>/verify")
@login_required
def verify_record(kind, record_id):
    model = StationRecord if kind == "station" else CompletionRecord if kind == "completion" else None
    if not model:
        raise BusinessError("NOT_FOUND", "Resource not found", 404)
    record = db.get_or_404(model, record_id)
    result = kms.verify(record.payload.encode(), record.signature, record.key_serial, "business")
    db.session.commit()
    return jsonify(result)


@bp.get("/dashboard")
@login_required
def dashboard():
    today = date.today()
    defect_count = Defect.query.filter_by(status="open").count()
    order_counts = {status: WorkOrder.query.filter_by(status=status).count() for status in ("draft", "released", "in_progress", "completed")}
    assembly_counts = {status: AssemblyInstance.query.filter_by(status=status).count() for status in ("pending", "in_progress", "defect", "completed")}
    return jsonify({
        "work_orders": order_counts,
        "assemblies": assembly_counts,
        "open_defects": defect_count,
        "today_station_records": StationRecord.query.filter(StationRecord.created_at >= datetime.combine(today, datetime.min.time())).count(),
    })
