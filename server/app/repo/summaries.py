"""SQL for summaries, their sources and the request marker (BAC-58 R-1 to R-3, R-5, R-7,
R-10 to R-13, R-15).

Every statement filters on the caller's `user_id`, and items are reached only through the
topic's memberships, so a summary can only be built from, and cite, the owner's items
(BAC-17 R-16). Text stays encrypted here; the job and the service decrypt it.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import psycopg

# --- The request marker (R-3, R-7, R-11, R-12) ---


def request(conn: psycopg.Connection, user_id: UUID, topic_id: UUID, timeout: str) -> bool | None:
    """Set the marker unless a request is already pending (R-7). Returns True if this call set
    it (queue a job), False if one was pending, None if the user has no such topic."""
    row = conn.execute(
        "UPDATE topics SET summary_requested_at = now() "
        "WHERE user_id = %s AND id = %s "
        "AND (summary_requested_at IS NULL OR summary_requested_at < now() - %s::interval) "
        "RETURNING id",
        (user_id, topic_id, timeout),
    ).fetchone()
    if row is not None:
        return True
    exists = conn.execute(
        "SELECT 1 FROM topics WHERE user_id = %s AND id = %s", (user_id, topic_id)
    ).fetchone()
    return False if exists else None


def clear_request(
    conn: psycopg.Connection, user_id: UUID, topic_id: UUID, expected: datetime | None = None
) -> None:
    """Clear the marker. With `expected`, only if it still holds that value, so a request made
    while the job ran (a delete or regroup, R-11) keeps its rebuild (R-5.8)."""
    if expected is None:
        conn.execute(
            "UPDATE topics SET summary_requested_at = NULL WHERE user_id = %s AND id = %s",
            (user_id, topic_id),
        )
        return
    conn.execute(
        "UPDATE topics SET summary_requested_at = NULL "
        "WHERE user_id = %s AND id = %s AND summary_requested_at = %s",
        (user_id, topic_id, expected),
    )


def requested_topics(conn: psycopg.Connection, user_id: UUID) -> list[UUID]:
    """The user's fresh topics waiting for a summary: queued after a regroup (R-11)."""
    return [
        r[0]
        for r in conn.execute(
            "SELECT id FROM topics WHERE user_id = %s AND summary_requested_at IS NOT NULL "
            "AND NOT is_stale ORDER BY id",
            (user_id,),
        ).fetchall()
    ]


def lost_requests(
    conn: psycopg.Connection, timeout: str, limit: int
) -> list[tuple[UUID, UUID, str]]:
    """(user, topic, Firebase UID) of fresh topics whose marker is older than `timeout`, oldest
    first; the marker is reset so the next sweep doesn't queue them again at once (R-12)."""
    return [
        (r[0], r[1], r[2])
        for r in conn.execute(
            "UPDATE topics t SET summary_requested_at = now() FROM ("
            "  SELECT tp.user_id, tp.id, u.oauth_subject FROM topics tp "
            "  JOIN users u ON u.id = tp.user_id WHERE tp.summary_requested_at IS NOT NULL "
            "  AND tp.summary_requested_at < now() - %s::interval AND NOT tp.is_stale "
            "  AND u.deletion_requested_at IS NULL "
            "  ORDER BY tp.summary_requested_at, tp.id LIMIT %s FOR UPDATE OF tp SKIP LOCKED) old "
            "WHERE t.user_id = old.user_id AND t.id = old.id "
            "RETURNING t.user_id, t.id, old.oauth_subject",
            (timeout, limit),
        ).fetchall()
    ]


# --- Input of the job (R-5; BAC-17 R-1) ---


@dataclass(frozen=True)
class TopicInput:
    name: bytes | None
    is_stale: bool
    requested_at: datetime | None  # the marker, compared again when the job clears it (R-5.8)

    @property
    def requested(self) -> bool:
        return self.requested_at is not None


@dataclass(frozen=True)
class MemberInput:
    item_id: UUID
    score: float
    content_type: str
    title: bytes
    description: bytes | None


def topic(conn: psycopg.Connection, user_id: UUID, topic_id: UUID) -> TopicInput | None:
    row = conn.execute(
        "SELECT name, is_stale, summary_requested_at FROM topics WHERE user_id = %s AND id = %s",
        (user_id, topic_id),
    ).fetchone()
    if row is None:
        return None
    return TopicInput(None if row[0] is None else bytes(row[0]), row[1], row[2])


def members(conn: psycopg.Connection, user_id: UUID, topic_id: UUID) -> list[MemberInput]:
    """Title, description and content type of the topic's members, nothing else (BAC-17 R-1)."""
    rows = conn.execute(
        "SELECT i.id, m.score, i.content_type::text, i.title, i.description "
        "FROM topic_memberships m JOIN content_items i "
        "  ON i.user_id = m.user_id AND i.id = m.content_item_id "
        "WHERE m.user_id = %s AND m.topic_id = %s ORDER BY i.id",
        (user_id, topic_id),
    ).fetchall()
    return [
        MemberInput(r[0], float(r[1]), r[2], bytes(r[3]), None if r[4] is None else bytes(r[4]))
        for r in rows
    ]


def member_ids(conn: psycopg.Connection, user_id: UUID, topic_id: UUID) -> frozenset[UUID]:
    return frozenset(
        r[0]
        for r in conn.execute(
            "SELECT content_item_id FROM topic_memberships WHERE user_id = %s AND topic_id = %s",
            (user_id, topic_id),
        ).fetchall()
    )


def member_chunks(
    conn: psycopg.Connection, user_id: UUID, topic_id: UUID, model_version: str
) -> list[tuple[UUID, UUID, bytes]]:
    """(item, chunk, encrypted embedding) of the members' current chunks (BAC-17 R-3)."""
    return [
        (r[0], r[1], bytes(r[2]))
        for r in conn.execute(
            "SELECT c.content_item_id, c.id, c.embedding FROM content_chunks c "
            "JOIN topic_memberships m ON m.user_id = c.user_id "
            "  AND m.content_item_id = c.content_item_id "
            "WHERE c.user_id = %s AND m.topic_id = %s AND c.embedding_model_version = %s "
            "ORDER BY c.content_item_id, c.position",
            (user_id, topic_id, model_version),
        ).fetchall()
    ]


# --- Writing (R-5.5) ---


@dataclass(frozen=True)
class SourceRow:
    item_id: UUID
    position: int
    timestamp_sec: float | None


def store(
    conn: psycopg.Connection,
    user_id: UUID,
    topic_id: UUID,
    summary_id: UUID,
    *,
    overview: bytes,
    sections: bytes,
    model_version: str,
    generated_at: datetime,
    sources: Sequence[SourceRow],
) -> None:
    """Replace the topic's summary and clear the marker, in the caller's transaction (which
    holds the topic lock and has checked the topic and its members)."""
    conn.execute("DELETE FROM summaries WHERE user_id = %s AND topic_id = %s", (user_id, topic_id))
    conn.execute(
        "INSERT INTO summaries (id, user_id, topic_id, overview, sections, model_version, "
        "is_stale, generated_at) VALUES (%s, %s, %s, %s, %s, %s, false, %s)",
        (summary_id, user_id, topic_id, overview, sections, model_version, generated_at),
    )
    with conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO summary_sources (user_id, summary_id, content_item_id, position, "
            "source_timestamp_sec) VALUES (%s, %s, %s, %s, %s)",
            [(user_id, summary_id, s.item_id, s.position, s.timestamp_sec) for s in sources],
        )
    clear_request(conn, user_id, topic_id)


# --- Deletion and regrouping (R-11) ---


def delete_for_topics(conn: psycopg.Connection, user_id: UUID, topic_ids: Sequence[UUID]) -> None:
    """The topics lost a member: their summaries go, and a rebuild is wanted only where a
    summary existed (R-11). The marker gets a new value even if one was set, so a job that is
    running sees the change when it clears its own request (R-5.8)."""
    if not topic_ids:
        return
    rows = conn.execute(
        "DELETE FROM summaries WHERE user_id = %s AND topic_id = ANY(%s) RETURNING topic_id",
        (user_id, list(topic_ids)),
    ).fetchall()
    if not rows:
        return
    conn.execute(
        "UPDATE topics SET summary_requested_at = clock_timestamp() "
        "WHERE user_id = %s AND id = ANY(%s)",
        (user_id, [r[0] for r in rows]),
    )


def mark_stale(conn: psycopg.Connection, user_id: UUID, topic_ids: Sequence[UUID]) -> None:
    """The topics only gained members: keep the summary, marked stale (Decision 3)."""
    if not topic_ids:
        return
    conn.execute(
        "UPDATE summaries SET is_stale = true WHERE user_id = %s AND topic_id = ANY(%s)",
        (user_id, list(topic_ids)),
    )


# --- Reading (R-10, R-13, R-15) ---


@dataclass(frozen=True)
class SummaryRow:
    id: UUID
    topic_id: UUID
    overview: bytes
    sections: bytes
    model_version: str
    is_stale: bool
    generated_at: datetime


@dataclass(frozen=True)
class SourceLinkRow:
    item_id: UUID
    timestamp_sec: float | None
    title: bytes
    source_url: bytes


_SUMMARY = (
    "SELECT id, topic_id, overview, sections, model_version, is_stale, generated_at "
    "FROM summaries WHERE user_id = %s"
)


def _summary(r) -> SummaryRow:
    return SummaryRow(r[0], r[1], bytes(r[2]), bytes(r[3]), r[4], r[5], r[6])


def read(conn: psycopg.Connection, user_id: UUID, topic_id: UUID) -> SummaryRow | None:
    row = conn.execute(_SUMMARY + " AND topic_id = %s", (user_id, topic_id)).fetchone()
    return None if row is None else _summary(row)


def read_all(conn: psycopg.Connection, user_id: UUID) -> list[SummaryRow]:
    """For the export, ordered by topic (R-15)."""
    return [_summary(r) for r in conn.execute(_SUMMARY + " ORDER BY topic_id", (user_id,))]


def source_links(conn: psycopg.Connection, user_id: UUID, summary_id: UUID) -> list[SourceLinkRow]:
    """The cited items in stored order, with their current encrypted title and URL."""
    return [
        SourceLinkRow(r[0], r[1], bytes(r[2]), bytes(r[3]))
        for r in conn.execute(
            "SELECT s.content_item_id, s.source_timestamp_sec, i.title, i.source_url "
            "FROM summary_sources s JOIN content_items i "
            "  ON i.user_id = s.user_id AND i.id = s.content_item_id "
            "WHERE s.user_id = %s AND s.summary_id = %s ORDER BY s.position",
            (user_id, summary_id),
        ).fetchall()
    ]
