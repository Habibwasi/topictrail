"""Decrypt a stored item's fields (BAC-44 R-9, R-15).

One shared helper so the export and the browse endpoints (BAC-41) decrypt the same way:
each field is bound to `(user, content_items, row id, field)`, as `sync_service._store`
encrypted it. Raises `DecryptionError` if any field fails; callers log only the item ID.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

from ..crypto import UserCipher
from ..repo.items import ItemRow
from ..sync.urls import youtube_video_id

TABLE = "content_items"


@dataclass(frozen=True)
class PlainItem:
    id: UUID
    platform: str
    platform_item_id: str | None
    source_url: str
    title: str
    description: str | None
    content_type: str
    engagement_score: float
    captured_at: datetime
    last_captured_at: datetime
    topic_ids: tuple[UUID, ...] = ()  # BAC-57 R-23, R-24: IDs only, never decrypted


def open_item(cipher: UserCipher, row: ItemRow, topic_ids: Sequence[UUID] = ()) -> PlainItem:
    def field(value: bytes | None, name: str) -> str | None:
        return cipher.decrypt_str(value, table=TABLE, row_id=row.id, field=name)

    source_url: str = field(row.source_url, "source_url")  # type: ignore[assignment]
    return PlainItem(
        id=row.id,
        platform=row.platform,
        # Not stored: taken from the encrypted address, `null` for web pages (BAC-88 R-2).
        platform_item_id=youtube_video_id(source_url) if row.platform == "YOUTUBE" else None,
        source_url=source_url,
        title=field(row.title, "title"),  # type: ignore[arg-type]
        description=field(row.description, "description"),
        content_type=row.content_type,
        engagement_score=row.engagement_score,
        captured_at=row.captured_at,
        last_captured_at=row.last_captured_at,
        topic_ids=tuple(topic_ids),
    )
