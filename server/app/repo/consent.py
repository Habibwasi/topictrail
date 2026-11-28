"""`consent_records`: at most one active record per user (unique partial index)."""

from dataclasses import dataclass
from datetime import datetime
from uuid import UUID, uuid4

import psycopg


@dataclass(frozen=True)
class ConsentRow:
    id: UUID
    consent_version: str
    allowed_types: list[str]
    given_at: datetime
    revoked_at: datetime | None


_COLUMNS = "id, consent_version, allowed_types::text[], given_at, revoked_at"


def active(conn: psycopg.Connection, user_id: UUID) -> ConsentRow | None:
    row = conn.execute(
        f"SELECT {_COLUMNS} FROM consent_records WHERE user_id = %s AND revoked_at IS NULL",
        (user_id,),
    ).fetchone()
    return ConsentRow(*row) if row else None


def revoke_active(conn: psycopg.Connection, user_id: UUID) -> None:
    conn.execute(
        "UPDATE consent_records SET revoked_at = now() WHERE user_id = %s AND revoked_at IS NULL",
        (user_id,),
    )


def insert(
    conn: psycopg.Connection, user_id: UUID, consent_version: str, allowed_types: list[str]
) -> ConsentRow:
    row = conn.execute(
        "INSERT INTO consent_records (id, user_id, consent_version, allowed_types, given_at) "
        f"VALUES (%s, %s, %s, %s::content_type[], now()) RETURNING {_COLUMNS}",
        (uuid4(), user_id, consent_version, allowed_types),
    ).fetchone()
    return ConsentRow(*row)


def all_records(conn: psycopg.Connection, user_id: UUID) -> list[ConsentRow]:
    """Every record of the user, revoked ones included, oldest first (BAC-44 R-2)."""
    rows = conn.execute(
        f"SELECT {_COLUMNS} FROM consent_records WHERE user_id = %s ORDER BY given_at, id",
        (user_id,),
    ).fetchall()
    return [ConsentRow(*row) for row in rows]
