from app.extensions import db
from app.models.base import TimestampMixin, iso, utcnow


class SnCounter(db.Model):
    __tablename__ = "sn_counters"
    __table_args__ = (db.UniqueConstraint("kind", "scheme_id", "date_key", name="uq_sn_counter"),)

    id = db.Column(db.Integer, primary_key=True)
    kind = db.Column(db.String(16), nullable=False)
    scheme_id = db.Column(db.Integer, nullable=False)
    date_key = db.Column(db.String(8), nullable=False)
    next_value = db.Column(db.Integer, nullable=False, default=1)


class WorkOrder(TimestampMixin, db.Model):
    __tablename__ = "work_orders"

    id = db.Column(db.Integer, primary_key=True)
    code = db.Column(db.String(64), nullable=False, unique=True)
    assembly_scheme_id = db.Column(db.Integer, db.ForeignKey("schemes.id"), nullable=False)
    line_instance_id = db.Column(db.Integer, db.ForeignKey("line_instances.id"), nullable=False)
    planned_quantity = db.Column(db.Integer, nullable=False)
    planned_date = db.Column(db.Date, nullable=False)
    status = db.Column(db.String(16), nullable=False, default="draft")
    released_at = db.Column(db.DateTime(timezone=True))
    completed_at = db.Column(db.DateTime(timezone=True))

    assembly_scheme = db.relationship("Scheme")
    line_instance = db.relationship("LineInstance")
    bom_snapshot = db.relationship("WorkOrderBom", cascade="all, delete-orphan")
    route_snapshot = db.relationship("WorkOrderRoute", cascade="all, delete-orphan")
    assemblies = db.relationship("AssemblyInstance", back_populates="work_order")

    def to_dict(self, detailed=False):
        data = {
            "id": self.id,
            "code": self.code,
            "assembly_scheme_id": self.assembly_scheme_id,
            "assembly_scheme_code": self.assembly_scheme.code,
            "assembly_scheme_name": self.assembly_scheme.name,
            "assembly_scheme_version": self.assembly_scheme.version,
            "line_instance_id": self.line_instance_id,
            "line_instance_code": self.line_instance.code,
            "line_instance_name": self.line_instance.name,
            "planned_quantity": self.planned_quantity,
            "planned_date": self.planned_date.isoformat(),
            "status": self.status,
            "released_at": iso(self.released_at),
            "completed_at": iso(self.completed_at),
            "produced_quantity": sum(1 for item in self.assemblies if item.status == "completed"),
        }
        if detailed:
            data["bom"] = [item.to_dict() for item in self.bom_snapshot]
            data["route"] = [item.to_dict() for item in sorted(self.route_snapshot, key=lambda x: x.sequence)]
            data["assemblies"] = [item.to_dict() for item in self.assemblies]
        return data


class WorkOrderBom(db.Model):
    __tablename__ = "work_order_bom"

    id = db.Column(db.Integer, primary_key=True)
    work_order_id = db.Column(db.Integer, db.ForeignKey("work_orders.id"), nullable=False)
    component_scheme_id = db.Column(db.Integer, db.ForeignKey("schemes.id"), nullable=False)
    quantity = db.Column(db.Integer, nullable=False)

    component_scheme = db.relationship("Scheme")

    def to_dict(self):
        return {
            "component_scheme_id": self.component_scheme_id,
            "component_scheme_code": self.component_scheme.code,
            "component_scheme_name": self.component_scheme.name,
            "quantity": self.quantity,
        }


class WorkOrderRoute(db.Model):
    __tablename__ = "work_order_routes"
    __table_args__ = (db.UniqueConstraint("work_order_id", "sequence", name="uq_work_order_route_sequence"),)

    id = db.Column(db.Integer, primary_key=True)
    work_order_id = db.Column(db.Integer, db.ForeignKey("work_orders.id"), nullable=False)
    station_instance_id = db.Column(db.Integer, db.ForeignKey("station_instances.id"), nullable=False)
    station_scheme_id = db.Column(db.Integer, db.ForeignKey("station_schemes.id"), nullable=False)
    sequence = db.Column(db.Integer, nullable=False)
    require_bom = db.Column(db.Boolean, nullable=False, default=False)

    station_instance = db.relationship("StationInstance")
    station_scheme = db.relationship("StationScheme")

    def to_dict(self):
        return {
            "station_instance_id": self.station_instance_id,
            "station_scheme_id": self.station_scheme_id,
            "station_code": self.station_instance.code,
            "station_name": self.station_instance.name,
            "sequence": self.sequence,
            "require_bom": self.require_bom,
        }


class AssemblyInstance(TimestampMixin, db.Model):
    __tablename__ = "assembly_instances"

    id = db.Column(db.Integer, primary_key=True)
    sn = db.Column(db.String(128), nullable=False, unique=True)
    assembly_scheme_id = db.Column(db.Integer, db.ForeignKey("schemes.id"), nullable=False)
    work_order_id = db.Column(db.Integer, db.ForeignKey("work_orders.id"), nullable=False)
    current_sequence = db.Column(db.Integer, nullable=False, default=1)
    status = db.Column(db.String(16), nullable=False, default="pending")
    completed_at = db.Column(db.DateTime(timezone=True))

    assembly_scheme = db.relationship("Scheme")
    work_order = db.relationship("WorkOrder", back_populates="assemblies")
    bindings = db.relationship("AssemblyBinding", back_populates="assembly")
    station_records = db.relationship("StationRecord", back_populates="assembly")

    def to_dict(self, detailed=False):
        data = {
            "id": self.id,
            "sn": self.sn,
            "assembly_scheme_id": self.assembly_scheme_id,
            "assembly_scheme_code": self.assembly_scheme.code,
            "assembly_scheme_name": self.assembly_scheme.name,
            "work_order_id": self.work_order_id,
            "work_order_code": self.work_order.code,
            "line_instance_id": self.work_order.line_instance_id,
            "current_sequence": self.current_sequence,
            "status": self.status,
            "completed_at": iso(self.completed_at),
        }
        if detailed:
            data["bindings"] = [item.to_dict() for item in self.bindings]
            data["station_records"] = [item.to_dict() for item in self.station_records]
            data["defects"] = [record.defect.to_dict() for record in self.station_records if record.defect]
            data["completion"] = self.completion.to_dict() if self.completion else None
        return data


class ComponentInstance(TimestampMixin, db.Model):
    __tablename__ = "component_instances"

    id = db.Column(db.Integer, primary_key=True)
    sn = db.Column(db.String(128), nullable=False, unique=True)
    component_scheme_id = db.Column(db.Integer, db.ForeignKey("schemes.id"), nullable=False)
    status = db.Column(db.String(16), nullable=False, default="available")

    component_scheme = db.relationship("Scheme")
    bindings = db.relationship("AssemblyBinding", back_populates="component")

    def to_dict(self, detailed=False):
        data = {
            "id": self.id,
            "sn": self.sn,
            "component_scheme_id": self.component_scheme_id,
            "component_scheme_code": self.component_scheme.code,
            "component_scheme_name": self.component_scheme.name,
            "status": self.status,
        }
        if detailed:
            data["bindings"] = [item.to_dict() for item in self.bindings]
        return data


class AssemblyBinding(db.Model):
    __tablename__ = "assembly_bindings"

    id = db.Column(db.Integer, primary_key=True)
    assembly_id = db.Column(db.Integer, db.ForeignKey("assembly_instances.id"), nullable=False)
    component_id = db.Column(db.Integer, db.ForeignKey("component_instances.id"), nullable=False)
    station_instance_id = db.Column(db.Integer, db.ForeignKey("station_instances.id"), nullable=False)
    bound_by = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    bound_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    unbound_at = db.Column(db.DateTime(timezone=True))
    active = db.Column(db.Boolean, nullable=False, default=True, index=True)

    assembly = db.relationship("AssemblyInstance", back_populates="bindings")
    component = db.relationship("ComponentInstance", back_populates="bindings")
    station_instance = db.relationship("StationInstance")
    operator = db.relationship("User")

    def to_dict(self):
        return {
            "id": self.id,
            "assembly_id": self.assembly_id,
            "assembly_sn": self.assembly.sn,
            "component_id": self.component_id,
            "component_sn": self.component.sn,
            "component_scheme_id": self.component.component_scheme_id,
            "component_scheme_code": self.component.component_scheme.code,
            "station_instance_id": self.station_instance_id,
            "station_name": self.station_instance.name,
            "bound_by": self.operator.display_name,
            "bound_at": iso(self.bound_at),
            "unbound_at": iso(self.unbound_at),
            "active": self.active,
        }


class StationRecord(db.Model):
    __tablename__ = "station_records"

    id = db.Column(db.Integer, primary_key=True)
    assembly_id = db.Column(db.Integer, db.ForeignKey("assembly_instances.id"), nullable=False)
    work_order_id = db.Column(db.Integer, db.ForeignKey("work_orders.id"), nullable=False)
    station_instance_id = db.Column(db.Integer, db.ForeignKey("station_instances.id"), nullable=False)
    sequence = db.Column(db.Integer, nullable=False)
    result = db.Column(db.String(8), nullable=False)
    remark = db.Column(db.Text, nullable=False, default="")
    operator_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    payload = db.Column(db.Text, nullable=False)
    signature = db.Column(db.Text, nullable=False)
    key_serial = db.Column(db.String(64), nullable=False)
    algorithm = db.Column(db.String(32), nullable=False)

    assembly = db.relationship("AssemblyInstance", back_populates="station_records")
    station_instance = db.relationship("StationInstance")
    operator = db.relationship("User")
    defect = db.relationship("Defect", back_populates="station_record", uselist=False)

    def to_dict(self):
        return {
            "id": self.id,
            "assembly_id": self.assembly_id,
            "assembly_sn": self.assembly.sn,
            "station_instance_id": self.station_instance_id,
            "station_name": self.station_instance.name,
            "sequence": self.sequence,
            "result": self.result,
            "remark": self.remark,
            "operator": self.operator.display_name,
            "created_at": iso(self.created_at),
            "payload": self.payload,
            "signature": self.signature,
            "key_serial": self.key_serial,
            "algorithm": self.algorithm,
        }


class Defect(TimestampMixin, db.Model):
    __tablename__ = "defects"

    id = db.Column(db.Integer, primary_key=True)
    assembly_id = db.Column(db.Integer, db.ForeignKey("assembly_instances.id"), nullable=False)
    station_record_id = db.Column(db.Integer, db.ForeignKey("station_records.id"), nullable=False, unique=True)
    defect_type = db.Column(db.String(64), nullable=False)
    phenomenon = db.Column(db.Text, nullable=False)
    status = db.Column(db.String(16), nullable=False, default="open")
    closed_at = db.Column(db.DateTime(timezone=True))

    assembly = db.relationship("AssemblyInstance")
    station_record = db.relationship("StationRecord", back_populates="defect")
    repairs = db.relationship("RepairRecord", back_populates="defect", cascade="all, delete-orphan")

    def to_dict(self, detailed=False):
        data = {
            "id": self.id,
            "assembly_id": self.assembly_id,
            "assembly_sn": self.assembly.sn,
            "station_record_id": self.station_record_id,
            "station_name": self.station_record.station_instance.name,
            "defect_type": self.defect_type,
            "phenomenon": self.phenomenon,
            "status": self.status,
            "created_at": iso(self.created_at),
            "closed_at": iso(self.closed_at),
        }
        if detailed:
            data["repairs"] = [item.to_dict() for item in self.repairs]
        return data


class RepairRecord(db.Model):
    __tablename__ = "repair_records"

    id = db.Column(db.Integer, primary_key=True)
    defect_id = db.Column(db.Integer, db.ForeignKey("defects.id"), nullable=False)
    reason = db.Column(db.Text, nullable=False)
    action = db.Column(db.Text, nullable=False)
    operator_id = db.Column(db.Integer, db.ForeignKey("users.id"), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    defect = db.relationship("Defect", back_populates="repairs")
    operator = db.relationship("User")

    def to_dict(self):
        return {
            "id": self.id,
            "defect_id": self.defect_id,
            "reason": self.reason,
            "action": self.action,
            "operator": self.operator.display_name,
            "created_at": iso(self.created_at),
        }


class CompletionRecord(db.Model):
    __tablename__ = "completion_records"

    id = db.Column(db.Integer, primary_key=True)
    assembly_id = db.Column(db.Integer, db.ForeignKey("assembly_instances.id"), nullable=False, unique=True)
    completed_at = db.Column(db.DateTime(timezone=True), nullable=False)
    payload = db.Column(db.Text, nullable=False)
    signature = db.Column(db.Text, nullable=False)
    key_serial = db.Column(db.String(64), nullable=False)
    algorithm = db.Column(db.String(32), nullable=False)

    assembly = db.relationship("AssemblyInstance", backref=db.backref("completion", uselist=False))

    def to_dict(self):
        return {
            "id": self.id,
            "assembly_id": self.assembly_id,
            "assembly_sn": self.assembly.sn,
            "completed_at": iso(self.completed_at),
            "payload": self.payload,
            "signature": self.signature,
            "key_serial": self.key_serial,
            "algorithm": self.algorithm,
        }
