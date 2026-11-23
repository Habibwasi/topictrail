"""Data derived from items: topics and summaries (BAC-43 R-10).

Deleting items calls `mark_stale` inside the delete transaction. Topics (BAC-57) and
summaries (BAC-58) don't exist yet, so for now it does nothing. When they are added:

- With item IDs: mark every topic that had one of these items as a member, and every
  summary that cited one as a source, `is_stale = true`, and queue their rebuild after the
  commit. Memberships and summary sources themselves go with the item (FK cascade, R-8).
- With `ALL`: delete the user's topics and summaries, since nothing is left to group.

It must not decrypt anything and must stay in the caller's transaction.
"""

from collections.abc import Sequence
from typing import Final, Literal
from uuid import UUID

import psycopg

ALL: Final = "ALL"


def mark_stale(
    conn: psycopg.Connection, user_id: UUID, item_ids: Sequence[UUID] | Literal["ALL"]
) -> None:
    del conn, user_id, item_ids  # Filled in by BAC-57 (topics) and BAC-58 (summaries).
