"""RFC 9457 problem responses (R-24) that never contain captured content (R-25).

Every error leaves the API as `application/problem+json` with a stable `code`. Validation
errors keep only the location and pydantic's message, never the rejected value. Unexpected
errors are logged by type and route only: their message could contain a URL or title.
"""

import logging
from typing import Any

import psycopg
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .crypto import KeyServiceUnavailableError

log = logging.getLogger("topictrail.api")

MEDIA_TYPE = "application/problem+json"
MAX_BODY_BYTES = 5 * 1024 * 1024

_TITLES = {
    "UNAUTHENTICATED": "Sign in again",
    # A 401 for an account that is gone, so clients can tell it from a bad token (BAC-42 R-17).
    "ACCOUNT_DELETED": "This account has been deleted",
    # A first sign-in whose email isn't on the sign-up allow-list (BAC-42 R-19).
    "SIGNUP_CLOSED": "Sign-up is closed for this account",
    "CONSENT_REQUIRED": "Consent is required",
    "NOT_FOUND": "Not found",
    "TRACKING_PAUSED": "Tracking is paused",
    "PAYLOAD_TOO_LARGE": "Request body is over 5 MB",
    "VALIDATION_FAILED": "The request doesn't match the API spec",
    "RATE_LIMITED": "Too many requests",
    # Summaries are off, or this account isn't on the self-testing list (BAC-58 R-8).
    "SUMMARIES_DISABLED": "Summaries are not available for this account",
    "INTERNAL": "Internal error",
    "UNAVAILABLE": "Service unavailable",
    # Internal job endpoints only (BAC-45 R-22); not in openapi.yaml's public error codes.
    "FORBIDDEN": "Not allowed",
}
_CODE_FOR_STATUS = {
    401: "UNAUTHENTICATED",
    403: "CONSENT_REQUIRED",
    404: "NOT_FOUND",
    405: "NOT_FOUND",
    409: "TRACKING_PAUSED",
    413: "PAYLOAD_TOO_LARGE",
    422: "VALIDATION_FAILED",
    429: "RATE_LIMITED",
    503: "UNAVAILABLE",
}


class ApiError(Exception):
    """An error with a contract `code`. `detail` must never contain captured content."""

    def __init__(
        self,
        status: int,
        code: str,
        detail: str | None = None,
        errors: list[dict[str, str]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(code)
        self.status = status
        self.code = code
        self.detail = detail
        self.errors = errors
        self.headers = headers  # e.g. `Retry-After` on a 429 (BAC-81 R-4)


def problem(
    status: int,
    code: str,
    detail: str | None = None,
    errors: list[dict[str, str]] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    body: dict[str, Any] = {
        "type": "about:blank",
        "title": _TITLES[code],
        "status": status,
        "code": code,
    }
    if detail:
        body["detail"] = detail
    if errors is not None:
        body["errors"] = errors
    return JSONResponse(body, status_code=status, media_type=MEDIA_TYPE, headers=headers)


def location(loc: tuple[Any, ...] | list[Any]) -> str:
    """`("body", "items", 0, "title")` → `body.items[0].title`."""
    out = ""
    for part in loc:
        if isinstance(part, int):
            out += f"[{part}]"
        else:
            out += ("." if out else "") + str(part)
    return out


def validation_error(loc: tuple[Any, ...] | list[Any], message: str) -> ApiError:
    return ApiError(
        422, "VALIDATION_FAILED", errors=[{"location": location(loc), "message": message}]
    )


def _safe_message(error: dict[str, Any]) -> str:
    # Pydantic messages describe the rule ("String should have at most 1000 characters"),
    # not the value. Errors raised by our own validators carry fixed text.
    message = str(error.get("msg", "Invalid value"))
    return message.removeprefix("Value error, ")


def install(app: FastAPI) -> None:
    """Register the problem handlers and the body-size limit on `app`."""

    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: ApiError) -> JSONResponse:
        return problem(exc.status, exc.code, exc.detail, exc.errors, exc.headers)

    @app.exception_handler(RequestValidationError)
    async def _validation(request: Request, exc: RequestValidationError) -> JSONResponse:
        errors = [
            {"location": location(e.get("loc", ())), "message": _safe_message(e)}
            for e in exc.errors()
        ]
        log.info(
            "validation failed on %s %s: %s",
            request.method,
            request.url.path,
            [e["location"] for e in errors],
        )
        return problem(422, "VALIDATION_FAILED", errors=errors)

    @app.exception_handler(StarletteHTTPException)
    async def _http(request: Request, exc: StarletteHTTPException) -> JSONResponse:
        status = exc.status_code
        code = _CODE_FOR_STATUS.get(status, "INTERNAL" if status >= 500 else "VALIDATION_FAILED")
        # Our own HTTPExceptions (auth.py) use fixed, content-free detail strings.
        detail = exc.detail if isinstance(exc.detail, str) else None
        return problem(status, code, detail, headers=getattr(exc, "headers", None))

    @app.exception_handler(psycopg.OperationalError)
    async def _db_down(request: Request, exc: psycopg.OperationalError) -> JSONResponse:
        log.error(
            "database unavailable on %s %s: %s",
            request.method,
            request.url.path,
            type(exc).__name__,
        )
        return problem(503, "UNAVAILABLE")

    @app.exception_handler(KeyServiceUnavailableError)
    async def _keys_down(request: Request, exc: KeyServiceUnavailableError) -> JSONResponse:
        # Never a deleted account: the key service is down or misconfigured (BAC-47 R-8).
        log.error("key service unavailable on %s %s", request.method, request.url.path)
        return problem(503, "UNAVAILABLE")

    # Not `exception_handler(Exception)`: Starlette re-raises after calling it, and the
    # server then logs the full traceback, message included.
    app.add_middleware(CatchAll)
    app.add_middleware(BodyLimit, limit=MAX_BODY_BYTES)


class CatchAll:
    """Answer unexpected errors with 500 `INTERNAL`, logging only the type and route (R-25)."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = False

        async def tracking_send(message: Message) -> None:
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        try:
            await self.app(scope, receive, tracking_send)
        except Exception as exc:  # noqa: BLE001 - last line of defence
            log.error("unhandled %s on %s %s", type(exc).__name__, scope["method"], scope["path"])
            if not started:
                await problem(500, "INTERNAL")(scope, receive, send)


class BodyLimit:
    """Refuse request bodies over `limit` bytes with 413 before the app parses them (R-26).

    Checks `Content-Length` first, and also counts the bytes of chunked bodies.
    """

    def __init__(self, app: ASGIApp, limit: int) -> None:
        self.app = app
        self.limit = limit

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        too_large = problem(413, "PAYLOAD_TOO_LARGE")
        for name, value in scope.get("headers", []):
            if name == b"content-length" and value.isdigit() and int(value) > self.limit:
                await too_large(scope, receive, send)
                return

        chunks: list[bytes] = []
        size = 0
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            body = message.get("body", b"")
            size += len(body)
            if size > self.limit:
                await too_large(scope, receive, send)
                return
            chunks.append(body)
            if not message.get("more_body", False):
                break

        replayed = False

        async def replay() -> Message:
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": b"".join(chunks), "more_body": False}
            return await receive()

        await self.app(scope, replay, send)
