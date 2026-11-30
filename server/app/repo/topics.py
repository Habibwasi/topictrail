"""SQL for topics and memberships (BAC-57 R-1 to R-3, R-15, R-18, R-21 to R-23).

Every statement filters on the caller's `user_id`. Names stay encrypted here; the services
decrypt them.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import psycopg

LOCK_NAMESPACE = 57  # pg_advisory_xact_lock(57, hashtext(user)): one lock per user (R-15)


def lock_user(conn: psycopg.Connection, user_id: UUID) -> None:
    """The per-user topic lock, held to the end of the transaction. Taken first by the regroup
    write, and before any row lock by the embed and delete transactions (R-15, R-21, R-21a)."""
    conn.execute(
        "SELECT pg_advisory_xact_lock(%s, hashtext(%s::text))", (LOCK_NAMESPACE, str(user_id))
    )


# --- Input of a regroup (R-4, R-5, R-20) ---


@dataclass(frozen=True)
class InputChunk:
    item_id: UUID
    chunk_id: UUID
    content_fingerprint: str
    embedding: bytes | None  # None when only the fingerprints were read


def eligible_count(conn: psycopg.Connection, user_id: UUID, model_version: str) -> int:
    """How many of the user's items have chunks of `model_version`."""
    return conn.execute(
        "SELECT count(*) FROM content_items i WHERE i.user_id = %s AND EXISTS ("
        "  SELECT 1 FROM content_chunks c WHERE c.user_id = i.user_id "
        "  AND c.content_item_id = i.id AND c.embedding_model_version = %s)",
        (user_id, model_version),
    ).fetchone()[0]


def input_chunks(
    conn: psycopg.Connection,
    user_id: UUID,
    model_version: str,
    limit: int,
    *,
    with_embeddings: bool,
) -> list[InputChunk]:
    """The current chunks of the user's `limit` most recently captured items that have any
    (R-4, R-20), ordered by item and position."""
    embedding = "c.embedding" if with_embeddings else "NULL::bytea"
    rows = conn.execute(
        "WITH recent AS ("
        "  SELECT i.id FROM content_items i WHERE i.user_id = %(user)s AND EXISTS ("
        "    SELECT 1 FROM content_chunks c WHERE c.user_id = i.user_id "
        "    AND c.content_item_id = i.id AND c.embedding_model_version = %(version)s) "
        "  ORDER BY i.captured_at DESC, i.id DESC LIMIT %(limit)s) "
        f"SELECT c.content_item_id, c.id, c.content_fingerprint, {embedding} "  # noqa: S608
        "FROM content_chunks c JOIN recent r ON r.id = c.content_item_id "
        "WHERE c.user_id = %(user)s AND c.embedding_model_version = %(version)s "
        "ORDER BY c.content_item_id, c.position",
        {"user": user_id, "version": model_version, "limit": limit},
    ).fetchall()
    return [InputChunk(r[0], r[1], r[2], None if r[3] is None else bytes(r[3])) for r in rows]


def item_texts(
    conn: psycopg.Connection, user_id: UUID, item_ids: Sequence[UUID]
) -> dict[UUID, tuple[bytes, bytes | None]]:
    """Encrypted (title, description) of these items, for naming only (R-5)."""
    rows = conn.execute(
        "SELECT id, title, description FROM content_items WHERE user_id = %s AND id = ANY(%s)",
        (user_id, list(item_ids)),
    ).fetchall()
    return {r[0]: (bytes(r[1]), None if r[2] is None else bytes(r[2])) for r in rows}


# --- State of the user's topics ---


@dataclass(frozen=True)
class TopicState:
    built_version: str | None
    any_stale: bool
    members: dict[UUID, frozenset[UUID]]  # topic id -> ALGORITHM members (R-14, R-17)


def state(conn: psycopg.Connection, user_id: UUID) -> TopicState:
    built = conn.execute(
        "SELECT topics_built_version FROM users WHERE id = %s", (user_id,)
    ).fetchone()
    stale = conn.execute(
        "SELECT EXISTS (SELECT 1 FROM topics WHERE user_id = %s AND is_stale)", (user_id,)
    ).fetchone()[0]
    members: dict[UUID, set[UUID]] = {
        row[0]: set()
        for row in conn.execute("SELECT id FROM topics WHERE user_id = %s", (user_id,)).fetchall()
    }
    for topic_id, item_id in conn.execute(
        "SELECT topic_id, content_item_id FROM topic_memberships "
        "WHERE user_id = %s AND assigned_by = 'ALGORITHM'",
        (user_id,),
    ).fetchall():
        members.setdefault(topic_id, set()).add(item_id)
    return TopicState(
        None if built is None else built[0],
        bool(stale),
        {topic_id: frozenset(items) for topic_id, items in members.items()},
    )


# --- Writing a regroup (R-14, R-15, R-17, R-18) ---


@dataclass(frozen=True)
class NewTopic:
    id: UUID
    name: bytes  # sealed for (user, "topics", id, "name")
    members: tuple[tuple[UUID, float], ...]
    keep: bool  # an existing topic matched by overlap: keep its id and created_at


def write(
    conn: psycopg.Connection,
    user_id: UUID,
    topics: Sequence[NewTopic],
    *,
    algorithm: str,
    algorithm_version: str,
    built_version: str,
    now: datetime,
) -> None:
    """Replace the user's ALGORITHM grouping by `topics`, inside the caller's transaction
    (which already holds `lock_user`). USER memberships and their topics are left alone."""
    keep = [t.id for t in topics if t.keep]
    conn.execute(
        "DELETE FROM topic_memberships WHERE user_id = %s AND assigned_by = 'ALGORITHM'",
        (user_id,),
    )
    conn.execute(
        "DELETE FROM topics t WHERE t.user_id = %s AND NOT (t.id = ANY(%s)) AND NOT EXISTS ("
        "  SELECT 1 FROM topic_memberships m WHERE m.user_id = t.user_id AND m.topic_id = t.id)",
        (user_id, keep),
    )
    for topic in topics:
        if topic.keep:
            conn.execute(
                "UPDATE topics SET name = %s, algorithm = %s, algorithm_version = %s, "
                "is_stale = false, stale_since = NULL, updated_at = %s "
                "WHERE user_id = %s AND id = %s",
                (topic.name, algorithm, algorithm_version, now, user_id, topic.id),
            )
        else:
            conn.execute(
                "INSERT INTO topics (id, user_id, name, algorithm, algorithm_version, "
                "is_stale, stale_since, created_at, updated_at) "
                "VALUES (%s, %s, %s, %s, %s, false, NULL, %s, %s)",
                (topic.id, user_id, topic.name, algorithm, algorithm_version, now, now),
            )
    topic_ids = [t.id for t in topics for _ in t.members]
    item_ids = [item_id for t in topics for item_id, _ in t.members]
    scores = [score for t in topics for _, score in t.members]
    # Only items that still exist produce a row, so an item deleted while the job clustered
    # adds nothing and raises no foreign-key error (R-18). An item a user placed keeps it.
    conn.execute(
        "INSERT INTO topic_memberships (user_id, topic_id, content_item_id, score, created_at) "
        "SELECT %(user)s, t.topic_id, i.id, t.score, %(now)s "
        "FROM unnest(%(topics)s::uuid[], %(items)s::uuid[], %(scores)s::real[]) "
        "  AS t(topic_id, item_id, score) "
        "JOIN content_items i ON i.user_id = %(user)s AND i.id = t.item_id "
        "ON CONFLICT DO NOTHING",
        {"user": user_id, "now": now, "topics": topic_ids, "items": item_ids, "scores": scores},
    )
    # A topic whose members all vanished meanwhile is removed rather than left empty.
    conn.execute(
        "DELETE FROM topics t WHERE t.user_id = %s AND NOT EXISTS ("
        "  SELECT 1 FROM topic_memberships m WHERE m.user_id = t.user_id AND m.topic_id = t.id)",
        (user_id,),
    )
    conn.execute(
        "UPDATE users SET topics_built_version = %s WHERE id = %s", (built_version, user_id)
    )


def mark_skipped(conn: psycopg.Connection, user_id: UUID, topics_version: str) -> None:
    conn.execute(
        "UPDATE users SET topics_skipped_version = %s WHERE id = %s", (topics_version, user_id)
    )


# --- Staleness (R-21, R-21a, R-21b, R-21c) ---


def mark_all_stale(conn: psycopg.Connection, user_id: UUID, now: datetime) -> None:
    """A new embedding: every topic may change, and the stored fingerprint no longer holds."""
    conn.execute(
        "UPDATE topics SET is_stale = true, stale_since = coalesce(stale_since, %s) "
        "WHERE user_id = %s",
        (now, user_id),
    )
    conn.execute("UPDATE users SET topics_built_version = NULL WHERE id = %s", (user_id,))


def topics_of_items(conn: psycopg.Connection, user_id: UUID) -> dict[UUID, UUID]:
    """item id -> topic id for all the user's memberships. IDs only (R-21a)."""
    return dict(
        conn.execute(
            "SELECT content_item_id, topic_id FROM topic_memberships WHERE user_id = %s",
            (user_id,),
        ).fetchall()
    )


def mark_lost_members(
    conn: psycopg.Connection, user_id: UUID, topic_ids: Sequence[UUID], now: datetime
) -> None:
    """Topics that lost a member: stale, and unnamed until rebuilt (R-21a, R-21b)."""
    if not topic_ids:
        return
    conn.execute(
        "UPDATE topics SET is_stale = true, stale_since = coalesce(stale_since, %s), name = NULL "
        "WHERE user_id = %s AND id = ANY(%s)",
        (now, user_id, list(topic_ids)),
    )


def delete_all(conn: psycopg.Connection, user_id: UUID) -> None:
    """R-21c: nothing is left to group."""
    conn.execute("DELETE FROM topics WHERE user_id = %s", (user_id,))
    conn.execute("UPDATE users SET topics_built_version = NULL WHERE id = %s", (user_id,))


# --- Reading for the API (R-22, R-23) ---


@dataclass(frozen=True)
class TopicRow:
    id: UUID
    name: bytes | None
    item_count: int
    is_stale: bool
    updated_at: datetime
    has_summary: bool = False  # BAC-58 R-13


def list_topics(conn: psycopg.Connection, user_id: UUID) -> list[TopicRow]:
    """Topics with at least one member, largest first, then by ID (R-22)."""
    rows = conn.execute(
        "SELECT t.id, t.name, count(m.content_item_id), t.is_stale, t.updated_at, "
        "  EXISTS (SELECT 1 FROM summaries s WHERE s.user_id = t.user_id AND s.topic_id = t.id) "
        "FROM topics t JOIN topic_memberships m ON m.user_id = t.user_id AND m.topic_id = t.id "
        "WHERE t.user_id = %s GROUP BY t.id ORDER BY count(m.content_item_id) DESC, t.id",
        (user_id,),
    ).fetchall()
    return [
        TopicRow(r[0], None if r[1] is None else bytes(r[1]), r[2], r[3], r[4], r[5]) for r in rows
    ]


def topic_ids_for(
    conn: psycopg.Connection, user_id: UUID, item_ids: Sequence[UUID]
) -> Mapping[UUID, list[UUID]]:
    """`ContentItem.topicIds` for these items (R-23)."""
    found: dict[UUID, list[UUID]] = {}
    if not item_ids:
        return found
    for item_id, topic_id in conn.execute(
        "SELECT content_item_id, topic_id FROM topic_memberships "
        "WHERE user_id = %s AND content_item_id = ANY(%s) ORDER BY topic_id",
        (user_id, list(item_ids)),
    ).fetchall():
        found.setdefault(item_id, []).append(topic_id)
    return found
