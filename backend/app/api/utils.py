from flask import request

from app.errors import BusinessError


def payload():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise BusinessError("INVALID_JSON", "A JSON object is required", 400)
    return data


def required(data, *fields):
    missing = [field for field in fields if data.get(field) in (None, "")]
    if missing:
        raise BusinessError("REQUIRED_FIELDS", "Required fields are missing", 422, {"fields": missing})


def page_args():
    page = max(request.args.get("page", 1, type=int), 1)
    page_size = min(max(request.args.get("page_size", 20, type=int), 1), 200)
    return page, page_size


def paginated(query, serializer):
    page, page_size = page_args()
    result = query.paginate(page=page, per_page=page_size, error_out=False)
    return {
        "items": [serializer(item) for item in result.items],
        "total": result.total,
        "page": page,
        "page_size": page_size,
    }


def integer(value, field, minimum=None):
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        raise BusinessError("INVALID_NUMBER", f"{field} must be an integer")
    if minimum is not None and parsed < minimum:
        raise BusinessError("INVALID_NUMBER", f"{field} must be at least {minimum}")
    return parsed
