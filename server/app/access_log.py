"""Access log without query strings or client addresses (BAC-54 R-15).

uvicorn logs each request as `(client_addr, method, path_with_query, http_version, status)`.
Search text travels in the query string (`GET /v1/items?q=…`) and the access log ends up
in Cloud Logging, so this formatter keeps only the method, the path and the status. If
the record ever has another shape, it logs a fixed line instead of the raw arguments.
"""

import logging
from copy import copy

from uvicorn.logging import ColourizedFormatter

UNEXPECTED = "access line in an unexpected format (not logged)"


class AccessFormatter(ColourizedFormatter):
    def __init__(self, fmt: str | None = None, use_colors: bool | None = None) -> None:
        super().__init__(fmt or "%(levelprefix)s %(message)s", use_colors=use_colors)

    def format(self, record: logging.LogRecord) -> str:
        safe = copy(record)  # other handlers see the record unchanged
        safe.msg, safe.args = _safe_message(record.args), None
        return super().format(safe)


def _safe_message(args: object) -> str:
    if not (isinstance(args, tuple) and len(args) == 5):
        return UNEXPECTED
    _client, method, path_with_query, _version, status = args
    if not (isinstance(method, str) and isinstance(path_with_query, str)):
        return UNEXPECTED
    if not isinstance(status, int):
        return UNEXPECTED
    path = path_with_query.split("?", 1)[0]
    return f"{method} {path} {status}"
