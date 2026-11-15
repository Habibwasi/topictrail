"""`PrivacyService.updateSettings`, `SyncService.getSettings`/`saveConsent` and
`ConsentManager.revoke` (BAC-33 R-4 to R-10, R-21), and `PrivacyService.deleteAccount`
(BAC-42)."""

import logging
from datetime import datetime
from uuid import UUID

import psycopg

from ..api.schemas import ConsentInput, UserSettingsUpdate
from ..crypto import KeyEncryptionKeys, UnknownKeyError, destroy_user_key
from ..firebase_accounts import FirebaseAccounts
from ..problems import ApiError
from ..repo import consent, deleted_identities, users
from ..repo.consent import ConsentRow
from ..repo.users import SettingsRow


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


log = logging.getLogger("topictrail.privacy")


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

    The row lock (`SKIP LOCKED`) is held throughout, so a retried request and reconcilers
    never work on the same account at once (R-8). False if there was nothing to do.
    Logs only step names and the user ID (R-15).
    """
    step = "claim"
    try:
        with conn.transaction():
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
            deleted_identities.insert(
                conn,
                deleted_identities.identity_hash(
                    pepper, marked.oauth_provider, marked.oauth_subject
                ),
            )
            users.delete_user(conn, marked.id)
    except Exception as exc:
        log.error(
            "account deletion step %s failed for user %s (%s)", step, user_id, type(exc).__name__
        )
        raise
    log.info("account deleted: user %s", user_id)
    return True
