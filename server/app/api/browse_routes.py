"""`GET /v1/items` and `GET /v1/items/{itemId}` as in `openapi.yaml` (BAC-41), and search
with `q` (BAC-56).

Kept apart from `routes.py` so keyword search (BAC-55) can extend this file alone (R-18).
"""

from datetime import UTC, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Query
from pydantic import AwareDatetime

from ..accounts import current_user, open_cipher
from ..config import get_kek, search_candidates
from ..crypto import KeyEncryptionKeys
from ..db import get_conn
from ..problems import validation_error
from ..repo.users import UserRow
from ..services import search_service, topic_service
from ..services.search_service import BrowsedItem, EmbedderLoader, SearchHit
from .routes import rfc3339
from .schemas import ContentType

router = APIRouter(prefix="/v1")

User = Annotated[UserRow, Depends(current_user)]
Conn = Annotated[psycopg.Connection, Depends(get_conn)]
Kek = Annotated[KeyEncryptionKeys, Depends(get_kek)]
Mode = Literal["KEYWORD", "SEMANTIC", "HYBRID"]


def embedder_loader() -> EmbedderLoader:
    """FastAPI dependency: how to get the model. Only a semantic search calls it (R-20)."""
    return search_service.load_model


Embedders = Annotated[EmbedderLoader, Depends(embedder_loader)]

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
    """`ContentItem` (R-7, R-9, R-12), with `topicIds` (BAC-57 R-23)."""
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
        "topicIds": [str(topic_id) for topic_id in item.topic_ids],
    }
    if with_description:
        body["description"] = item.description
    return body


def hit_json(hit: SearchHit) -> dict[str, Any]:
    """A search result: the list fields plus `score` and `matchedChunk` (BAC-56 R-7)."""
    body = item_json(hit.item, with_description=False)
    body["score"] = round(hit.score, 6)
    if hit.matched_chunk is not None and hit.snippet is not None:
        body["matchedChunk"] = {
            "position": hit.matched_chunk.position,
            "textOrigin": hit.matched_chunk.text_origin,
            "snippet": hit.snippet,
        }
    return body


@router.get("/items", operation_id="searchItems")
def search_items(
    user: User,
    conn: Conn,
    kek: Kek,
    load_embedder: Embedders,
    q: Annotated[str | None, Query(min_length=1, max_length=500)] = None,
    # The contract's default. Without `q` it is validated and has no effect (BAC-41 R-8);
    # with `q`, only SEMANTIC is available until BAC-55 (BAC-56 R-2, Decisions 1 and 2).
    mode: Mode = "HYBRID",
    from_: Annotated[AwareDatetime | None, Query(alias="from")] = None,
    to: AwareDatetime | None = None,
    content_type: Annotated[ContentType | None, Query(alias="contentType")] = None,
    topic_id: Annotated[UUID | None, Query(alias="topicId")] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
    cursor: str | None = None,
) -> dict[str, Any]:
    # Fixed messages, never the value (BAC-41 Decision 3, BAC-56 R-16).
    if q is not None:
        q = q.strip()
        if not q:
            raise validation_error(("query", "q"), "Search text is empty")
    # Bounds first: comparing two aware values with extreme offsets can overflow as well.
    from_ = _utc_in_bounds(from_, "from")
    to = _utc_in_bounds(to, "to")
    if from_ is not None and to is not None and from_ >= to:
        raise validation_error(("query", "from"), "from must be earlier than to")
    if q is not None:
        hits, next_cursor = search_service.search(
            conn,
            user.id,
            lambda: open_cipher(kek, user),
            load_embedder,
            q=q,
            mode=mode,
            cursor=cursor,
            start=from_,
            end=to,
            content_type=content_type,
            limit=limit,
            candidates=search_candidates(),
            topic_id=topic_id,
        )
        return {"items": [hit_json(hit) for hit in hits], "nextCursor": next_cursor}
    page, next_cursor = search_service.list_items(
        conn,
        user.id,
        lambda: open_cipher(kek, user),
        cursor=cursor,
        start=from_,
        end=to,
        content_type=content_type,
        limit=limit,
        topic_id=topic_id,
    )
    return {
        "items": [item_json(item, with_description=False) for item in page],
        "nextCursor": next_cursor,
    }


@router.get("/topics", operation_id="listTopics")
def list_topics(user: User, conn: Conn, kek: Kek) -> dict[str, Any]:
    """`SearchService.groupByTopic(userId)` (BAC-57 R-22): largest first, no empty topics;
    `name` is null for a topic that lost a member and isn't rebuilt yet (R-21b)."""
    found = topic_service.list_topics(conn, user.id, lambda: open_cipher(kek, user))
    return {
        "topics": [
            {
                "id": str(t.id),
                "name": t.name,
                "itemCount": t.item_count,
                "isStale": t.is_stale,
                "hasSummary": False,  # until BAC-58
                "updatedAt": rfc3339(t.updated_at),
            }
            for t in found
        ]
    }


@router.get("/items/{itemId}", operation_id="getItem")
def get_item(itemId: UUID, user: User, conn: Conn, kek: Kek) -> dict[str, Any]:  # noqa: N803
    item = search_service.get_item(conn, user.id, itemId, lambda: open_cipher(kek, user))
    return item_json(item, with_description=True)
