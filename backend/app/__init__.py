import click
from flask import Flask, jsonify
from flask_login import current_user
from sqlalchemy.exc import IntegrityError

from app.config import Config
from app.errors import BusinessError
from app.extensions import db, login_manager, migrate


def create_app(test_config=None):
    app = Flask(__name__, instance_relative_config=True)
    app.config.from_object(Config)
    if test_config:
        app.config.update(test_config)

    db.init_app(app)
    migrate.init_app(app, db)
    login_manager.init_app(app)

    from app.models import User

    @login_manager.user_loader
    def load_user(user_id):
        user = db.session.get(User, int(user_id))
        return user if user and user.active else None

    @login_manager.unauthorized_handler
    def unauthorized():
        return jsonify({"error": {"code": "UNAUTHORIZED", "message": "Authentication required"}}), 401

    from app.api.auth import bp as auth_bp
    from app.api.catalog import bp as catalog_bp
    from app.api.kms import bp as kms_bp
    from app.api.production import bp as production_bp

    app.register_blueprint(auth_bp, url_prefix="/api/v1/auth")
    app.register_blueprint(catalog_bp, url_prefix="/api/v1")
    app.register_blueprint(kms_bp, url_prefix="/api/v1/kms")
    app.register_blueprint(production_bp, url_prefix="/api/v1")

    @app.get("/api/v1/health")
    def health():
        return jsonify({"status": "ok"})

    @app.errorhandler(BusinessError)
    def business_error(error):
        body = {"error": {"code": error.code, "message": error.message}}
        if error.details:
            body["error"]["details"] = error.details
        return jsonify(body), error.status

    @app.errorhandler(IntegrityError)
    def integrity_error(error):
        db.session.rollback()
        return jsonify({"error": {"code": "DATA_CONFLICT", "message": "Data conflicts with an existing record"}}), 409

    @app.errorhandler(404)
    def not_found(error):
        return jsonify({"error": {"code": "NOT_FOUND", "message": "Resource not found"}}), 404

    @app.errorhandler(413)
    def too_large(error):
        return jsonify({"error": {"code": "PAYLOAD_TOO_LARGE", "message": "Request body is too large"}}), 413

    @app.cli.command("init-app")
    def init_app():
        from app.services.kms import ensure_business_keys

        username = app.config["ADMIN_USERNAME"]
        user = User.query.filter_by(username=username).first()
        if not user:
            user = User(username=username, display_name="System Administrator", role="admin")
            user.set_password(app.config["ADMIN_PASSWORD"])
            db.session.add(user)
        keys = ensure_business_keys()
        db.session.commit()
        click.echo(f"Administrator: {username}")
        click.echo(f"Signing key: {keys['signing'].serial}")
        click.echo(f"Encryption key: {keys['encryption'].serial}")

    return app
