"""Finish account deletions that a crash or a failed step left half-done (BAC-42 R-8).

In production it runs as the Cloud Run job `topictrail-reconcile` (BAC-54 R-12b): run it by
hand only with `gcloud run jobs execute topictrail-reconcile`, which gives it the service's
identity pepper (BAC-80 R-3). Locally: `python -m app.reconcile` (needs `DATABASE_URL`). Safe to
run any number of times and in parallel: each account is processed under the per-user topic
lock (BAC-57 R-21d), so a second worker waits and then finds nothing left to do. Also removes
deleted-identity tombstones older than 24 h (R-9).

Each run logs one `reconcile gate:` line with two counts, numbers only: accounts still waiting
for deletion and tombstones from the last 24 h. Both must be 0 before the pepper is switched
(BAC-80 R-6).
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
    waiting: int  # accounts still marked for deletion after this run (BAC-80 R-6)
    recent_tombstones: int  # tombstones from the last 24 h after this run (BAC-80 R-6)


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
    return ReconcileResult(
        finished,
        failed,
        purged,
        users.count_marked(conn),
        deleted_identities.count_recent(conn),
    )


def log_result(result: ReconcileResult) -> None:
    """Counts only: no identity, hash or id (BAC-80 Decision 3)."""
    log.info(
        "reconcile: %d deletions finished, %d failed, %d tombstones purged",
        result.finished,
        result.failed,
        result.tombstones_purged,
    )
    log.info(
        "reconcile gate: %d accounts waiting for deletion, %d tombstones from the last 24 h",
        result.waiting,
        result.recent_tombstones,
    )


def main() -> int:
    logging.basicConfig(level=logging.INFO)
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL must be set", file=sys.stderr)
        return 2
    with psycopg.connect(url, autocommit=True) as conn:
        result = reconcile(conn, get_kek(), get_firebase_accounts(), identity_pepper())
    log_result(result)
    return 1 if result.failed else 0


if __name__ == "__main__":
    sys.exit(main())
