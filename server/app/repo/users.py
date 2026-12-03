"""`users` and `user_settings`."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import psycopg

from ..problems import ApiError
from ..sync import defaults


@dataclass(frozen=True)
class UserRow:
    id: UUID
    kms_key_name: str
    wrapped_data_key: bytes
    email: str = ""
    created_at: datetime | None = None
    # Set by `DELETE /v1/account` (BAC-42 R-3); the account is unusable from then on.
    deletion_requested_at: datetime | None = None


@dataclass(frozen=True)
class MarkedUser:
    """An account whose deletion has been requested but not finished (BAC-42 R-5, R-8)."""

    id: UUID
    oauth_provider: str
    oauth_subject: str
    kms_key_name: str
    deletion_requested_at: datetime


def account_gone() -> ApiError:
    """The account was deleted or is being deleted (BAC-42 R-4, R-7, R-10, R-17)."""
    return ApiError(401, "ACCOUNT_DELETED")


@dataclass(frozen=True)
class SettingsRow:
    engagement_threshold: float
    continuation_time_sec: int
    excluded_sites: list[str]
    tracking_paused: bool
    archive_generation: int
    updated_at: datetime


_SETTINGS_COLUMNS = (
    "engagement_threshold, continuation_time_sec, excluded_sites, tracking_paused, "
    "archive_generation, updated_at"
)


def _settings(row: tuple | None) -> SettingsRow:
    if row is None:
        # The settings row goes with the `users` row, so the account was deleted after this
        # request loaded it (BAC-42 R-10).
        raise account_gone()
    return SettingsRow(float(row[0]), row[1], list(row[2]), row[3], row[4], row[5])


def find_by_identity(conn: psycopg.Connection, issuer: str, subject: str) -> UserRow | None:
    row = conn.execute(
        "SELECT id, kms_key_name, wrapped_data_key, email, created_at, deletion_requested_at "
        "FROM users WHERE oauth_provider = %s AND oauth_subject = %s",
        (issuer, subject),
    ).fetchone()
    return UserRow(row[0], row[1], bytes(row[2]), row[3], row[4], row[5]) if row else None


def find_by_id(conn: psycopg.Connection, user_id: UUID) -> UserRow | None:
    row = conn.execute(
        "SELECT id, kms_key_name, wrapped_data_key FROM users WHERE id = %s", (user_id,)
    ).fetchone()
    return UserRow(row[0], row[1], bytes(row[2])) if row else None


def firebase_uid(conn: psycopg.Connection, user_id: UUID) -> str | None:
    """The Firebase UID (`oauth_subject`) of a user, for the summary allow-list (BAC-58 R-8).
    None for an account marked for deletion, so it is never allowed (BAC-58 R-5.1, BAC-42 R-4)."""
    row = conn.execute(
        "SELECT oauth_subject FROM users WHERE id = %s AND deletion_requested_at IS NULL",
        (user_id,),
    ).fetchone()
    return None if row is None else row[0]


def insert_user(
    conn: psycopg.Connection,
    user_id: UUID,
    email: str,
    issuer: str,
    subject: str,
    wrapped_data_key: bytes,
    kms_key_name: str,
) -> datetime | None:
    """Insert the user unless the identity exists already. Returns `created_at`, or None if
    another request won."""
    row = conn.execute(
        "INSERT INTO users (id, email, oauth_provider, oauth_subject, wrapped_data_key, "
        "kms_key_name) VALUES (%s, %s, %s, %s, %s, %s) "
        "ON CONFLICT (oauth_provider, oauth_subject) DO NOTHING RETURNING created_at",
        (user_id, email, issuer, subject, wrapped_data_key, kms_key_name),
    ).fetchone()
    return row[0] if row else None


def insert_default_settings(conn: psycopg.Connection, user_id: UUID) -> None:
    """The API defaults for a new user (R-3): paused, generation 0, the default sites."""
    conn.execute(
        "INSERT INTO user_settings (user_id, engagement_threshold, continuation_time_sec, "
        "excluded_sites, tracking_paused, archive_generation) "
        "VALUES (%s, %s, %s, %s, true, 0)",
        (
            user_id,
            defaults.DEFAULT_ENGAGEMENT_THRESHOLD,
            defaults.DEFAULT_CONTINUATION_TIME_SEC,
            list(defaults.DEFAULT_EXCLUDED_SITES),
        ),
    )


def get_settings(conn: psycopg.Connection, user_id: UUID) -> SettingsRow:
    return _settings(
        conn.execute(
            f"SELECT {_SETTINGS_COLUMNS} FROM user_settings WHERE user_id = %s", (user_id,)
        ).fetchone()
    )


def lock_settings(conn: psycopg.Connection, user_id: UUID) -> SettingsRow:
    """Lock the settings row until the transaction ends (R-21).

    Every upload and every write to settings, consent or `archiveGeneration` takes this lock
    first, so one user's uploads and generation changes never interleave.

    Refuses an account marked for deletion (BAC-42 R-4). The mark is written while holding
    this lock, so the separate statement below, which runs after the lock is granted, always
    sees a mark that was committed before it.
    """
    settings = _settings(
        conn.execute(
            f"SELECT {_SETTINGS_COLUMNS} FROM user_settings WHERE user_id = %s FOR UPDATE",
            (user_id,),
        ).fetchone()
    )
    marked = conn.execute(
        "SELECT deletion_requested_at IS NOT NULL FROM users WHERE id = %s", (user_id,)
    ).fetchone()
    if marked is None or marked[0]:
        raise account_gone()
    return settings


_UPDATABLE = {
    "engagement_threshold",
    "continuation_time_sec",
    "excluded_sites",
    "tracking_paused",
}


def update_settings(conn: psycopg.Connection, user_id: UUID, changes: dict) -> SettingsRow:
    """Change only the given columns (names checked against a fixed list) and `updated_at`."""
    if not changes or not set(changes) <= _UPDATABLE:
        raise ValueError("unknown settings column")
    columns = sorted(changes)
    assignments = ", ".join(f"{name} = %s" for name in columns)
    return _settings(
        conn.execute(
            f"UPDATE user_settings SET {assignments}, updated_at = now() "
            f"WHERE user_id = %s RETURNING {_SETTINGS_COLUMNS}",
            (*[changes[name] for name in columns], user_id),
        ).fetchone()
    )


def pause_and_raise_generation(conn: psycopg.Connection, user_id: UUID) -> SettingsRow:
    """Consent revocation (R-10). Deletions use `raise_generation`, which keeps the pause."""
    return _settings(
        conn.execute(
            "UPDATE user_settings SET tracking_paused = true, "
            "archive_generation = archive_generation + 1, updated_at = now() "
            f"WHERE user_id = %s RETURNING {_SETTINGS_COLUMNS}",
            (user_id,),
        ).fetchone()
    )


def raise_generation(conn: psycopg.Connection, user_id: UUID) -> SettingsRow:
    """Deletions (BAC-43 R-9, R-11): raise `archiveGeneration`, leave pause and consent alone."""
    return _settings(
        conn.execute(
            "UPDATE user_settings SET archive_generation = archive_generation + 1, "
            f"updated_at = now() WHERE user_id = %s RETURNING {_SETTINGS_COLUMNS}",
            (user_id,),
        ).fetchone()
    )


@dataclass(frozen=True)
class ProfileRow:
    """What the export shows about the account (BAC-44 R-2). No sign-in identity or keys."""

    id: UUID
    email: str
    created_at: datetime


def get_profile(conn: psycopg.Connection, user_id: UUID) -> ProfileRow:
    row = conn.execute(
        "SELECT id, email::text, created_at FROM users WHERE id = %s", (user_id,)
    ).fetchone()
    if row is None:
        raise account_gone()  # deleted after the token was checked (BAC-42 R-10)
    return ProfileRow(*row)


def mark_for_deletion(conn: psycopg.Connection, user_id: UUID) -> datetime:
    """Step 1 of `deleteAccount` (BAC-42 R-3). Call inside a transaction.

    Waits for the settings lock, so uploads and settings writes in progress commit first, then
    sets `deletion_requested_at` unless it is set already. Returns the (first) mark time.
    """
    conn.execute("SELECT 1 FROM user_settings WHERE user_id = %s FOR UPDATE", (user_id,))
    row = conn.execute(
        "UPDATE users SET deletion_requested_at = coalesce(deletion_requested_at, now()) "
        "WHERE id = %s RETURNING deletion_requested_at",
        (user_id,),
    ).fetchone()
    if row is None:
        raise account_gone()
    return row[0]


def claim_marked(conn: psycopg.Connection, user_id: UUID) -> MarkedUser | None:
    """Lock a marked account for finishing its deletion (BAC-42 R-8). Call inside a
    transaction. None if it is not marked, already deleted, or another worker holds it."""
    row = conn.execute(
        "SELECT id, oauth_provider, oauth_subject, kms_key_name, deletion_requested_at "
        "FROM users WHERE id = %s AND deletion_requested_at IS NOT NULL "
        "FOR UPDATE SKIP LOCKED",
        (user_id,),
    ).fetchone()
    return MarkedUser(*row) if row else None


def count_marked(conn: psycopg.Connection) -> int:
    """Accounts still waiting for their deletion to finish (BAC-80 R-6 gate)."""
    row = conn.execute(
        "SELECT count(*) FROM users WHERE deletion_requested_at IS NOT NULL"
    ).fetchone()
    return row[0]


def marked_ids(conn: psycopg.Connection) -> list[UUID]:
    """Accounts whose deletion still has to be finished, oldest mark first (BAC-42 R-8)."""
    rows = conn.execute(
        "SELECT id FROM users WHERE deletion_requested_at IS NOT NULL "
        "ORDER BY deletion_requested_at"
    ).fetchall()
    return [r[0] for r in rows]


def delete_user(conn: psycopg.Connection, user_id: UUID) -> None:
    """Delete the `users` row; every user table cascades (BAC-42 R-5c)."""
    conn.execute("DELETE FROM users WHERE id = %s", (user_id,))
