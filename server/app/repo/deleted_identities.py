"""`deleted_identities`: tombstones that stop a deleted account from being recreated (BAC-42 R-9).

Only a keyed hash of the identity is stored, never the Firebase UID, and only for 24 h.
"""

import hashlib
import hmac
from datetime import timedelta

import psycopg

# Firebase ID tokens live at most 1 h and a deleted UID is never reissued (decision 3).
RETENTION = timedelta(hours=24)


def identity_hash(pepper: bytes, issuer: str, subject: str) -> bytes:
    return hmac.new(pepper, f"{issuer}\x00{subject}".encode(), hashlib.sha256).digest()


def insert(conn: psycopg.Connection, digest: bytes) -> None:
    conn.execute(
        "INSERT INTO deleted_identities (identity_hash) VALUES (%s) "
        "ON CONFLICT (identity_hash) DO UPDATE SET deleted_at = now()",
        (digest,),
    )


def exists(conn: psycopg.Connection, digest: bytes) -> bool:
    row = conn.execute(
        "SELECT 1 FROM deleted_identities WHERE identity_hash = %s", (digest,)
    ).fetchone()
    return row is not None


def purge_expired(conn: psycopg.Connection) -> int:
    """Remove tombstones older than `RETENTION`; returns how many were removed."""
    cur = conn.execute("DELETE FROM deleted_identities WHERE deleted_at < now() - %s", (RETENTION,))
    return cur.rowcount
