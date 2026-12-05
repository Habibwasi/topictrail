"""Rewrite `content_items` so dropped values leave the live database files (BAC-88 R-5).

Migration 009 drops `platform_item_id`, but PostgreSQL only marks a dropped column and
keeps the old row versions on disk until the table is rewritten. `VACUUM FULL` can't run
inside the migration's transaction, so this runs once after the deploy, with the migrate
job's settings:

    gcloud run jobs execute topictrail-migrate --args=-m,app.vacuum_items --wait

It takes an exclusive lock on the table while it runs (seconds at our size).
"""

import os
import sys

import psycopg


def vacuum(conn: psycopg.Connection) -> None:
    if not conn.autocommit:
        raise ValueError("VACUUM needs an autocommit connection")
    conn.execute("VACUUM FULL content_items")


def main() -> int:
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL must be set", file=sys.stderr)
        return 2
    with psycopg.connect(url, autocommit=True) as conn:
        vacuum(conn)
    print("content_items rewritten")
    return 0


if __name__ == "__main__":
    sys.exit(main())
