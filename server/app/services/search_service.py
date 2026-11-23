"""`SearchService` from the class diagram: listing and reading items (BAC-41).

Keyword and semantic search (`q`) come later (BAC-55). Captured fields are decrypted here
with one `UserCipher` per request, opened only when there is a row to decrypt (R-11).
"""

import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import psycopg

from .. import browse_cursor
from ..crypto import DecryptionError, UserCipher
from ..problems import ApiError
from ..repo import items
from ..repo.items import ItemRow

log = logging.getLogger("topictrail.search")

TABLE = "content_items"
CipherFactory = Callable[[], UserCipher]


@dataclass(frozen=True)
class BrowsedItem:
    row: ItemRow
    source_url: str
    title: str
    description: str | None


def list_items(
    conn: psycopg.Connection,
    user_id: UUID,
    open_cipher: CipherFactory,
    *,
    cursor: str | None,
    start: datetime | None,
    end: datetime | None,
    content_type: str | None,
    limit: int,
) -> tuple[list[BrowsedItem], str | None]:
    """One page of the caller's items and the cursor of the next page (R-1 to R-6).

    One query, so the page comes from one snapshot. One extra row tells whether more follow.
    """
    after = browse_cursor.decode(cursor) if cursor is not None else None
    rows = items.list_page(
        conn,
        user_id,
        after=after,
        start=start,
        end=end,
        content_type=content_type,
        limit=limit + 1,
    )
    next_cursor = None
    if len(rows) > limit:
        rows = rows[:limit]
        next_cursor = browse_cursor.encode(rows[-1].captured_at, rows[-1].id)
    if not rows:
        return [], None
    cipher = open_cipher()
    return [_open(cipher, row, "searchItems") for row in rows], next_cursor


def get_item(
    conn: psycopg.Connection, user_id: UUID, item_id: UUID, open_cipher: CipherFactory
) -> BrowsedItem:
    """The caller's item with its description; `404` before any key is opened (R-9, R-10)."""
    row = items.find_one(conn, user_id, item_id)
    if row is None:
        raise ApiError(404, "NOT_FOUND")
    return _open(open_cipher(), row, "getItem")


def _open(cipher: UserCipher, row: ItemRow, operation: str) -> BrowsedItem:
    def plain(value: bytes | None, field: str) -> str | None:
        return cipher.decrypt_str(value, table=TABLE, row_id=row.id, field=field)

    try:
        return BrowsedItem(
            row,
            plain(row.source_url, "source_url"),  # type: ignore[arg-type]
            plain(row.title, "title"),  # type: ignore[arg-type]
            plain(row.description, "description"),
        )
    except DecryptionError:
        # Decision 4: fail loudly. The item ID is ours, not captured content (R-14).
        log.error("outcome=decrypt_failed operation=%s item=%s", operation, row.id)
        raise ApiError(500, "INTERNAL") from None
