"""`GET /v1/items` and `GET /v1/items/{itemId}` as in `openapi.yaml` (BAC-41).

Kept apart from `routes.py` so keyword search (BAC-55) can extend this file alone (R-18).
"""

from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime

from ..accounts import current_user, open_cipher
from ..config import get_kek
from ..crypto import KeyEncryptionKeys
from ..db import get_conn
from ..problems import validation_error
from ..repo.users import UserRow
from ..services import search_service
from ..services.search_service import BrowsedItem
from .json_shapes import rfc3339
from .schemas import ContentType

router = APIRouter(prefix="/v1")

User = Annotated[UserRow, Depends(current_user)]
Conn = Annotated[psycopg.Connection, Depends(get_conn)]
Kek = Annotated[KeyEncryptionKeys, Depends(get_kek)]
Mode = Literal["KEYWORD", "SEMANTIC", "HYBRID"]

# R-4: `from` and `to` must lie in this range once converted to UTC. Outside it, or when the
# conversion itself overflows (e.g. `9999-12-31T23:00:00-12:00`), the request is a `422`,
# never a `500` from Python or psycopg.
EARLIEST = datetime(1970, 1, 1, tzinfo=UTC)
LATEST = datetime(9999, 1, 1, tzinfo=UTC)


def _utc_in_bounds(value: datetime | None, name: str) -> datetime | None:
    """`value` in UTC, or a `422` at `query.<name>` with a fixed message (never the value)."""
    if value is None:
        return None
    try:
        utc = value.astimezone(UTC)
    except OverflowError:
        utc = None
    if utc is None or not EARLIEST <= utc <= LATEST:
        raise validation_error(("query", name), "Date out of range")
    return utc


def item_json(item: BrowsedItem, *, with_description: bool) -> dict[str, Any]:
    """`ContentItem` (R-7, R-9, R-12). `topicIds` is left out until BAC-57 (Decision 5)."""
    row = item.row
    body: dict[str, Any] = {
        "id": str(row.id),
        "platform": row.platform,
        "platformItemId": row.platform_item_id,
        "sourceUrl": item.source_url,
        "title": item.title,
        "contentType": row.content_type,
        # `real` column: round off float4 noise (0.1 is read back as 0.10000000149).
        "engagementScore": round(row.engagement_score, 6),
        "capturedAt": rfc3339(row.captured_at),
        "lastCapturedAt": rfc3339(row.last_captured_at),
    }
    if with_description:
        body["description"] = item.description
    return body


@router.get("/items", operation_id="searchItems")
def search_items(
    user: User,
    conn: Conn,
    kek: Kek,
    q: Annotated[str | None, Query(min_length=1, max_length=500)] = None,
    mode: Mode = "HYBRID",  # validated; no effect without `q` (R-8)
    from_: Annotated[AwareDatetime | None, Query(alias="from")] = None,
    to: AwareDatetime | None = None,
    content_type: Annotated[ContentType | None, Query(alias="contentType")] = None,
    topic_id: Annotated[UUID | None, Query(alias="topicId")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    cursor: str | None = None,
) -> dict[str, Any]:
    # Decision 3: refuse rather than answer as if searched. Fixed messages, never the value.
    if q is not None:
        raise validation_error(("query", "q"), "Search is not available yet")
    if topic_id is not None:
        raise validation_error(("query", "topicId"), "Topics are not available yet")
    # Bounds first: comparing two aware values with extreme offsets can overflow as well.
    from_ = _utc_in_bounds(from_, "from")
    to = _utc_in_bounds(to, "to")
    if from_ is not None and to is not None and from_ >= to:
        raise validation_error(("query", "from"), "from must be earlier than to")
    page, next_cursor = search_service.list_items(
        conn,
        user.id,
        lambda: open_cipher(kek, user),
        cursor=cursor,
        start=from_,
        end=to,
        content_type=content_type,
        limit=limit,
    )
    return {
        "items": [item_json(item, with_description=False) for item in page],
        "nextCursor": next_cursor,
    }


@router.get("/items/{itemId}", operation_id="getItem")
def get_item(itemId: UUID, user: User, conn: Conn, kek: Kek) -> dict[str, Any]:  # noqa: N803
    item = search_service.get_item(conn, user.id, itemId, lambda: open_cipher(kek, user))
    return item_json(item, with_description=True)
