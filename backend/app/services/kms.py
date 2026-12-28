import base64
import json
import os
import uuid

from cryptography.exceptions import InvalidSignature, InvalidTag
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from flask import current_app

from app.errors import BusinessError
from app.extensions import db
from app.models.kms import KmsAudit, KmsKey


def master_key():
    configured = current_app.config.get("KMS_MASTER_KEY", "")
    if not configured:
        raise BusinessError("KMS_NOT_CONFIGURED", "KMS_MASTER_KEY is required", 503)
    try:
        key = base64.urlsafe_b64decode(configured.encode())
    except Exception as error:
        raise BusinessError("KMS_NOT_CONFIGURED", "KMS_MASTER_KEY must be Base64", 503) from error
    if len(key) != 32:
        raise BusinessError("KMS_NOT_CONFIGURED", "KMS_MASTER_KEY must decode to 32 bytes", 503)
    return key


def _unwrap(key):
    try:
        return AESGCM(master_key()).decrypt(key.wrap_nonce, key.wrapped_key, key.serial.encode())
    except InvalidTag as error:
        raise BusinessError("KEY_UNWRAP_FAILED", "Unable to unwrap key material", 500) from error


def create_key(name, purpose, serial=None, commit=False):
    if purpose not in {"encryption", "signing"}:
        raise BusinessError("INVALID_KEY_PURPOSE", "Invalid key purpose")
    serial = serial or f"{purpose[:3].upper()}-{uuid.uuid4().hex[:16].upper()}"
    if KmsKey.query.filter_by(serial=serial).first():
        raise BusinessError("DUPLICATE_KEY_SERIAL", "Key serial already exists", 409)
    if purpose == "encryption":
        raw_key = AESGCM.generate_key(bit_length=256)
        algorithm = "AES-256-GCM"
        public_key = None
    else:
        private_key = Ed25519PrivateKey.generate()
        raw_key = private_key.private_bytes_raw()
        public_key = private_key.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
        algorithm = "Ed25519"
    nonce_for_wrap = os.urandom(12)
    wrapped = AESGCM(master_key()).encrypt(nonce_for_wrap, raw_key, serial.encode())
    key = KmsKey(
        serial=serial,
        name=name,
        purpose=purpose,
        algorithm=algorithm,
        wrapped_key=wrapped,
        wrap_nonce=nonce_for_wrap,
        public_key=public_key,
    )
    db.session.add(key)
    if commit:
        db.session.commit()
    else:
        db.session.flush()
    return key


def ensure_business_keys():
    signing_serial = current_app.config.get("MES_SIGNING_KEY_SERIAL") or "MES-SIGN-001"
    encryption_serial = current_app.config.get("MES_ENCRYPTION_KEY_SERIAL") or "MES-ENC-001"
    signing = KmsKey.query.filter_by(serial=signing_serial).first()
    encryption = KmsKey.query.filter_by(serial=encryption_serial).first()
    if not signing:
        signing = create_key("MES production signing", "signing", signing_serial)
    if not encryption:
        encryption = create_key("MES sensitive attributes", "encryption", encryption_serial)
    return {"signing": signing, "encryption": encryption}


def get_key(serial, purpose=None):
    key = KmsKey.query.filter_by(serial=serial).first()
    if not key or not key.enabled:
        raise BusinessError("KEY_UNAVAILABLE", "Key is unavailable", 422)
    if purpose and key.purpose != purpose:
        raise BusinessError("KEY_PURPOSE_MISMATCH", "Key cannot be used for this operation")
    return key


def audit(key, operation, source, success):
    db.session.add(KmsAudit(key_serial=key, operation=operation, source=source, success=success))


def encrypt(data, serial, source="tool"):
    key = get_key(serial, "encryption")
    nonce = os.urandom(12)
    ciphertext = AESGCM(_unwrap(key)).encrypt(nonce, data, serial.encode())
    audit(key.serial, "encrypt", source, True)
    return {"key_serial": key.serial, "algorithm": key.algorithm, "nonce": nonce, "ciphertext": ciphertext}


def decrypt(data, nonce, serial, source="tool"):
    key = get_key(serial, "encryption")
    try:
        plaintext = AESGCM(_unwrap(key)).decrypt(nonce, data, serial.encode())
    except (InvalidTag, ValueError) as error:
        audit(key.serial, "decrypt", source, False)
        raise BusinessError("DECRYPTION_FAILED", "Ciphertext authentication failed") from error
    audit(key.serial, "decrypt", source, True)
    return plaintext


def sign(data, serial=None, source="tool"):
    serial = serial or current_app.config.get("MES_SIGNING_KEY_SERIAL") or "MES-SIGN-001"
    key = get_key(serial, "signing")
    private_key = Ed25519PrivateKey.from_private_bytes(_unwrap(key))
    signature = base64.b64encode(private_key.sign(data)).decode()
    audit(key.serial, "sign", source, True)
    return {"key_serial": key.serial, "algorithm": key.algorithm, "signature": signature}


def verify(data, signature, serial, source="tool"):
    key = get_key(serial, "signing")
    if not key.public_key:
        raise BusinessError("PUBLIC_KEY_UNAVAILABLE", "Public key is unavailable")
    try:
        Ed25519PublicKey.from_public_bytes(key.public_key).verify(base64.b64decode(signature), data)
        valid = True
    except (InvalidSignature, ValueError):
        valid = False
    audit(key.serial, "verify", source, valid)
    return {"valid": valid, "key_serial": key.serial, "algorithm": key.algorithm}


def encrypt_attribute(value):
    serial = current_app.config.get("MES_ENCRYPTION_KEY_SERIAL") or "MES-ENC-001"
    raw = json.dumps(value, ensure_ascii=False).encode()
    result = encrypt(raw, serial, "business")
    return {
        "encrypted": True,
        "key_serial": result["key_serial"],
        "nonce": result["nonce"],
        "ciphertext": result["ciphertext"],
        "value_text": "",
    }


def decrypt_sensitive(item):
    if not item.encrypted:
        return json.loads(item.value_text) if item.value_text else None
    plaintext = decrypt(item.ciphertext, item.nonce, item.key_serial, "business")
    return json.loads(plaintext.decode())
