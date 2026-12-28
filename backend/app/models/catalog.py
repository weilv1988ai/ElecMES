from app.extensions import db
from app.models.base import TimestampMixin, iso


class Category(TimestampMixin, db.Model):
    __tablename__ = "categories"
    __table_args__ = (db.UniqueConstraint("kind", "code", name="uq_category_kind_code"),)

    id = db.Column(db.Integer, primary_key=True)
    kind = db.Column(db.String(16), nullable=False, index=True)
    code = db.Column(db.String(64), nullable=False)
    name = db.Column(db.String(128), nullable=False)
    description = db.Column(db.Text, nullable=False, default="")
    enabled = db.Column(db.Boolean, nullable=False, default=True)

    attributes = db.relationship("AttributeDefinition", back_populates="category", cascade="all, delete-orphan")

    def to_dict(self, include_attributes=False):
        data = {
            "id": self.id,
            "kind": self.kind,
            "code": self.code,
            "name": self.name,
            "description": self.description,
            "enabled": self.enabled,
            "created_at": iso(self.created_at),
        }
        if include_attributes:
            data["attributes"] = [item.to_dict() for item in sorted(self.attributes, key=lambda x: x.sort_order)]
        return data


class AttributeDefinition(TimestampMixin, db.Model):
    __tablename__ = "attribute_definitions"
    __table_args__ = (db.UniqueConstraint("category_id", "code", name="uq_attribute_category_code"),)

    id = db.Column(db.Integer, primary_key=True)
    category_id = db.Column(db.Integer, db.ForeignKey("categories.id"), nullable=False)
    code = db.Column(db.String(64), nullable=False)
    name = db.Column(db.String(128), nullable=False)
    data_type = db.Column(db.String(16), nullable=False)
    unit = db.Column(db.String(32), nullable=False, default="")
    required = db.Column(db.Boolean, nullable=False, default=False)
    sensitive = db.Column(db.Boolean, nullable=False, default=False)
    sort_order = db.Column(db.Integer, nullable=False, default=0)
    options = db.Column(db.JSON, nullable=False, default=list)

    category = db.relationship("Category", back_populates="attributes")

    def to_dict(self):
        return {
            "id": self.id,
            "category_id": self.category_id,
            "code": self.code,
            "name": self.name,
            "data_type": self.data_type,
            "unit": self.unit,
            "required": self.required,
            "sensitive": self.sensitive,
            "sort_order": self.sort_order,
            "options": self.options or [],
        }


class Scheme(TimestampMixin, db.Model):
    __tablename__ = "schemes"
    __table_args__ = (db.UniqueConstraint("kind", "code", "version", name="uq_scheme_kind_code_version"),)

    id = db.Column(db.Integer, primary_key=True)
    kind = db.Column(db.String(16), nullable=False, index=True)
    category_id = db.Column(db.Integer, db.ForeignKey("categories.id"), nullable=False)
    code = db.Column(db.String(64), nullable=False)
    version = db.Column(db.String(32), nullable=False, default="V1")
    name = db.Column(db.String(128), nullable=False)
    description = db.Column(db.Text, nullable=False, default="")
    status = db.Column(db.String(16), nullable=False, default="draft")

    category = db.relationship("Category")
    attribute_values = db.relationship("SchemeAttribute", back_populates="scheme", cascade="all, delete-orphan")
    bom_items = db.relationship(
        "AssemblyBom",
        foreign_keys="AssemblyBom.assembly_scheme_id",
        back_populates="assembly_scheme",
        cascade="all, delete-orphan",
    )
    line_links = db.relationship("AssemblyLine", back_populates="assembly_scheme", cascade="all, delete-orphan")

    def to_dict(self, detailed=False, reveal_sensitive=False):
        from app.services.kms import decrypt_sensitive

        data = {
            "id": self.id,
            "kind": self.kind,
            "category_id": self.category_id,
            "category_name": self.category.name,
            "code": self.code,
            "version": self.version,
            "name": self.name,
            "description": self.description,
            "status": self.status,
            "created_at": iso(self.created_at),
        }
        if detailed:
            values = {}
            for item in self.attribute_values:
                definition = item.definition
                if definition.sensitive and not reveal_sensitive:
                    values[definition.code] = "******"
                else:
                    values[definition.code] = decrypt_sensitive(item)
            data["attributes"] = values
            if self.kind == "assembly":
                data["bom"] = [item.to_dict() for item in self.bom_items]
                data["line_scheme_ids"] = [item.line_scheme_id for item in self.line_links]
        return data


class SchemeAttribute(TimestampMixin, db.Model):
    __tablename__ = "scheme_attributes"
    __table_args__ = (db.UniqueConstraint("scheme_id", "definition_id", name="uq_scheme_attribute"),)

    id = db.Column(db.Integer, primary_key=True)
    scheme_id = db.Column(db.Integer, db.ForeignKey("schemes.id"), nullable=False)
    definition_id = db.Column(db.Integer, db.ForeignKey("attribute_definitions.id"), nullable=False)
    value_text = db.Column(db.Text, nullable=False, default="")
    encrypted = db.Column(db.Boolean, nullable=False, default=False)
    key_serial = db.Column(db.String(64))
    nonce = db.Column(db.LargeBinary)
    ciphertext = db.Column(db.LargeBinary)

    scheme = db.relationship("Scheme", back_populates="attribute_values")
    definition = db.relationship("AttributeDefinition")


class AssemblyBom(TimestampMixin, db.Model):
    __tablename__ = "assembly_bom"
    __table_args__ = (db.UniqueConstraint("assembly_scheme_id", "component_scheme_id", name="uq_bom_component"),)

    id = db.Column(db.Integer, primary_key=True)
    assembly_scheme_id = db.Column(db.Integer, db.ForeignKey("schemes.id"), nullable=False)
    component_scheme_id = db.Column(db.Integer, db.ForeignKey("schemes.id"), nullable=False)
    quantity = db.Column(db.Integer, nullable=False)
    remark = db.Column(db.String(255), nullable=False, default="")

    assembly_scheme = db.relationship("Scheme", foreign_keys=[assembly_scheme_id], back_populates="bom_items")
    component_scheme = db.relationship("Scheme", foreign_keys=[component_scheme_id])

    def to_dict(self):
        return {
            "id": self.id,
            "component_scheme_id": self.component_scheme_id,
            "component_scheme_code": self.component_scheme.code,
            "component_scheme_name": self.component_scheme.name,
            "component_scheme_version": self.component_scheme.version,
            "quantity": self.quantity,
            "remark": self.remark,
        }


class StationScheme(TimestampMixin, db.Model):
    __tablename__ = "station_schemes"

    id = db.Column(db.Integer, primary_key=True)
    code = db.Column(db.String(64), nullable=False, unique=True)
    name = db.Column(db.String(128), nullable=False)
    description = db.Column(db.Text, nullable=False, default="")
    require_bom = db.Column(db.Boolean, nullable=False, default=False)
    enabled = db.Column(db.Boolean, nullable=False, default=True)

    def to_dict(self):
        return {
            "id": self.id,
            "code": self.code,
            "name": self.name,
            "description": self.description,
            "require_bom": self.require_bom,
            "enabled": self.enabled,
        }


class LineScheme(TimestampMixin, db.Model):
    __tablename__ = "line_schemes"
    __table_args__ = (db.UniqueConstraint("code", "version", name="uq_line_scheme_code_version"),)

    id = db.Column(db.Integer, primary_key=True)
    code = db.Column(db.String(64), nullable=False)
    version = db.Column(db.String(32), nullable=False, default="V1")
    name = db.Column(db.String(128), nullable=False)
    description = db.Column(db.Text, nullable=False, default="")
    status = db.Column(db.String(16), nullable=False, default="draft")

    route = db.relationship("LineRoute", back_populates="line_scheme", cascade="all, delete-orphan")

    def to_dict(self, detailed=False):
        data = {
            "id": self.id,
            "code": self.code,
            "version": self.version,
            "name": self.name,
            "description": self.description,
            "status": self.status,
            "created_at": iso(self.created_at),
        }
        if detailed:
            data["route"] = [item.to_dict() for item in sorted(self.route, key=lambda x: x.sequence)]
        return data


class LineRoute(TimestampMixin, db.Model):
    __tablename__ = "line_routes"
    __table_args__ = (
        db.UniqueConstraint("line_scheme_id", "station_scheme_id", name="uq_route_station"),
        db.UniqueConstraint("line_scheme_id", "sequence", name="uq_route_sequence"),
    )

    id = db.Column(db.Integer, primary_key=True)
    line_scheme_id = db.Column(db.Integer, db.ForeignKey("line_schemes.id"), nullable=False)
    station_scheme_id = db.Column(db.Integer, db.ForeignKey("station_schemes.id"), nullable=False)
    sequence = db.Column(db.Integer, nullable=False)

    line_scheme = db.relationship("LineScheme", back_populates="route")
    station_scheme = db.relationship("StationScheme")

    def to_dict(self):
        return {
            "id": self.id,
            "station_scheme_id": self.station_scheme_id,
            "station_scheme_code": self.station_scheme.code,
            "station_scheme_name": self.station_scheme.name,
            "require_bom": self.station_scheme.require_bom,
            "sequence": self.sequence,
        }


class AssemblyLine(TimestampMixin, db.Model):
    __tablename__ = "assembly_lines"
    __table_args__ = (db.UniqueConstraint("assembly_scheme_id", "line_scheme_id", name="uq_assembly_line"),)

    id = db.Column(db.Integer, primary_key=True)
    assembly_scheme_id = db.Column(db.Integer, db.ForeignKey("schemes.id"), nullable=False)
    line_scheme_id = db.Column(db.Integer, db.ForeignKey("line_schemes.id"), nullable=False)

    assembly_scheme = db.relationship("Scheme", back_populates="line_links")
    line_scheme = db.relationship("LineScheme")


class LineInstance(TimestampMixin, db.Model):
    __tablename__ = "line_instances"

    id = db.Column(db.Integer, primary_key=True)
    line_scheme_id = db.Column(db.Integer, db.ForeignKey("line_schemes.id"), nullable=False)
    code = db.Column(db.String(64), nullable=False, unique=True)
    name = db.Column(db.String(128), nullable=False)
    status = db.Column(db.String(16), nullable=False, default="active")

    line_scheme = db.relationship("LineScheme")
    stations = db.relationship("StationInstance", back_populates="line_instance", cascade="all, delete-orphan")

    def to_dict(self, detailed=False):
        data = {
            "id": self.id,
            "line_scheme_id": self.line_scheme_id,
            "line_scheme_code": self.line_scheme.code,
            "line_scheme_name": self.line_scheme.name,
            "code": self.code,
            "name": self.name,
            "status": self.status,
        }
        if detailed:
            data["stations"] = [item.to_dict() for item in sorted(self.stations, key=lambda x: x.sequence)]
        return data


class StationInstance(TimestampMixin, db.Model):
    __tablename__ = "station_instances"
    __table_args__ = (
        db.UniqueConstraint("line_instance_id", "code", name="uq_station_instance_code"),
        db.UniqueConstraint("line_instance_id", "sequence", name="uq_station_instance_sequence"),
    )

    id = db.Column(db.Integer, primary_key=True)
    line_instance_id = db.Column(db.Integer, db.ForeignKey("line_instances.id"), nullable=False)
    station_scheme_id = db.Column(db.Integer, db.ForeignKey("station_schemes.id"), nullable=False)
    code = db.Column(db.String(64), nullable=False)
    name = db.Column(db.String(128), nullable=False)
    sequence = db.Column(db.Integer, nullable=False)
    enabled = db.Column(db.Boolean, nullable=False, default=True)

    line_instance = db.relationship("LineInstance", back_populates="stations")
    station_scheme = db.relationship("StationScheme")

    def to_dict(self):
        return {
            "id": self.id,
            "line_instance_id": self.line_instance_id,
            "station_scheme_id": self.station_scheme_id,
            "station_scheme_code": self.station_scheme.code,
            "station_scheme_name": self.station_scheme.name,
            "require_bom": self.station_scheme.require_bom,
            "code": self.code,
            "name": self.name,
            "sequence": self.sequence,
            "enabled": self.enabled,
        }
