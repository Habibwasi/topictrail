"""Rewrite `content_items` so dropped values leave the live database files (BAC-88 R-5).

Migration 009 drops `platform_item_id`, but PostgreSQL only marks a dropped column and
keeps the old row versions on disk until the table is rewritten. `VACUUM FULL` can't run
inside the migration's transaction, so this runs once after the deploy, with the migrate
job's settings:

    gcloud run jobs execute topictrail-migrate --args=-m,app.vacuum_items --wait

ANALYZE kept the column's most common values in `pg_statistic`; dropping the column
deletes that row, but the old row versions stay in the catalog's file until it is
rewritten too. That needs more rights than a table owner may have, so the job tries and
says whether it worked. It prints table names and yes/no only, never a value.

Each statement waits at most 5 s for its lock, so it can't hold up the API behind a long
transaction. If `content_items` times out, run the job again; if only `pg_statistic` does,
the job reports "no" like a missing right.
"""

import os
import sys

import psycopg

LOCK_TIMEOUT = "5s"


def _filenode(conn: psycopg.Connection, table: str) -> int:
    return conn.execute("SELECT pg_relation_filenode(%s)", (table,)).fetchone()[0]


def vacuum(conn: psycopg.Connection) -> bool:
    """Rewrite `content_items`, refresh its statistics, then try `pg_statistic`.

    Returns whether `pg_statistic` was rewritten as well."""
    if not conn.autocommit:
        raise ValueError("VACUUM needs an autocommit connection")
    conn.execute(f"SET lock_timeout = '{LOCK_TIMEOUT}'")
    conn.execute("VACUUM FULL content_items")
    conn.execute("ANALYZE content_items")
    before = _filenode(conn, "pg_catalog.pg_statistic")
    try:
        # Without the right, PostgreSQL skips it with a warning instead of an error.
        conn.execute("VACUUM FULL pg_catalog.pg_statistic")
    except (psycopg.errors.InsufficientPrivilege, psycopg.errors.LockNotAvailable):
        # content_items is already rewritten; only the catalog is left as it was.
        return False
    return _filenode(conn, "pg_catalog.pg_statistic") != before


def main() -> int:
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL must be set", file=sys.stderr)
        return 2
    with psycopg.connect(url, autocommit=True) as conn:
        statistics = vacuum(conn)
    print(f"content_items rewritten; pg_statistic rewritten: {'yes' if statistics else 'no'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
