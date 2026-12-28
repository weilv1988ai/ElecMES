from app.extensions import db
from app.models.base import TimestampMixin, iso, utcnow


class KmsKey(TimestampMixin, db.Model):
    __tablename__ = "kms_keys"

    id = db.Column(db.Integer, primary_key=True)
    serial = db.Column(db.String(64), nullable=False, unique=True)
    name = db.Column(db.String(128), nullable=False)
    purpose = db.Column(db.String(16), nullable=False)
    algorithm = db.Column(db.String(32), nullable=False)
    wrapped_key = db.Column(db.LargeBinary, nullable=False)
    wrap_nonce = db.Column(db.LargeBinary, nullable=False)
    public_key = db.Column(db.LargeBinary)
    enabled = db.Column(db.Boolean, nullable=False, default=True)

    def to_dict(self, include_public=True):
        import base64

        data = {
            "id": self.id,
            "serial": self.serial,
            "name": self.name,
            "purpose": self.purpose,
            "algorithm": self.algorithm,
            "enabled": self.enabled,
            "created_at": iso(self.created_at),
        }
        if include_public and self.public_key:
            data["public_key"] = base64.b64encode(self.public_key).decode()
        return data


class KmsAudit(db.Model):
    __tablename__ = "kms_audit"

    id = db.Column(db.Integer, primary_key=True)
    key_serial = db.Column(db.String(64), nullable=False, index=True)
    operation = db.Column(db.String(16), nullable=False)
    source = db.Column(db.String(32), nullable=False, default="tool")
    success = db.Column(db.Boolean, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
