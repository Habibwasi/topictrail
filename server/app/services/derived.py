"""Data derived from items: topics and summaries (BAC-43 R-10, BAC-57 R-21a to R-21c,
BAC-58 R-11).

Deleting items calls `topics_of_items` before the delete (the cascade removes the deleted
items' memberships) and `mark_stale` after it, both inside the delete transaction, which
holds the user's topic lock. The delete route queues the regroup after the commit.

- With item IDs: every topic that had one of these items as a member is set stale and loses
  its name, since the name may hold the deleted items' words (R-21b). Its summary is
  deleted, cited or not, since every member went into the prompt (BAC-17 R-14a), and a
  rebuild is wanted; the regroup queues it after it commits (BAC-58 R-11, Decision 2).
- With `ALL`: the user's topics are deleted, since nothing is left to group, and their
  summaries with them (cascade).

It must not decrypt anything and must stay in the caller's transaction.
"""

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from typing import Final, Literal
from uuid import UUID

import psycopg

from ..repo import summaries, topics

ALL: Final = "ALL"


def topics_of_items(conn: psycopg.Connection, user_id: UUID) -> dict[UUID, UUID]:
    """item id -> topic id of the user's memberships, read before the delete (R-21a)."""
    return topics.topics_of_items(conn, user_id)


def mark_stale(
    conn: psycopg.Connection,
    user_id: UUID,
    item_ids: Sequence[UUID] | Literal["ALL"],
    topic_of_item: Mapping[UUID, UUID] | None = None,
) -> None:
    if item_ids == ALL:
        topics.delete_all(conn, user_id)
        return
    found = topic_of_item or {}
    lost = sorted({found[i] for i in item_ids if i in found})
    topics.mark_lost_members(conn, user_id, lost, datetime.now(UTC))
    summaries.delete_for_topics(conn, user_id, lost)
