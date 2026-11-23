"""Queue items whose chunks are missing or out of date (BAC-45 R-9, Decision 3).

Catches jobs lost between a commit and the queue call, items stored before BAC-45, and
items embedded by an older model or chunker. Reads only IDs, across all users, so it is
internal only: the local runner calls it at start-up, and in production an internal endpoint
that BAC-54 wires to Cloud Scheduler.
"""

import logging
from uuid import UUID

import psycopg

from .embed_item import Connect
from .queue import JobQueue

log = logging.getLogger("topictrail.jobs")

LIMIT = 500  # proposed (R-9)


def find_items(
    conn: psycopg.Connection, model_version: str, limit: int = LIMIT
) -> list[tuple[UUID, UUID]]:
    """(user id, item id) of items without chunks of `model_version`, oldest first.

    Chunks are replaced as a whole, so an item has either all chunks current or none. Items
    the job marked as impossible with this version are left out, so they can't fill every
    batch and block newer items (PR #48 review).
    """
    return [
        (row[0], row[1])
        for row in conn.execute(
            "SELECT i.user_id, i.id FROM content_items i "
            "WHERE i.embedding_skipped_version IS DISTINCT FROM %s "
            "AND NOT EXISTS (SELECT 1 FROM content_chunks c "
            "  WHERE c.user_id = i.user_id AND c.content_item_id = i.id "
            "  AND c.embedding_model_version = %s) "
            "ORDER BY i.captured_at, i.id LIMIT %s",
            (model_version, model_version, limit),
        ).fetchall()
    ]


def run(connect: Connect, queue: JobQueue, model_version: str, limit: int = LIMIT) -> int:
    """Queue one job per stale item; returns how many were queued."""
    with connect() as conn:
        stale = find_items(conn, model_version, limit)
    queued = 0
    for user_id, item_id in stale:
        try:
            queue.enqueue_embed(user_id, item_id)
            queued += 1
        except Exception as exc:
            log.error("job=sweep outcome=enqueue_failed reason=%s", type(exc).__name__)
            break
    log.info("job=sweep outcome=done found=%d queued=%d", len(stale), queued)
    return queued
