"""Apply the local development schema using transactional PostgreSQL migrations."""

import argparse
import hashlib
import os
from pathlib import Path

import psycopg

MIGRATIONS = Path(__file__).resolve().parents[1] / "migrations"
LOCK_ID = 836171094


def checksums(sql: bytes) -> set[str]:
    """The file's checksum as it is, with LF and with CRLF line endings.

    A Windows checkout turns LF into CRLF, so an image built there holds the same migration with
    other bytes. Production's ledger holds checksums from such images; either form is the same file.
    """
    lf = sql.replace(b"\r\n", b"\n")
    crlf = lf.replace(b"\n", b"\r\n")
    return {hashlib.sha256(form).hexdigest() for form in (sql, lf, crlf)}


def migrate(conn: psycopg.Connection, direction: str, directory: Path = MIGRATIONS) -> None:
    """Apply pending migrations or reverse the latest, atomically and in order."""
    if not conn.autocommit:
        raise ValueError("Migration connection must use autocommit for an independent transaction")
    files = sorted(directory.glob("*.up.sql"))
    versions = {p.name.removesuffix(".up.sql"): p for p in files}
    if not files:
        raise ValueError("No migrations found")
    with conn.transaction():
        conn.execute("SET TRANSACTION ISOLATION LEVEL READ COMMITTED")
        conn.execute("SELECT pg_advisory_xact_lock(%s)", (LOCK_ID,))
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations "
            "(version text PRIMARY KEY, checksum text NOT NULL)"
        )
        rows = conn.execute(
            "SELECT version, checksum FROM schema_migrations ORDER BY version"
        ).fetchall()
        applied = dict(rows)
        if list(applied) != list(versions)[: len(applied)]:
            raise ValueError("Applied migrations do not match the available migration sequence")
        for version, checksum in rows:
            if checksum not in checksums(versions[version].read_bytes()):
                raise ValueError(f"Applied migration has changed: {version}")
        if direction == "up":
            for version, path in versions.items():
                if version not in applied:
                    sql = path.read_bytes()
                    conn.execute(sql.decode("utf-8"), prepare=False)
                    conn.execute(
                        "INSERT INTO schema_migrations (version, checksum) VALUES (%s, %s)",
                        (version, hashlib.sha256(sql).hexdigest()),
                    )
        elif direction == "down":
            if rows:
                version = rows[-1][0]
                path = directory / f"{version}.down.sql"
                conn.execute(path.read_text(encoding="utf-8"), prepare=False)
                conn.execute("DELETE FROM schema_migrations WHERE version = %s", (version,))
        else:
            raise ValueError("Direction must be up or down")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("direction", choices=("up", "down"))
    args = parser.parse_args()
    url = os.environ.get("DATABASE_URL")
    if not url:
        parser.error("DATABASE_URL must be set")
    with psycopg.connect(url, autocommit=True) as conn:
        migrate(conn, args.direction)


if __name__ == "__main__":
    main()
