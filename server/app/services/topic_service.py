"""`SearchService.groupByTopic(userId)` from the class diagram: the caller's topics
(BAC-57 R-22).

Names are decrypted with one `UserCipher` per request, opened only when there is a name to
decrypt. A name that fails to decrypt fails the request, as items do (BAC-41 Decision 4).
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import psycopg

from ..crypto import DecryptionError, UserCipher
from ..problems import ApiError
from ..repo import topics

log = logging.getLogger("topictrail.topics")

TABLE = "topics"


@dataclass(frozen=True)
class TopicView:
    id: UUID
    name: str | None  # None while a topic that lost a member is rebuilt (R-21b)
    item_count: int
    is_stale: bool
    updated_at: datetime
    has_summary: bool = False  # BAC-58 R-13


def list_topics(
    conn: psycopg.Connection, user_id: UUID, open_cipher: Callable[[], UserCipher]
) -> list[TopicView]:
    rows = topics.list_topics(conn, user_id)
    cipher = open_cipher() if any(row.name is not None for row in rows) else None
    return open_topics(cipher, rows, "listTopics")


def open_topics(
    cipher: UserCipher | None, rows: list[topics.TopicRow], operation: str
) -> list[TopicView]:
    """Decrypt the names; also used by the export (R-24). Logs only the topic ID on failure."""
    found = []
    for row in rows:
        name = None
        if row.name is not None and cipher is not None:
            try:
                name = cipher.decrypt_str(row.name, table=TABLE, row_id=row.id, field="name")
            except DecryptionError:
                log.error("outcome=decrypt_failed operation=%s topic=%s", operation, row.id)
                raise ApiError(500, "INTERNAL") from None
        found.append(
            TopicView(row.id, name, row.item_count, row.is_stale, row.updated_at, row.has_summary)
        )
    return found
