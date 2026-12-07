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


def lock(conn: psycopg.Connection, digest: bytes) -> None:
    """Serialise account creation and the final deletion step for one identity (R-9).

    A transaction-level advisory lock keyed by the identity hash. Account creation takes it
    before it checks the tombstone and inserts; the deletion takes it before it writes the
    tombstone and deletes the row. So a creation either commits before the deletion's last
    step (and its row is found and deleted, or it lost to the existing row) or it sees the
    tombstone. Two identities that share the 64-bit key only wait for each other.
    """
    conn.execute(
        "SELECT pg_advisory_xact_lock(%s)", (int.from_bytes(digest[:8], "big", signed=True),)
    )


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


def count_recent(conn: psycopg.Connection) -> int:
    """Tombstones written in the last `RETENTION` (BAC-80 R-6 gate)."""
    row = conn.execute(
        "SELECT count(*) FROM deleted_identities WHERE deleted_at >= now() - %s", (RETENTION,)
    ).fetchone()
    return row[0]


def purge_expired(conn: psycopg.Connection) -> int:
    """Remove tombstones older than `RETENTION`; returns how many were removed."""
    cur = conn.execute("DELETE FROM deleted_identities WHERE deleted_at < now() - %s", (RETENTION,))
    return cur.rowcount
