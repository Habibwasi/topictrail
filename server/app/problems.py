"""RFC 9457 problem responses (openapi.yaml `components.schemas.Problem`).

Clients branch on `code`, never on `title` or `detail`. The HTTP-exception handler
turns any `HTTPException` into this shape so no route returns `{"detail": ...}`.
"""

from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

# Stable codes the API contract promises, keyed by status.
_STATUS_CODES: dict[int, str] = {
    400: "VALIDATION_FAILED",
    401: "UNAUTHENTICATED",
    403: "CONSENT_REQUIRED",
    404: "NOT_FOUND",
    405: "NOT_FOUND",
    409: "TRACKING_PAUSED",
    413: "PAYLOAD_TOO_LARGE",
    422: "VALIDATION_FAILED",
    429: "RATE_LIMITED",
    500: "INTERNAL",
    503: "UNAVAILABLE",
}


def problem_response(
    status: int,
    title: str,
    *,
    code: str | None = None,
    detail: str | None = None,
    errors: list[dict[str, Any]] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    body: dict[str, Any] = {
        "type": "about:blank",
        "title": title,
        "status": status,
        "code": code or _STATUS_CODES.get(status, "INTERNAL"),
    }
    if detail is not None:
        body["detail"] = detail
    if errors is not None:
        body["errors"] = errors
    return JSONResponse(
        body, status_code=status, media_type="application/problem+json", headers=headers
    )


async def _http_exception_handler(request: Request, exc: HTTPException) -> JSONResponse:
    title = exc.detail if isinstance(exc.detail, str) else "Request failed"
    return problem_response(exc.status_code, title, headers=exc.headers)


async def _validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    errors = [
        {"location": ".".join(str(p) for p in e.get("loc", ())), "message": e.get("msg", "")}
        for e in exc.errors()
    ]
    return problem_response(
        422, "Request validation failed", code="VALIDATION_FAILED", errors=errors
    )


def install_problem_handlers(app: FastAPI) -> None:
    """Make every raised HTTPException and validation error RFC 9457-shaped."""
    app.add_exception_handler(HTTPException, _http_exception_handler)
    app.add_exception_handler(RequestValidationError, _validation_exception_handler)
