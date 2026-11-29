"""`content_items`, `engagement_events` and `upload_receipts`."""

from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID, uuid4

import psycopg

_EVENT_FIELDS = (
    "occurred_at",
    "metric",
    "observed_value",
    "threshold_value",
    "rule_version",
    "watched_seconds",
    "video_duration_seconds",
    "active_dwell_seconds",
    "scroll_depth_ratio",
)


@dataclass(frozen=True)
class ItemRow:
    """A stored item as read back: `source_url`, `title` and `description` still encrypted.

    Leaves out `url_hash` and `client_item_id`, which are never shown (BAC-44 R-6).
    """

    id: UUID
    platform: str
    platform_item_id: str | None
    source_url: bytes
    title: bytes
    description: bytes | None
    content_type: str
    engagement_score: float
    captured_at: datetime
    last_captured_at: datetime


@dataclass(frozen=True)
class EventRow:
    id: UUID
    content_item_id: UUID
    occurred_at: datetime
    metric: str
    observed_value: float
    threshold_value: float
    rule_version: str
    watched_seconds: float | None
    video_duration_seconds: float | None
    active_dwell_seconds: float | None
    scroll_depth_ratio: float | None


@dataclass(frozen=True)
class NewItem:
    id: UUID
    client_item_id: UUID
    platform: str
    platform_item_id: str | None
    url_hash: bytes
    source_url: bytes
    title: bytes
    description: bytes | None
    content_type: str
    engagement_score: float
    captured_at: datetime


def existing_receipts(
    conn: psycopg.Connection, user_id: UUID, client_item_ids: list[UUID]
) -> set[UUID]:
    rows = conn.execute(
        "SELECT client_item_id FROM upload_receipts "
        "WHERE user_id = %s AND client_item_id = ANY(%s)",
        (user_id, client_item_ids),
    ).fetchall()
    return {row[0] for row in rows}


def find_text(
    conn: psycopg.Connection, user_id: UUID, item_id: UUID
) -> tuple[bytes, bytes | None] | None:
    """The encrypted title and description of one item, or None if it doesn't exist."""
    row = conn.execute(
        "SELECT title, description FROM content_items WHERE user_id = %s AND id = %s",
        (user_id, item_id),
    ).fetchone()
    if row is None:
        return None
    return bytes(row[0]), None if row[1] is None else bytes(row[1])


def lock_item(conn: psycopg.Connection, user_id: UUID, item_id: UUID) -> bool:
    """Lock the item row until the transaction ends. False if the item no longer exists."""
    row = conn.execute(
        "SELECT 1 FROM content_items WHERE user_id = %s AND id = %s FOR UPDATE",
        (user_id, item_id),
    ).fetchone()
    return row is not None


def mark_embedding_skipped(
    conn: psycopg.Connection, user_id: UUID, item_id: UUID, model_version: str
) -> None:
    """The embedding job can never process this item with `model_version` (BAC-45 R-12)."""
    conn.execute(
        "UPDATE content_items SET embedding_skipped_version = %s WHERE user_id = %s AND id = %s",
        (model_version, user_id, item_id),
    )


def find_by_url_hash(conn: psycopg.Connection, user_id: UUID, url_hash: bytes) -> UUID | None:
    row = conn.execute(
        "SELECT id FROM content_items WHERE user_id = %s AND url_hash = %s",
        (user_id, url_hash),
    ).fetchone()
    return row[0] if row else None


def insert_item(conn: psycopg.Connection, user_id: UUID, item: NewItem) -> None:
    conn.execute(
        "INSERT INTO content_items (id, user_id, client_item_id, platform, platform_item_id, "
        "url_hash, source_url, title, description, content_type, engagement_score, "
        "captured_at, last_captured_at) "
        "VALUES (%s, %s, %s, %s::source_platform, %s, %s, %s, %s, %s, %s::content_type, "
        "%s, %s, %s)",
        (
            item.id,
            user_id,
            item.client_item_id,
            item.platform,
            item.platform_item_id,
            item.url_hash,
            item.source_url,
            item.title,
            item.description,
            item.content_type,
            item.engagement_score,
            item.captured_at,
            item.captured_at,
        ),
    )


def merge_capture(
    conn: psycopg.Connection,
    user_id: UUID,
    item_id: UUID,
    engagement_score: float,
    captured_at: datetime,
) -> None:
    """Another capture of a stored URL (R-17): widen the capture times, keep the best score.

    The stored URL, title and description are never overwritten.
    """
    conn.execute(
        "UPDATE content_items SET "
        "captured_at = LEAST(captured_at, %s), "
        "last_captured_at = GREATEST(last_captured_at, %s), "
        "engagement_score = GREATEST(engagement_score, %s) "
        "WHERE user_id = %s AND id = %s",
        (captured_at, captured_at, engagement_score, user_id, item_id),
    )


def insert_events(
    conn: psycopg.Connection, user_id: UUID, item_id: UUID, events: Iterable[dict[str, Any]]
) -> None:
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO engagement_events (id, user_id, content_item_id, occurred_at, metric, "
            "observed_value, threshold_value, rule_version, watched_seconds, "
            "video_duration_seconds, active_dwell_seconds, scroll_depth_ratio) "
            "VALUES (%s, %s, %s, %s, %s::engagement_metric, %s, %s, %s, %s, %s, %s, %s)",
            [
                (uuid4(), user_id, item_id, *(event.get(name) for name in _EVENT_FIELDS))
                for event in events
            ],
        )


def insert_receipt(
    conn: psycopg.Connection, user_id: UUID, client_item_id: UUID, item_id: UUID
) -> None:
    conn.execute(
        "INSERT INTO upload_receipts (user_id, client_item_id, content_item_id) "
        "VALUES (%s, %s, %s)",
        (user_id, client_item_id, item_id),
    )


def delete_by_ids(conn: psycopg.Connection, user_id: UUID, ids: list[UUID]) -> list[UUID]:
    """Delete the caller's items with these server IDs; others' IDs match nothing (BAC-43 R-3).

    Events, receipts and everything else referencing the item go with it (FK cascade, R-7).
    """
    rows = conn.execute(
        "DELETE FROM content_items WHERE user_id = %s AND id = ANY(%s) RETURNING id",
        (user_id, ids),
    ).fetchall()
    return [row[0] for row in rows]


def delete_by_range(
    conn: psycopg.Connection, user_id: UUID, start: datetime, end: datetime
) -> list[UUID]:
    """Delete the caller's items whose first capture is in `[start, end)` (BAC-43 R-4,
    Decision 1): `captured_at`, the date the dashboard shows. Later captures don't count."""
    rows = conn.execute(
        "DELETE FROM content_items WHERE user_id = %s AND captured_at >= %s AND captured_at < %s "
        "RETURNING id",
        (user_id, start, end),
    ).fetchall()
    return [row[0] for row in rows]


def delete_all(conn: psycopg.Connection, user_id: UUID) -> list[UUID]:
    """Delete every item of the caller (BAC-43 R-5)."""
    rows = conn.execute(
        "DELETE FROM content_items WHERE user_id = %s RETURNING id", (user_id,)
    ).fetchall()
    return [row[0] for row in rows]


def all_items(conn: psycopg.Connection, user_id: UUID) -> list[ItemRow]:
    """Every item of the user, oldest first capture first (BAC-44 R-2)."""
    rows = conn.execute(
        "SELECT id, platform::text, platform_item_id, source_url, title, description, "
        "content_type::text, engagement_score, captured_at, last_captured_at "
        "FROM content_items WHERE user_id = %s ORDER BY captured_at, id",
        (user_id,),
    ).fetchall()
    return [
        ItemRow(
            row[0],
            row[1],
            row[2],
            bytes(row[3]),
            bytes(row[4]),
            None if row[5] is None else bytes(row[5]),
            row[6],
            float(row[7]),
            row[8],
            row[9],
        )
        for row in rows
    ]


def all_events(conn: psycopg.Connection, user_id: UUID) -> list[EventRow]:
    """Every engagement event of the user in one query, grouped by item, oldest first
    within an item (BAC-44 R-4)."""
    rows = conn.execute(
        "SELECT id, content_item_id, occurred_at, metric::text, observed_value, threshold_value, "
        "rule_version, watched_seconds, video_duration_seconds, active_dwell_seconds, "
        "scroll_depth_ratio FROM engagement_events "
        "WHERE user_id = %s ORDER BY content_item_id, occurred_at, id",
        (user_id,),
    ).fetchall()
    return [EventRow(*row) for row in rows]


# --- Browsing (BAC-41) ---


def _columns(with_description: bool) -> str:
    description = "description" if with_description else "NULL::bytea"
    return (
        "id, platform::text, platform_item_id, source_url, title, "
        f"{description}, content_type::text, engagement_score, captured_at, last_captured_at"
    )


def _item_row(row: tuple[Any, ...]) -> ItemRow:
    description = None if row[5] is None else bytes(row[5])
    return ItemRow(row[0], row[1], row[2], bytes(row[3]), bytes(row[4]), description, *row[6:])


def filter_clauses(
    user_id: UUID,
    *,
    start: datetime | None,
    end: datetime | None,
    content_type: str | None,
    topic_id: UUID | None = None,
    alias: str = "",
) -> tuple[list[str], dict[str, Any]]:
    """BAC-41's filters as WHERE fragments and parameters, shared by listing, semantic and
    keyword search so they can't drift (BAC-41 R-4, R-5; BAC-56 R-3; BAC-55 R-2).

    `start`/`end` match the first capture (`captured_at`) in `[start, end)`. `topic_id`
    keeps the members of that topic of the caller only (BAC-57 R-23). `alias` is the table
    alias (`"i."`) when `content_items` is joined.
    """
    where = [f"{alias}user_id = %(user)s"]
    params: dict[str, Any] = {"user": user_id}
    if start is not None:
        where.append(f"{alias}captured_at >= %(start)s")
        params["start"] = start
    if end is not None:
        where.append(f"{alias}captured_at < %(end)s")
        params["end"] = end
    if content_type is not None:
        where.append(f"{alias}content_type = %(type)s::content_type")
        params["type"] = content_type
    if topic_id is not None:
        table = alias or "content_items."
        where.append(
            "EXISTS (SELECT 1 FROM topic_memberships m "
            f"WHERE m.user_id = {table}user_id AND m.content_item_id = {table}id "
            "AND m.topic_id = %(topic)s)"
        )
        params["topic"] = topic_id
    return where, params


def list_page(
    conn: psycopg.Connection,
    user_id: UUID,
    *,
    after: tuple[datetime, UUID] | None,
    start: datetime | None,
    end: datetime | None,
    content_type: str | None,
    limit: int,
    topic_id: UUID | None = None,
) -> list[ItemRow]:
    """The caller's items, newest first by first capture, then by ID (BAC-41 R-1).

    `after` is the last item of the previous page. `start`/`end` match `captured_at` only
    (R-4, Decision 1), the same rule as `delete_by_range`. Without a description (R-7).
    `topic_id` keeps the members of that topic of the caller only (BAC-57 R-23).
    """
    where, params = filter_clauses(
        user_id, start=start, end=end, content_type=content_type, topic_id=topic_id
    )
    params["limit"] = limit
    if after is not None:
        where.append("(captured_at, id) < (%(after_at)s, %(after_id)s)")
        params["after_at"], params["after_id"] = after
    rows = conn.execute(
        f"SELECT {_columns(False)} FROM content_items WHERE {' AND '.join(where)} "  # noqa: S608
        "ORDER BY captured_at DESC, id DESC LIMIT %(limit)s",
        params,
    ).fetchall()
    return [_item_row(row) for row in rows]


def find_one(conn: psycopg.Connection, user_id: UUID, item_id: UUID) -> ItemRow | None:
    """The caller's item with its description; None if missing or another user's (R-10)."""
    row = conn.execute(
        f"SELECT {_columns(True)} FROM content_items WHERE user_id = %s AND id = %s",  # noqa: S608
        (user_id, item_id),
    ).fetchone()
    return None if row is None else _item_row(row)


def find_by_ids(conn: psycopg.Connection, user_id: UUID, ids: list[UUID]) -> dict[UUID, ItemRow]:
    """The caller's items with these IDs, without descriptions (BAC-56 R-7, R-15).

    Another user's ID matches nothing. Unordered: the caller keeps its own ranking.
    """
    rows = conn.execute(
        f"SELECT {_columns(False)} FROM content_items "  # noqa: S608
        "WHERE user_id = %s AND id = ANY(%s)",
        (user_id, ids),
    ).fetchall()
    return {row[0]: _item_row(row) for row in rows}


KEYWORD_BATCH = 500  # BAC-55 R-20.3: rows of plaintext held at once


def count_for_search(
    conn: psycopg.Connection,
    user_id: UUID,
    *,
    start: datetime | None,
    end: datetime | None,
    content_type: str | None,
    topic_id: UUID | None = None,
) -> int:
    """How many of the caller's items pass the filters. Keyword search checks its cap with
    this before it reads any text (BAC-55 R-20.1)."""
    where, params = filter_clauses(
        user_id, start=start, end=end, content_type=content_type, topic_id=topic_id
    )
    row = conn.execute(
        f"SELECT count(*) FROM content_items WHERE {' AND '.join(where)}",  # noqa: S608
        params,
    ).fetchone()
    return int(row[0]) if row else 0


def texts_for_search(
    conn: psycopg.Connection,
    user_id: UUID,
    *,
    start: datetime | None,
    end: datetime | None,
    content_type: str | None,
    topic_id: UUID | None = None,
    batch: int = KEYWORD_BATCH,
) -> Iterator[list[tuple[UUID, bytes, bytes | None]]]:
    """The encrypted title and description of the caller's filtered items, in batches of
    `batch` rows ordered by ID (keyset), so only one batch is in memory at a time
    (BAC-55 R-7, R-20.3). Every item once, embedded or not (R-2)."""
    after: UUID | None = None
    while True:
        where, params = filter_clauses(
            user_id, start=start, end=end, content_type=content_type, topic_id=topic_id
        )
        params["limit"] = batch
        if after is not None:
            where.append("id > %(after)s")
            params["after"] = after
        rows = conn.execute(
            f"SELECT id, title, description FROM content_items WHERE {' AND '.join(where)} "  # noqa: S608
            "ORDER BY id LIMIT %(limit)s",
            params,
        ).fetchall()
        if not rows:
            return
        yield [(r[0], bytes(r[1]), None if r[2] is None else bytes(r[2])) for r in rows]
        if len(rows) < batch:
            return
        after = rows[-1][0]
