"""The opaque `cursor` of `GET /v1/items` (BAC-41 R-3, Decision 6; search: BAC-56 R-9).

It holds the last item's `(captured_at, id)` as `v1.` + base64url(`<µs since epoch>|<uuid>`).
It is encoded, not signed: it carries no user ID, and every query still filters by the
token's user (R-15), so a changed cursor only moves the caller within their own items.
"""

import base64
import binascii
from datetime import UTC, datetime, timedelta
from uuid import UUID

from .problems import validation_error

PREFIX = "v1."
MAX_LENGTH = 200
_EPOCH = datetime(1970, 1, 1, tzinfo=UTC)


def encode(captured_at: datetime, item_id: UUID) -> str:
    micros = (captured_at - _EPOCH) // timedelta(microseconds=1)
    raw = f"{micros}|{item_id}".encode()
    return PREFIX + base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode(text: str) -> tuple[datetime, UUID]:
    """The position after which the next page starts; `422` for anything else."""
    try:
        if len(text) > MAX_LENGTH or not text.startswith(PREFIX):
            raise ValueError
        body = text.removeprefix(PREFIX)
        raw = base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)).decode("ascii")
        micros_text, id_text = raw.split("|")
        if not micros_text.lstrip("-").isdigit():
            raise ValueError
        captured_at = _EPOCH + timedelta(microseconds=int(micros_text))
        return captured_at, UUID(id_text)
    except (ValueError, OverflowError, binascii.Error, UnicodeDecodeError):
        raise validation_error(("query", "cursor"), "Invalid cursor") from None


# --- Search (BAC-56 R-9, R-10) ---
# A search re-runs on every page, so its cursor is only the offset into the ranked list:
# `s1.` + base64url(`<offset>`). No query, vector, score or user ID. Its own prefix, so a
# list cursor used with `q`, or a search cursor without `q`, is refused.

SEARCH_PREFIX = "s1."
MAX_OFFSET = 10_000


def encode_search(offset: int) -> str:
    return SEARCH_PREFIX + base64.urlsafe_b64encode(str(offset).encode()).decode().rstrip("=")


def decode_search(text: str) -> int:
    """The offset where the next search page starts; `422` for anything else."""
    try:
        if len(text) > MAX_LENGTH or not text.startswith(SEARCH_PREFIX):
            raise ValueError
        body = text.removeprefix(SEARCH_PREFIX)
        raw = base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)).decode("ascii")
        if not raw.isdigit() or int(raw) > MAX_OFFSET:
            raise ValueError
        return int(raw)
    except (ValueError, binascii.Error, UnicodeDecodeError):
        raise validation_error(("query", "cursor"), "Invalid cursor") from None
