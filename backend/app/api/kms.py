import base64
import binascii

from flask import Blueprint, jsonify

from app.api.auth import roles_required
from app.api.utils import paginated, payload, required
from app.errors import BusinessError
from app.extensions import db
from app.models import KmsKey
from app.services import kms

bp = Blueprint("kms", __name__, url_prefix="/kms")


def decode_data(value):
    try:
        return base64.b64decode(value, validate=True)
    except (ValueError, binascii.Error) as error:
        raise BusinessError("INVALID_BASE64", "Data must be valid Base64") from error


@bp.get("/keys")
@roles_required("admin")
def keys():
    query = KmsKey.query.order_by(KmsKey.id.desc())
    if purpose := __import__("flask").request.args.get("purpose"):
        query = query.filter_by(purpose=purpose)
    return jsonify(paginated(query, lambda item: item.to_dict()))


@bp.post("/keys")
@roles_required("admin")
def create_key():
    data = payload()
    required(data, "name", "purpose")
    key = kms.create_key(data["name"].strip(), data["purpose"], data.get("serial"))
    db.session.commit()
    return jsonify(key.to_dict()), 201


@bp.patch("/keys/<int:key_id>")
@roles_required("admin")
def update_key(key_id):
    key = db.get_or_404(KmsKey, key_id)
    data = payload()
    if "name" in data:
        key.name = data["name"].strip()
    if "enabled" in data:
        key.enabled = bool(data["enabled"])
    db.session.commit()
    return jsonify(key.to_dict())


@bp.post("/encrypt")
@roles_required("admin")
def encrypt():
    data = payload()
    required(data, "key_serial", "data")
    result = kms.encrypt(decode_data(data["data"]), data["key_serial"])
    db.session.commit()
    result["nonce"] = base64.b64encode(result["nonce"]).decode()
    result["ciphertext"] = base64.b64encode(result["ciphertext"]).decode()
    return jsonify(result)


@bp.post("/decrypt")
@roles_required("admin")
def decrypt():
    data = payload()
    required(data, "key_serial", "nonce", "ciphertext")
    try:
        plaintext = kms.decrypt(
            decode_data(data["ciphertext"]), decode_data(data["nonce"]), data["key_serial"]
        )
    except BusinessError:
        db.session.commit()
        raise
    db.session.commit()
    return jsonify({
        "key_serial": data["key_serial"],
        "plaintext": base64.b64encode(plaintext).decode(),
        "text": plaintext.decode("utf-8", errors="replace"),
    })


@bp.post("/sign")
@roles_required("admin")
def sign():
    data = payload()
    required(data, "key_serial", "data")
    result = kms.sign(decode_data(data["data"]), data["key_serial"])
    db.session.commit()
    return jsonify(result)


@bp.post("/verify")
@roles_required("admin")
def verify():
    data = payload()
    required(data, "key_serial", "data", "signature")
    result = kms.verify(decode_data(data["data"]), data["signature"], data["key_serial"])
    db.session.commit()
    return jsonify(result)
