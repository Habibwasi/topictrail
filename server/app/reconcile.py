"""Finish account deletions that a crash or a failed step left half-done (BAC-42 R-8).

Run with `python -m app.reconcile` (needs `DATABASE_URL`). Safe to run any number of times
and in parallel: each account is processed under the per-user topic lock (BAC-57 R-21d),
so a second worker waits and then finds nothing left to do. Also removes
deleted-identity tombstones older than 24 h (R-9). BAC-54 schedules it.
"""

import logging
import os
import sys
from dataclasses import dataclass

import psycopg

from .config import get_firebase_accounts, get_kek, identity_pepper
from .crypto import KeyEncryptionKeys
from .firebase_accounts import FirebaseAccounts
from .repo import deleted_identities, users
from .services.privacy_service import finish_deletion

log = logging.getLogger("topictrail.reconcile")


@dataclass(frozen=True)
class ReconcileResult:
    finished: int
    failed: int
    tombstones_purged: int


def reconcile(
    conn: psycopg.Connection,
    kek: KeyEncryptionKeys,
    firebase: FirebaseAccounts,
    pepper: bytes,
) -> ReconcileResult:
    finished = failed = 0
    for user_id in users.marked_ids(conn):
        try:
            if finish_deletion(conn, kek, firebase, pepper, user_id):
                finished += 1
        except Exception:
            failed += 1  # logged by step name; the row stays marked for the next run
    with conn.transaction():
        purged = deleted_identities.purge_expired(conn)
    return ReconcileResult(finished, failed, purged)


def main() -> int:
    logging.basicConfig(level=logging.INFO)
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL must be set", file=sys.stderr)
        return 2
    with psycopg.connect(url, autocommit=True) as conn:
        result = reconcile(conn, get_kek(), get_firebase_accounts(), identity_pepper())
    log.info(
        "reconcile: %d deletions finished, %d failed, %d tombstones purged",
        result.finished,
        result.failed,
        result.tombstones_purged,
    )
    return 1 if result.failed else 0


if __name__ == "__main__":
    sys.exit(main())
