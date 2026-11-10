"""`PrivacyService.updateSettings`, `SyncService.getSettings`/`saveConsent` and
`ConsentManager.revoke` (R-4 to R-10, R-21)."""

from uuid import UUID

import psycopg

from ..api.schemas import ConsentInput, UserSettingsUpdate
from ..problems import ApiError
from ..repo import consent, users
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
