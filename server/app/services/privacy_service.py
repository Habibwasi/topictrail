"""`PrivacyService.updateSettings`, `SyncService.getSettings`/`saveConsent`,
`ConsentManager.revoke` (BAC-33 R-4 to R-10, R-21), `PrivacyService.deleteItems`
(BAC-43), `PrivacyService.deleteAccount` (BAC-42) and `PrivacyService.exportData` (BAC-44)."""

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import psycopg

from ..api import export_json
from ..api.schemas import ConsentInput, DeleteItemsRequest, UserSettingsUpdate
from ..crypto import (
    DecryptionError,
    KeyDestroyedError,
    KeyEncryptionKeys,
    UnknownKeyError,
    UserCipher,
    destroy_user_key,
)
from ..firebase_accounts import FirebaseAccounts
from ..problems import ApiError
from ..repo import consent, deleted_identities, items, topics, users
from ..repo.consent import ConsentRow
from ..repo.items import EventRow
from ..repo.users import SettingsRow
from . import derived, summary_service
from .item_crypto import PlainItem, open_item
from .topic_service import TopicView, open_topics

log = logging.getLogger("topictrail.privacy")


def get_settings(conn: psycopg.Connection, user_id: UUID) -> SettingsRow:
    return users.get_settings(conn, user_id)


def update_settings(
    conn: psycopg.Connection, user_id: UUID, update: UserSettingsUpdate
) -> SettingsRow:
    changes = {name: getattr(update, name) for name in update.model_fields_set}
    with conn.transaction():
        users.lock_settings(conn, user_id)
        if changes.get("tracking_paused") is False and consent.active(conn, user_id) is None:
            # Decision 4: the settings must never claim tracking is on without consent.
            raise ApiError(403, "CONSENT_REQUIRED", "Give consent before turning tracking on")
        settings = users.update_settings(conn, user_id, changes)
    return settings


def get_consent(conn: psycopg.Connection, user_id: UUID) -> ConsentRow | None:
    return consent.active(conn, user_id)


def save_consent(conn: psycopg.Connection, user_id: UUID, given: ConsentInput) -> ConsentRow:
    """New active record; the previous one is revoked in the same transaction (R-9).

    Neither pause nor generation changes: a narrower consent is enforced at upload time.
    """
    with conn.transaction():
        users.lock_settings(conn, user_id)
        consent.revoke_active(conn, user_id)
        record = consent.insert(conn, user_id, given.consent_version, list(given.allowed_types))
    return record


def revoke_consent(conn: psycopg.Connection, user_id: UUID) -> SettingsRow:
    """`ConsentManager.revoke()` (R-10): revoke, pause, raise `archiveGeneration`."""
    with conn.transaction():
        users.lock_settings(conn, user_id)
        consent.revoke_active(conn, user_id)
        settings = users.pause_and_raise_generation(conn, user_id)
    return settings


@dataclass(frozen=True)
class DeleteResult:
    deleted_count: int
    archive_generation: int


def delete_items(
    conn: psycopg.Connection, user_id: UUID, request: DeleteItemsRequest
) -> DeleteResult:
    """`PrivacyService.deleteItems(userId, ids, dateRange or all)` (BAC-43 R-3 to R-5, R-9).

    Raises `archiveGeneration` once, even when nothing matched. Never opens the user's key.
    """
    if request.ids is not None:
        ids = request.ids
        return _delete(conn, user_id, lambda: items.delete_by_ids(conn, user_id, ids))
    if request.all is not None:
        return _delete(conn, user_id, lambda: items.delete_all(conn, user_id), everything=True)
    start, end = request.from_, request.to
    return _delete(conn, user_id, lambda: items.delete_by_range(conn, user_id, start, end))


def delete_item(conn: psycopg.Connection, user_id: UUID, item_id: UUID) -> DeleteResult:
    """`DELETE /v1/items/{itemId}` (R-6): `404` if it isn't the caller's item.

    Decision 2: a `404` leaves `archiveGeneration` alone (the transaction rolls back).
    """

    def delete_one() -> list[UUID]:
        deleted = items.delete_by_ids(conn, user_id, [item_id])
        if not deleted:
            raise ApiError(404, "NOT_FOUND", "No such item")
        return deleted

    return _delete(conn, user_id, delete_one)


def _delete(
    conn: psycopg.Connection,
    user_id: UUID,
    run: Callable[[], list[UUID]],
    everything: bool = False,
) -> DeleteResult:
    # The settings lock comes first, as for uploads (BAC-33 R-21), so an upload either
    # commits before the delete or sees the raised generation (R-13).
    with conn.transaction():
        users.lock_settings(conn, user_id)
        # BAC-57 R-21a: the topic lock before any row, so a regroup can't add a membership
        # between the lookup and the delete; the lookup before `run()`, whose cascade
        # removes the deleted items' memberships.
        topics.lock_user(conn, user_id)
        topic_of_item = None if everything else derived.topics_of_items(conn, user_id)
        deleted = run()
        derived.mark_stale(conn, user_id, derived.ALL if everything else deleted, topic_of_item)
        settings = users.raise_generation(conn, user_id)
    return DeleteResult(len(deleted), settings.archive_generation)


@dataclass(frozen=True)
class ExportResult:
    body: bytes
    filename: str
    item_count: int
    event_count: int


def export_data(
    conn: psycopg.Connection, user_id: UUID, open_cipher: Callable[[], UserCipher]
) -> ExportResult:
    """`PrivacyService.exportData(userId)` (BAC-44 R-2, R-8, R-9, R-14).

    Reads everything in one read-only snapshot without the settings lock, so it writes
    nothing and never blocks an upload or delete (Decision 4). The whole document is built
    before anything is sent: a row that fails to decrypt is a clean `500` (R-11).

    The key is opened inside the snapshot, right after the reads, so a deletion that starts
    while the file is built can't destroy it before it is unwrapped, and the export finishes
    (requirement.md, open question 1). A deletion that destroys it before then (during the
    reads, or before the snapshot) gets the same `401` as any request on a deleted account.
    """
    started = time.perf_counter()
    cipher: UserCipher | None = None
    with conn.transaction():
        # Must be the transaction's first statement; applies to this transaction only.
        conn.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        exported_at = conn.execute("SELECT now()").fetchone()[0]  # type: ignore[index]
        profile = users.get_profile(conn, user_id)
        settings = users.get_settings(conn, user_id)
        consents = consent.all_records(conn, user_id)
        rows = items.all_items(conn, user_id)
        events = items.all_events(conn, user_id)
        topic_rows = topics.list_topics(conn, user_id)  # BAC-57 R-24
        topic_of_item = topics.topics_of_items(conn, user_id)
        summary_rows = summary_service.read_for_export(conn, user_id)  # BAC-58 R-15
        if rows:  # no items, no key opened (R-9); topics exist only with items
            try:
                cipher = open_cipher()
            except KeyDestroyedError:
                raise users.account_gone() from None

    events_by_item: dict[UUID, list[EventRow]] = {}
    for event in events:
        events_by_item.setdefault(event.content_item_id, []).append(event)

    plain: list[PlainItem] = []
    topic_views: list[TopicView] = []
    summary_docs: list[dict] = []
    if cipher is not None:
        for row in rows:
            in_topic = [topic_of_item[row.id]] if row.id in topic_of_item else []
            try:
                plain.append(open_item(cipher, row, in_topic))
            except DecryptionError:
                # Only the item ID: never a URL, title or description (R-14).
                log.error("outcome=decrypt_failed operation=exportData item=%s", row.id)
                raise ApiError(500, "INTERNAL") from None
        topic_views = open_topics(cipher, topic_rows, "exportData")
        summary_docs = [
            summary_service.summary_json(cipher, row, links, with_detail=True)
            for row, links in summary_rows
        ]
        del cipher

    event_count = sum(len(events_by_item.get(item.id, [])) for item in plain)
    body = export_json.encode(
        export_json.export_document(
            exported_at,
            profile,
            settings,
            consents,
            plain,
            events_by_item,
            topic_views,
            summary_docs,
        )
    )
    log.info(
        "outcome=exported items=%d events=%d bytes=%d ms=%d",
        len(plain),
        event_count,
        len(body),
        round((time.perf_counter() - started) * 1000),
    )
    return ExportResult(body, export_json.filename(exported_at), len(plain), event_count)


def delete_account(
    conn: psycopg.Connection,
    kek: KeyEncryptionKeys,
    firebase: FirebaseAccounts,
    pepper: bytes,
    user_id: UUID,
) -> datetime:
    """`PrivacyService.deleteAccount()` (BAC-42 R-2 to R-7). Returns `deletionRequestedAt`.

    The mark commits first and makes the account unusable. The other steps are tried at once;
    if one fails, the marked row stays and the reconciler finishes the deletion (R-6, R-8).
    """
    with conn.transaction():
        requested_at = users.mark_for_deletion(conn, user_id)
    try:
        finish_deletion(conn, kek, firebase, pepper, user_id)
    except Exception:
        pass  # already logged by step name; the mark is durable (R-6)
    return requested_at


def finish_deletion(
    conn: psycopg.Connection,
    kek: KeyEncryptionKeys,
    firebase: FirebaseAccounts,
    pepper: bytes,
    user_id: UUID,
) -> bool:
    """Steps (a) to (c) of R-5 for one marked account. Safe to run again after any failure.

    The per-user topic lock (BAC-57 R-21d), then the row lock, are held throughout, so a
    retried request and reconcilers work on one account one after the other, never at once
    (R-8). False if there was nothing to do.
    Logs only step names and the user ID (R-15).
    """
    step = "claim"
    try:
        with conn.transaction():
            # BAC-57 R-21d: the topic lock before the users row. The embed job takes it
            # before its item and topic rows and then updates the users row; taking the
            # row first here would deadlock with it on the cascade below.
            topics.lock_user(conn, user_id)
            marked = users.claim_marked(conn, user_id)
            if marked is None:
                return False
            step = "firebase"  # (a): every token stops working (R-13)
            firebase.delete_user(marked.oauth_subject)
            step = "key"  # (b): crypto-shredding, backups included (R-12)
            try:
                destroy_user_key(kek, marked.kms_key_name)
            except UnknownKeyError:
                log.warning("account deletion: no key to destroy for user %s", user_id)
            step = "rows"  # (c): tombstone and cascade in one transaction (R-9)
            digest = deleted_identities.identity_hash(
                pepper, marked.oauth_provider, marked.oauth_subject
            )
            # The same lock account creation takes, so a first request for this identity
            # can't insert a new account after the row is gone without seeing the tombstone.
            deleted_identities.lock(conn, digest)
            deleted_identities.insert(conn, digest)
            users.delete_user(conn, marked.id)
    except Exception as exc:
        log.error(
            "account deletion step %s failed for user %s (%s)", step, user_id, type(exc).__name__
        )
        raise
    log.info("account deleted: user %s", user_id)
    return True
