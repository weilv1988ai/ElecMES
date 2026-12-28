from datetime import date
from decimal import Decimal, InvalidOperation

from flask import Blueprint, jsonify, request
from flask_login import current_user, login_required

from app.api.auth import roles_required
from app.api.utils import integer, paginated, payload, required
from app.errors import BusinessError
from app.extensions import db
from app.models import (
    AssemblyBom,
    AssemblyInstance,
    AssemblyLine,
    AttributeDefinition,
    Category,
    ComponentInstance,
    LineInstance,
    LineRoute,
    LineScheme,
    Scheme,
    SchemeAttribute,
    StationInstance,
    StationRecord,
    StationScheme,
    WorkOrder,
    WorkOrderRoute,
)
from app.services.kms import encrypt_attribute

bp = Blueprint("catalog", __name__)
KINDS = {"assembly", "component"}
WRITE_ROLES = ("admin", "engineer")


def get_kind(kind):
    if kind not in KINDS:
        raise BusinessError("INVALID_KIND", "Invalid category kind", 404)
    return kind


def apply_search(query, model, fields=("code", "name")):
    if search := request.args.get("search", "").strip():
        term = f"%{search}%"
        query = query.filter(db.or_(*[getattr(model, field).ilike(term) for field in fields]))
    return query


@bp.get("/categories/<kind>")
@login_required
def categories(kind):
    get_kind(kind)
    query = apply_search(Category.query.filter_by(kind=kind), Category)
    if request.args.get("enabled") is not None:
        query = query.filter_by(enabled=request.args.get("enabled").lower() == "true")
    return jsonify(paginated(query.order_by(Category.id.desc()), lambda item: item.to_dict(True)))


@bp.post("/categories/<kind>")
@roles_required(*WRITE_ROLES)
def create_category(kind):
    get_kind(kind)
    data = payload()
    required(data, "code", "name")
    category = Category(
        kind=kind,
        code=data["code"].strip(),
        name=data["name"].strip(),
        description=data.get("description", ""),
        enabled=data.get("enabled", True),
    )
    db.session.add(category)
    db.session.flush()
    for item in data.get("attributes", []):
        category.attributes.append(build_attribute(item))
    db.session.commit()
    return jsonify(category.to_dict(True)), 201


@bp.get("/categories/<kind>/<int:category_id>")
@login_required
def category_detail(kind, category_id):
    category = db.get_or_404(Category, category_id)
    if category.kind != get_kind(kind):
        raise BusinessError("NOT_FOUND", "Resource not found", 404)
    return jsonify(category.to_dict(True))


@bp.patch("/categories/<kind>/<int:category_id>")
@roles_required(*WRITE_ROLES)
def update_category(kind, category_id):
    category = db.get_or_404(Category, category_id)
    if category.kind != get_kind(kind):
        raise BusinessError("NOT_FOUND", "Resource not found", 404)
    data = payload()
    for field in ("code", "name", "description", "enabled"):
        if field in data:
            value = data[field].strip() if isinstance(data[field], str) else data[field]
            setattr(category, field, value)
    if "attributes" in data:
        used = SchemeAttribute.query.join(Scheme).filter(Scheme.category_id == category.id).count() > 0
        incoming = {item.get("id"): item for item in data["attributes"] if item.get("id")}
        for definition in list(category.attributes):
            if definition.id not in incoming:
                if used:
                    raise BusinessError("ATTRIBUTE_IN_USE", "Used attribute definitions cannot be removed", 409)
                db.session.delete(definition)
        for item in data["attributes"]:
            definition = db.session.get(AttributeDefinition, item["id"]) if item.get("id") else None
            if definition and definition.category_id != category.id:
                raise BusinessError("INVALID_ATTRIBUTE", "Attribute belongs to another category")
            if definition:
                if used and (definition.code != item.get("code", definition.code) or definition.data_type != item.get("data_type", definition.data_type)):
                    raise BusinessError("ATTRIBUTE_IN_USE", "Used attribute type and code cannot change", 409)
                update_attribute(definition, item)
            else:
                category.attributes.append(build_attribute(item))
    db.session.commit()
    return jsonify(category.to_dict(True))


@bp.delete("/categories/<kind>/<int:category_id>")
@roles_required(*WRITE_ROLES)
def delete_category(kind, category_id):
    category = db.get_or_404(Category, category_id)
    if category.kind != get_kind(kind):
        raise BusinessError("NOT_FOUND", "Resource not found", 404)
    if Scheme.query.filter_by(category_id=category.id).count():
        raise BusinessError("CATEGORY_IN_USE", "Category has schemes", 409)
    db.session.delete(category)
    db.session.commit()
    return jsonify({"ok": True})


def build_attribute(data):
    required(data, "code", "name", "data_type")
    if data["data_type"] not in {"text", "integer", "decimal", "boolean", "date", "select"}:
        raise BusinessError("INVALID_ATTRIBUTE_TYPE", "Invalid attribute type")
    definition = AttributeDefinition()
    update_attribute(definition, data)
    return definition


def update_attribute(definition, data):
    for field in ("code", "name", "data_type", "unit", "required", "sensitive", "sort_order", "options"):
        if field in data:
            setattr(definition, field, data[field])
    if definition.data_type == "select" and not definition.options:
        raise BusinessError("OPTIONS_REQUIRED", "Select attributes require options")


def validate_attribute_value(definition, value):
    if value in (None, ""):
        if definition.required:
            raise BusinessError("ATTRIBUTE_REQUIRED", f"{definition.name} is required")
        return None
    try:
        if definition.data_type == "integer":
            return int(value)
        if definition.data_type == "decimal":
            return str(Decimal(str(value)))
        if definition.data_type == "boolean":
            if not isinstance(value, bool):
                raise ValueError
            return value
        if definition.data_type == "date":
            return date.fromisoformat(str(value)).isoformat()
        if definition.data_type == "select" and value not in (definition.options or []):
            raise ValueError
        return str(value)
    except (ValueError, TypeError, InvalidOperation) as error:
        raise BusinessError("INVALID_ATTRIBUTE_VALUE", f"Invalid value for {definition.name}") from error


def sync_scheme_attributes(scheme, values):
    import json

    definitions = {item.code: item for item in scheme.category.attributes}
    values = values or {}
    unknown = set(values) - set(definitions)
    if unknown:
        raise BusinessError("UNKNOWN_ATTRIBUTE", "Unknown attribute codes", details={"fields": sorted(unknown)})
    existing = {item.definition.code: item for item in scheme.attribute_values}
    for code, definition in definitions.items():
        value = validate_attribute_value(definition, values.get(code))
        if code not in existing and value is None:
            continue
        item = existing.get(code)
        if not item:
            item = SchemeAttribute(scheme=scheme, definition=definition)
            db.session.add(item)
        if definition.sensitive:
            if scheme.kind != "component":
                raise BusinessError("INVALID_SENSITIVE_ATTRIBUTE", "Only component attributes can be sensitive")
            if value is None:
                item.value_text = ""
                item.encrypted = False
                item.ciphertext = None
                item.nonce = None
                item.key_serial = None
            else:
                for field, encrypted_value in encrypt_attribute(value).items():
                    setattr(item, field, encrypted_value)
        else:
            item.value_text = json.dumps(value, ensure_ascii=False) if value is not None else ""
            item.encrypted = False
            item.ciphertext = None
            item.nonce = None
            item.key_serial = None
    for code, item in existing.items():
        if code not in definitions:
            db.session.delete(item)


def validate_scheme_release(scheme):
    if scheme.kind == "assembly":
        if not scheme.bom_items or not scheme.line_links:
            raise BusinessError("SCHEME_INCOMPLETE", "Published assembly schemes require BOM and allowed lines")
        if any(item.component_scheme.status != "published" for item in scheme.bom_items):
            raise BusinessError("COMPONENT_NOT_PUBLISHED", "All BOM component schemes must be published")
        if any(item.line_scheme.status != "published" for item in scheme.line_links):
            raise BusinessError("LINE_NOT_PUBLISHED", "All allowed line schemes must be published")
    for definition in scheme.category.attributes:
        item = next((value for value in scheme.attribute_values if value.definition == definition), None)
        if definition.required and (not item or (not item.value_text and not item.ciphertext)):
            raise BusinessError("ATTRIBUTE_REQUIRED", f"{definition.name} is required")


@bp.get("/schemes/<kind>")
@login_required
def schemes(kind):
    get_kind(kind)
    query = apply_search(Scheme.query.filter_by(kind=kind), Scheme)
    if category_id := request.args.get("category_id", type=int):
        query = query.filter_by(category_id=category_id)
    if status := request.args.get("status"):
        query = query.filter_by(status=status)
    reveal = current_user.role in {"admin", "engineer"}
    return jsonify(paginated(query.order_by(Scheme.id.desc()), lambda item: item.to_dict(True, reveal)))


@bp.post("/schemes/<kind>")
@roles_required(*WRITE_ROLES)
def create_scheme(kind):
    get_kind(kind)
    data = payload()
    required(data, "category_id", "code", "name", "version")
    category = db.get_or_404(Category, data["category_id"])
    if category.kind != kind:
        raise BusinessError("CATEGORY_KIND_MISMATCH", "Category kind does not match")
    scheme = Scheme(
        kind=kind,
        category=category,
        code=data["code"].strip(),
        version=data["version"].strip(),
        name=data["name"].strip(),
        description=data.get("description", ""),
        status="draft",
    )
    db.session.add(scheme)
    db.session.flush()
    sync_scheme_attributes(scheme, data.get("attributes"))
    if kind == "assembly":
        sync_bom(scheme, data.get("bom", []))
        sync_lines(scheme, data.get("line_scheme_ids", []))
    if data.get("status") == "published":
        validate_scheme_release(scheme)
        scheme.status = "published"
    db.session.commit()
    return jsonify(scheme.to_dict(True, True)), 201


@bp.get("/schemes/<kind>/<int:scheme_id>")
@login_required
def scheme_detail(kind, scheme_id):
    scheme = db.get_or_404(Scheme, scheme_id)
    if scheme.kind != get_kind(kind):
        raise BusinessError("NOT_FOUND", "Resource not found", 404)
    return jsonify(scheme.to_dict(True, current_user.role in {"admin", "engineer"}))


@bp.patch("/schemes/<kind>/<int:scheme_id>")
@roles_required(*WRITE_ROLES)
def update_scheme(kind, scheme_id):
    scheme = db.get_or_404(Scheme, scheme_id)
    if scheme.kind != get_kind(kind):
        raise BusinessError("NOT_FOUND", "Resource not found", 404)
    data = payload()
    if scheme.status != "draft" and any(field in data for field in ("attributes", "bom", "line_scheme_ids")):
        raise BusinessError("PUBLISHED_SCHEME_LOCKED", "Create a new version to change a published scheme", 409)
    for field in ("code", "version", "name", "description"):
        if field in data:
            setattr(scheme, field, data[field].strip())
    if "category_id" in data and scheme.status == "draft":
        category = db.get_or_404(Category, data["category_id"])
        if category.kind != kind:
            raise BusinessError("CATEGORY_KIND_MISMATCH", "Category kind does not match")
        scheme.category = category
        scheme.attribute_values.clear()
    if "attributes" in data:
        sync_scheme_attributes(scheme, data["attributes"])
    if kind == "assembly" and "bom" in data:
        sync_bom(scheme, data["bom"])
    if kind == "assembly" and "line_scheme_ids" in data:
        sync_lines(scheme, data["line_scheme_ids"])
    if data.get("status") == "published":
        validate_scheme_release(scheme)
        scheme.status = "published"
    elif data.get("status") == "archived":
        scheme.status = "archived"
    db.session.commit()
    return jsonify(scheme.to_dict(True, True))


@bp.delete("/schemes/<kind>/<int:scheme_id>")
@roles_required(*WRITE_ROLES)
def delete_scheme(kind, scheme_id):
    scheme = db.get_or_404(Scheme, scheme_id)
    if scheme.kind != get_kind(kind):
        raise BusinessError("NOT_FOUND", "Resource not found", 404)
    if kind == "assembly" and (AssemblyInstance.query.filter_by(assembly_scheme_id=scheme.id).count() or WorkOrder.query.filter_by(assembly_scheme_id=scheme.id).count()):
        raise BusinessError("SCHEME_IN_USE", "Scheme has production records", 409)
    if kind == "component" and (ComponentInstance.query.filter_by(component_scheme_id=scheme.id).count() or AssemblyBom.query.filter_by(component_scheme_id=scheme.id).count()):
        raise BusinessError("SCHEME_IN_USE", "Scheme has instances or BOM references", 409)
    db.session.delete(scheme)
    db.session.commit()
    return jsonify({"ok": True})


def sync_bom(scheme, items):
    scheme.bom_items.clear()
    seen = set()
    for item in items:
        component = db.get_or_404(Scheme, item["component_scheme_id"])
        if component.kind != "component":
            raise BusinessError("INVALID_BOM_COMPONENT", "BOM requires component schemes")
        if component.id in seen:
            raise BusinessError("DUPLICATE_BOM_COMPONENT", "Duplicate BOM component")
        seen.add(component.id)
        scheme.bom_items.append(AssemblyBom(
            component_scheme=component,
            quantity=integer(item.get("quantity"), "quantity", 1),
            remark=item.get("remark", ""),
        ))


def sync_lines(scheme, line_ids):
    scheme.line_links.clear()
    for line_id in dict.fromkeys(line_ids):
        line = db.get_or_404(LineScheme, line_id)
        scheme.line_links.append(AssemblyLine(line_scheme=line))


@bp.get("/station-schemes")
@login_required
def station_schemes():
    query = apply_search(StationScheme.query, StationScheme)
    return jsonify(paginated(query.order_by(StationScheme.id.desc()), lambda item: item.to_dict()))


@bp.post("/station-schemes")
@roles_required(*WRITE_ROLES)
def create_station_scheme():
    data = payload()
    required(data, "code", "name")
    station = StationScheme(
        code=data["code"].strip(), name=data["name"].strip(), description=data.get("description", ""),
        require_bom=data.get("require_bom", False), enabled=data.get("enabled", True),
    )
    db.session.add(station)
    db.session.commit()
    return jsonify(station.to_dict()), 201


@bp.patch("/station-schemes/<int:station_id>")
@roles_required(*WRITE_ROLES)
def update_station_scheme(station_id):
    station = db.get_or_404(StationScheme, station_id)
    data = payload()
    for field in ("code", "name", "description", "require_bom", "enabled"):
        if field in data:
            setattr(station, field, data[field].strip() if isinstance(data[field], str) else data[field])
    db.session.commit()
    return jsonify(station.to_dict())


@bp.delete("/station-schemes/<int:station_id>")
@roles_required(*WRITE_ROLES)
def delete_station_scheme(station_id):
    station = db.get_or_404(StationScheme, station_id)
    if LineRoute.query.filter_by(station_scheme_id=station.id).count() or StationInstance.query.filter_by(station_scheme_id=station.id).count():
        raise BusinessError("STATION_IN_USE", "Station scheme is in use", 409)
    db.session.delete(station)
    db.session.commit()
    return jsonify({"ok": True})


@bp.get("/line-schemes")
@login_required
def line_schemes():
    query = apply_search(LineScheme.query, LineScheme)
    if status := request.args.get("status"):
        query = query.filter_by(status=status)
    return jsonify(paginated(query.order_by(LineScheme.id.desc()), lambda item: item.to_dict(True)))


@bp.post("/line-schemes")
@roles_required(*WRITE_ROLES)
def create_line_scheme():
    data = payload()
    required(data, "code", "version", "name")
    line = LineScheme(code=data["code"].strip(), version=data["version"].strip(), name=data["name"].strip(), description=data.get("description", ""))
    sync_route(line, data.get("route", []))
    if data.get("status") == "published":
        if not line.route:
            raise BusinessError("ROUTE_REQUIRED", "A published line requires a route")
        line.status = "published"
    db.session.add(line)
    db.session.commit()
    return jsonify(line.to_dict(True)), 201


@bp.get("/line-schemes/<int:line_id>")
@login_required
def line_scheme_detail(line_id):
    return jsonify(db.get_or_404(LineScheme, line_id).to_dict(True))


@bp.patch("/line-schemes/<int:line_id>")
@roles_required(*WRITE_ROLES)
def update_line_scheme(line_id):
    line = db.get_or_404(LineScheme, line_id)
    data = payload()
    if line.status != "draft" and "route" in data:
        raise BusinessError("PUBLISHED_SCHEME_LOCKED", "Create a new version to change a published route", 409)
    for field in ("code", "version", "name", "description"):
        if field in data:
            setattr(line, field, data[field].strip())
    if "route" in data:
        sync_route(line, data["route"])
    if data.get("status") == "published":
        if not line.route:
            raise BusinessError("ROUTE_REQUIRED", "A published line requires a route")
        line.status = "published"
    elif data.get("status") == "archived":
        line.status = "archived"
    db.session.commit()
    return jsonify(line.to_dict(True))


@bp.delete("/line-schemes/<int:line_id>")
@roles_required(*WRITE_ROLES)
def delete_line_scheme(line_id):
    line = db.get_or_404(LineScheme, line_id)
    if LineInstance.query.filter_by(line_scheme_id=line.id).count() or AssemblyLine.query.filter_by(line_scheme_id=line.id).count():
        raise BusinessError("LINE_IN_USE", "Line scheme is in use", 409)
    db.session.delete(line)
    db.session.commit()
    return jsonify({"ok": True})


def sync_route(line, route):
    line.route.clear()
    seen = set()
    for index, item in enumerate(route, 1):
        station_id = item.get("station_scheme_id")
        if station_id in seen:
            raise BusinessError("DUPLICATE_ROUTE_STATION", "Duplicate route station")
        seen.add(station_id)
        station = db.get_or_404(StationScheme, station_id)
        line.route.append(LineRoute(station_scheme=station, sequence=index))


@bp.get("/line-instances")
@login_required
def line_instances():
    query = apply_search(LineInstance.query, LineInstance)
    if line_scheme_id := request.args.get("line_scheme_id", type=int):
        query = query.filter_by(line_scheme_id=line_scheme_id)
    return jsonify(paginated(query.order_by(LineInstance.id.desc()), lambda item: item.to_dict(True)))


@bp.post("/line-instances")
@roles_required(*WRITE_ROLES)
def create_line_instance():
    data = payload()
    required(data, "line_scheme_id", "code", "name")
    scheme = db.get_or_404(LineScheme, data["line_scheme_id"])
    if scheme.status != "published" or not scheme.route:
        raise BusinessError("LINE_NOT_PUBLISHED", "A published line scheme with a route is required")
    line = LineInstance(line_scheme=scheme, code=data["code"].strip(), name=data["name"].strip(), status=data.get("status", "active"))
    for index, route in enumerate(sorted(scheme.route, key=lambda item: item.sequence), 1):
        line.stations.append(StationInstance(
            station_scheme=route.station_scheme,
            code=f"{line.code}-{route.station_scheme.code}",
            name=route.station_scheme.name,
            sequence=index,
        ))
    db.session.add(line)
    db.session.commit()
    return jsonify(line.to_dict(True)), 201


@bp.get("/line-instances/<int:line_id>")
@login_required
def line_instance_detail(line_id):
    return jsonify(db.get_or_404(LineInstance, line_id).to_dict(True))


@bp.patch("/line-instances/<int:line_id>")
@roles_required(*WRITE_ROLES)
def update_line_instance(line_id):
    line = db.get_or_404(LineInstance, line_id)
    data = payload()
    for field in ("code", "name", "status"):
        if field in data:
            setattr(line, field, data[field].strip())
    db.session.commit()
    return jsonify(line.to_dict(True))


@bp.delete("/line-instances/<int:line_id>")
@roles_required(*WRITE_ROLES)
def delete_line_instance(line_id):
    line = db.get_or_404(LineInstance, line_id)
    if WorkOrder.query.filter_by(line_instance_id=line.id).count():
        raise BusinessError("LINE_IN_USE", "Line instance has work orders", 409)
    db.session.delete(line)
    db.session.commit()
    return jsonify({"ok": True})


@bp.put("/line-instances/<int:line_id>/stations")
@roles_required(*WRITE_ROLES)
def update_line_stations(line_id):
    line = db.get_or_404(LineInstance, line_id)
    items = payload().get("stations")
    if not isinstance(items, list) or not items:
        raise BusinessError("ROUTE_REQUIRED", "At least one station is required")
    existing = {station.id: station for station in line.stations}
    keep = set()
    for index, item in enumerate(items, 1):
        station = existing.get(item.get("id")) if item.get("id") else None
        if station:
            keep.add(station.id)
        else:
            scheme = db.get_or_404(StationScheme, item["station_scheme_id"])
            station = StationInstance(
                line_instance=line,
                station_scheme=scheme,
                sequence=200000 + index,
                code=item.get("code") or f"{line.code}-{scheme.code}-{index}",
                name=item.get("name") or scheme.name,
                enabled=item.get("enabled", True),
            )
            db.session.add(station)
        item["_station"] = station
    for station_id, station in existing.items():
        if station_id not in keep:
            if StationRecord.query.filter_by(station_instance_id=station_id).count() or WorkOrderRoute.query.filter_by(station_instance_id=station_id).count():
                raise BusinessError("STATION_IN_USE", "A station with production history cannot be removed", 409)
            db.session.delete(station)
    db.session.flush()
    for item in items:
        item["_station"].sequence += 100000
    db.session.flush()
    for index, item in enumerate(items, 1):
        station = item["_station"]
        station.sequence = index
        station.station_scheme_id = item.get("station_scheme_id", station.station_scheme_id)
        station.code = item.get("code", station.code).strip()
        station.name = item.get("name", station.name).strip()
        station.enabled = item.get("enabled", station.enabled)
    db.session.commit()
    return jsonify(line.to_dict(True))


@bp.get("/station-instances")
@login_required
def station_instances():
    query = apply_search(StationInstance.query, StationInstance)
    if line_id := request.args.get("line_instance_id", type=int):
        query = query.filter_by(line_instance_id=line_id)
    return jsonify(paginated(query.order_by(StationInstance.line_instance_id, StationInstance.sequence), lambda item: item.to_dict()))


@bp.patch("/station-instances/<int:station_id>")
@roles_required(*WRITE_ROLES)
def update_station_instance(station_id):
    station = db.get_or_404(StationInstance, station_id)
    data = payload()
    for field in ("code", "name", "enabled"):
        if field in data:
            setattr(station, field, data[field].strip() if isinstance(data[field], str) else data[field])
    db.session.commit()
    return jsonify(station.to_dict())


@bp.delete("/station-instances/<int:station_id>")
@roles_required(*WRITE_ROLES)
def delete_station_instance(station_id):
    station = db.get_or_404(StationInstance, station_id)
    if StationRecord.query.filter_by(station_instance_id=station.id).count() or WorkOrderRoute.query.filter_by(station_instance_id=station.id).count():
        raise BusinessError("STATION_IN_USE", "A station with production history cannot be removed", 409)
    line = station.line_instance
    db.session.delete(station)
    db.session.flush()
    for index, item in enumerate(sorted(line.stations, key=lambda value: value.sequence), 1):
        item.sequence = index + 100000
    db.session.flush()
    for index, item in enumerate(sorted(line.stations, key=lambda value: value.sequence), 1):
        item.sequence = index
    db.session.commit()
    return jsonify({"ok": True})
