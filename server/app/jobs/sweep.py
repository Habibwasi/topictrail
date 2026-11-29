"""Queue items whose chunks are missing or out of date (BAC-45 R-9, Decision 3).

Catches jobs lost between a commit and the queue call, items stored before BAC-45, and
items embedded by an older model or chunker. Reads only IDs, across all users, so it is
internal only: the local runner calls it at start-up, and in production an internal endpoint
that BAC-54 wires to Cloud Scheduler.

It also queues a regroup for users whose topics were never built or stayed stale for more
than 10 minutes, which catches a lost regroup task (BAC-57 R-19).
"""

import logging
from uuid import UUID

import psycopg

from ..topics.version import MIN_ITEMS, TOPICS_VERSION
from .embed_item import Connect
from .queue import JobQueue

log = logging.getLogger("topictrail.jobs")

LIMIT = 500  # proposed (R-9)
STALE_FOR = "10 minutes"  # BAC-57 R-19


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


def find_regroup_users(
    conn: psycopg.Connection,
    model_version: str,
    topics_version: str,
    min_items: int,
    limit: int = LIMIT,
) -> list[UUID]:
    """Users who need a regroup (BAC-57 R-19): not given up on for `topics_version`, and
    either (a) never built with at least `min_items` current items, or (b) holding a topic
    stale for longer than `STALE_FOR` (no item minimum: the regroup deletes such topics)."""
    return [
        row[0]
        for row in conn.execute(
            "SELECT u.id FROM users u "
            "WHERE u.deletion_requested_at IS NULL "
            "AND u.topics_skipped_version IS DISTINCT FROM %(topics)s AND ("
            "  (u.topics_built_version IS NULL AND ("
            "    SELECT count(*) FROM content_items i WHERE i.user_id = u.id AND EXISTS ("
            "      SELECT 1 FROM content_chunks c WHERE c.user_id = i.user_id "
            "      AND c.content_item_id = i.id AND c.embedding_model_version = %(model)s)"
            "  ) >= %(min)s) "
            "  OR EXISTS (SELECT 1 FROM topics t WHERE t.user_id = u.id AND t.is_stale "
            f"    AND t.stale_since < now() - interval '{STALE_FOR}')"
            ") ORDER BY u.id LIMIT %(limit)s",
            {"topics": topics_version, "model": model_version, "min": min_items, "limit": limit},
        ).fetchall()
    ]


def run(connect: Connect, queue: JobQueue, model_version: str, limit: int = LIMIT) -> int:
    """Queue one job per stale item and one regroup per user that needs it; returns how many
    jobs were queued."""

    with connect() as conn:
        stale = find_items(conn, model_version, limit)
        regroup = find_regroup_users(conn, model_version, TOPICS_VERSION, MIN_ITEMS, limit)
    queued = _queue_embeds(queue, stale)
    regrouped = 0
    for user_id in regroup:
        try:
            queue.enqueue_regroup(user_id)
            regrouped += 1
        except Exception as exc:
            log.error("job=sweep outcome=enqueue_failed reason=%s", type(exc).__name__)
            break
    log.info("job=sweep outcome=done regroup_found=%d regroup_queued=%d", len(regroup), regrouped)
    return queued + regrouped


def _queue_embeds(queue: JobQueue, stale: list[tuple[UUID, UUID]]) -> int:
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
