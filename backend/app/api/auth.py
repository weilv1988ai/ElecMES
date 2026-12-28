from functools import wraps

from flask import Blueprint, jsonify
from flask_login import current_user, login_required, login_user, logout_user

from app.api.utils import paginated, payload, required
from app.errors import BusinessError
from app.extensions import db
from app.models import User

bp = Blueprint("auth", __name__, url_prefix="/auth")
ROLES = {"admin", "engineer", "operator", "repair", "viewer"}


def roles_required(*roles):
    def decorator(view):
        @wraps(view)
        @login_required
        def wrapped(*args, **kwargs):
            if current_user.role not in roles:
                raise BusinessError("FORBIDDEN", "Insufficient permissions", 403)
            return view(*args, **kwargs)

        return wrapped

    return decorator


@bp.post("/login")
def login():
    data = payload()
    required(data, "username", "password")
    user = User.query.filter_by(username=data["username"].strip()).first()
    if not user or not user.active or not user.check_password(data["password"]):
        raise BusinessError("INVALID_CREDENTIALS", "Invalid username or password", 401)
    login_user(user)
    return jsonify({"user": user.to_dict()})


@bp.post("/logout")
@login_required
def logout():
    logout_user()
    return jsonify({"ok": True})


@bp.get("/me")
@login_required
def me():
    return jsonify({"user": current_user.to_dict()})


@bp.get("/users")
@roles_required("admin")
def users():
    return jsonify(paginated(User.query.order_by(User.id), lambda item: item.to_dict()))


@bp.post("/users")
@roles_required("admin")
def create_user():
    data = payload()
    required(data, "username", "display_name", "password", "role")
    if data["role"] not in ROLES:
        raise BusinessError("INVALID_ROLE", "Invalid role")
    if len(data["password"]) < 8:
        raise BusinessError("WEAK_PASSWORD", "Password must contain at least 8 characters")
    if User.query.filter_by(username=data["username"].strip()).first():
        raise BusinessError("DUPLICATE_CODE", "Username already exists", 409)
    user = User(
        username=data["username"].strip(),
        display_name=data["display_name"].strip(),
        role=data["role"],
        active=data.get("active", True),
    )
    user.set_password(data["password"])
    db.session.add(user)
    db.session.commit()
    return jsonify(user.to_dict()), 201


@bp.patch("/users/<int:user_id>")
@roles_required("admin")
def update_user(user_id):
    user = db.get_or_404(User, user_id)
    data = payload()
    if "role" in data:
        if data["role"] not in ROLES:
            raise BusinessError("INVALID_ROLE", "Invalid role")
        user.role = data["role"]
    if "display_name" in data:
        user.display_name = data["display_name"].strip()
    if "active" in data:
        if user.id == current_user.id and not data["active"]:
            raise BusinessError("CANNOT_DISABLE_SELF", "You cannot disable your own account", 409)
        user.active = bool(data["active"])
    if data.get("password"):
        if len(data["password"]) < 8:
            raise BusinessError("WEAK_PASSWORD", "Password must contain at least 8 characters")
        user.set_password(data["password"])
    db.session.commit()
    return jsonify(user.to_dict())
