"""`SyncService.uploadItems` (R-13 to R-22).

One transaction per upload. It first locks the user's settings row, so it sees one
`archiveGeneration` throughout and can't interleave with a revocation or deletion (R-21).
The result is returned only after the transaction has committed (R-20).
"""

from collections.abc import Callable
from dataclasses import dataclass
from uuid import UUID, uuid4

import psycopg

from ..api.schemas import UploadItem
from ..crypto import UserCipher
from ..problems import ApiError, validation_error
from ..repo import consent, items, users
from ..sync.checks import engagement_score, rejection_reason

TABLE = "content_items"


@dataclass(frozen=True)
class UploadResult:
    accepted_ids: list[UUID]
    rejected: list[tuple[UUID, str]]
    archive_generation: int
    new_item_ids: list[UUID]  # items this upload inserted; each needs an embed job (BAC-45 R-7)


def upload_items(
    conn: psycopg.Connection,
    user_id: UUID,
    upload: list[UploadItem],
    open_cipher: Callable[[], UserCipher],
) -> UploadResult:
    with conn.transaction():
        settings = users.lock_settings(conn, user_id)
        active = consent.active(conn, user_id)
        if active is None:
            raise ApiError(403, "CONSENT_REQUIRED", "Give consent before uploading")
        if settings.tracking_paused:
            raise ApiError(409, "TRACKING_PAUSED", "Tracking is paused")
        for index, item in enumerate(upload):
            if item.archive_generation > settings.archive_generation:
                raise validation_error(
                    ("body", "items", index, "archiveGeneration"),
                    "archiveGeneration is newer than the server's",
                )

        already = items.existing_receipts(conn, user_id, [i.client_item_id for i in upload])
        accepted: list[UUID] = []
        rejected: list[tuple[UUID, str]] = []
        new_ids: list[UUID] = []
        seen: set[UUID] = set()
        cipher: UserCipher | None = None

        for item in upload:
            client_id = item.client_item_id
            if client_id in seen:  # the same capture twice in one request: report it once
                continue
            seen.add(client_id)
            if client_id in already:  # R-14: a retry; nothing is changed
                accepted.append(client_id)
                continue
            reason = rejection_reason(
                item_generation=item.archive_generation,
                content_type=item.content_type,
                normalized_url=item.source_url,
                server_generation=settings.archive_generation,
                allowed_types=active.allowed_types,
                excluded_sites=settings.excluded_sites,
            )
            if reason is not None:
                rejected.append((client_id, reason))
                continue

            cipher = cipher or open_cipher()
            new_id = _store(conn, user_id, item, cipher)
            if new_id is not None:
                new_ids.append(new_id)
            accepted.append(client_id)
        generation = settings.archive_generation

    return UploadResult(accepted, rejected, generation, new_ids)


def _store(
    conn: psycopg.Connection, user_id: UUID, item: UploadItem, cipher: UserCipher
) -> UUID | None:
    """Store one capture. Returns the item's id if a new item was inserted, None on a merge."""
    url_hash = cipher.url_hash(item.source_url)
    score = engagement_score(item.content_type, ((e.metric, e.observed_value) for e in item.events))
    item_id = items.find_by_url_hash(conn, user_id, url_hash)
    if item_id is None:
        item_id = uuid4()

        def seal(value: str | None, field: str) -> bytes | None:
            return cipher.encrypt_str(value, table=TABLE, row_id=item_id, field=field)

        items.insert_item(
            conn,
            user_id,
            items.NewItem(
                id=item_id,
                client_item_id=item.client_item_id,
                platform=item.platform,
                platform_item_id=item.platform_item_id,
                url_hash=url_hash,
                source_url=seal(item.source_url, "source_url"),  # type: ignore[arg-type]
                title=seal(item.title, "title"),  # type: ignore[arg-type]
                description=seal(item.description, "description"),
                content_type=item.content_type,
                engagement_score=score,
                captured_at=item.captured_at,
            ),
        )
        inserted = True
    else:
        items.merge_capture(conn, user_id, item_id, score, item.captured_at)
        inserted = False
    items.insert_events(conn, user_id, item_id, (e.model_dump() for e in item.events))
    items.insert_receipt(conn, user_id, item.client_item_id, item_id)
    return item_id if inserted else None
