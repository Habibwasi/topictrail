"""`users` and `user_settings`."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID

import psycopg

from ..sync import defaults


@dataclass(frozen=True)
class UserRow:
    id: UUID
    kms_key_name: str
    wrapped_data_key: bytes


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
        raise LookupError("user has no settings row")
    return SettingsRow(float(row[0]), row[1], list(row[2]), row[3], row[4], row[5])


def find_by_identity(conn: psycopg.Connection, issuer: str, subject: str) -> UserRow | None:
    row = conn.execute(
        "SELECT id, kms_key_name, wrapped_data_key FROM users "
        "WHERE oauth_provider = %s AND oauth_subject = %s",
        (issuer, subject),
    ).fetchone()
    return UserRow(row[0], row[1], bytes(row[2])) if row else None


def find_by_id(conn: psycopg.Connection, user_id: UUID) -> UserRow | None:
    row = conn.execute(
        "SELECT id, kms_key_name, wrapped_data_key FROM users WHERE id = %s", (user_id,)
    ).fetchone()
    return UserRow(row[0], row[1], bytes(row[2])) if row else None


def insert_user(
    conn: psycopg.Connection,
    user_id: UUID,
    email: str,
    issuer: str,
    subject: str,
    wrapped_data_key: bytes,
    kms_key_name: str,
) -> bool:
    """Insert the user unless the identity exists already. False if another request won."""
    row = conn.execute(
        "INSERT INTO users (id, email, oauth_provider, oauth_subject, wrapped_data_key, "
        "kms_key_name) VALUES (%s, %s, %s, %s, %s, %s) "
        "ON CONFLICT (oauth_provider, oauth_subject) DO NOTHING RETURNING id",
        (user_id, email, issuer, subject, wrapped_data_key, kms_key_name),
    ).fetchone()
    return row is not None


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
    """
    return _settings(
        conn.execute(
            f"SELECT {_SETTINGS_COLUMNS} FROM user_settings WHERE user_id = %s FOR UPDATE",
            (user_id,),
        ).fetchone()
    )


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
        raise LookupError("no such user")
    return ProfileRow(*row)
