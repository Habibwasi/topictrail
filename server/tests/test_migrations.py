"""PostgreSQL integration checks. Run only against a dedicated synthetic test database."""

import os
import subprocess
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path

import psycopg
import pytest
from psycopg import sql

from app.migrate import MIGRATIONS, migrate
from app.vacuum_items import vacuum

MIGRATION_COUNT = len(list(MIGRATIONS.glob("*.up.sql")))


@pytest.fixture
def db():
    url = os.environ.get("BAC28_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set BAC28_TEST_DATABASE_URL to a dedicated PostgreSQL test database")
    with psycopg.connect(url, autocommit=True) as conn:
        if not conn.info.dbname.startswith("bac28_test"):
            pytest.fail("Database name must start with bac28_test")
        schema = "test_" + uuid.uuid4().hex
        conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
        conn.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(schema)))
        try:
            yield conn
        finally:
            conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


def user(conn, user_id):
    conn.execute(
        "INSERT INTO users (id,email,oauth_provider,oauth_subject,wrapped_data_key,kms_key_name) "
        "VALUES (%s,%s,%s,%s,%s,%s)",
        (user_id, f"{user_id}@example.test", "test-issuer", str(user_id), b"test", "test-key"),
    )


def item(conn, item_id, owner):
    conn.execute(
        "INSERT INTO content_items "
        "(id,user_id,client_item_id,platform,url_hash,source_url,title,content_type,"
        "engagement_score,captured_at,last_captured_at) "
        "VALUES (%s,%s,%s,'YOUTUBE',%s,%s,%s,'VIDEO',0.5,now(),now())",
        (item_id, owner, uuid.uuid4(), uuid.uuid4().bytes, b"url", b"title"),
    )


def test_upgrade_is_repeatable_and_reversible(db):
    migrate(db, "up")
    migrate(db, "up")
    assert db.execute("SELECT count(*) FROM schema_migrations").fetchone()[0] == MIGRATION_COUNT
    assert db.execute("SELECT to_regclass('users')").fetchone()[0] is not None
    for _ in range(MIGRATION_COUNT):
        migrate(db, "down")
    assert db.execute("SELECT to_regclass('users')").fetchone()[0] is None
    migrate(db, "up")
    assert db.execute("SELECT to_regclass('users')").fetchone()[0] is not None


def test_simultaneous_first_upgrades_are_serialized(db):
    schema = db.execute("SELECT current_schema()").fetchone()[0]
    barrier = threading.Barrier(2)

    def upgrade():
        with psycopg.connect(os.environ["BAC28_TEST_DATABASE_URL"], autocommit=True) as conn:
            conn.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(schema)))
            barrier.wait(timeout=10)
            migrate(conn, "up")

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = [pool.submit(upgrade) for _ in range(2)]
        for result in results:
            result.result(timeout=20)
    assert db.execute("SELECT count(*) FROM schema_migrations").fetchone()[0] == MIGRATION_COUNT


def test_migration_and_ledger_rollback_together(db, tmp_path):
    (tmp_path / "001_first.up.sql").write_text("CREATE TABLE migration_probe(id integer);")
    (tmp_path / "002_broken.up.sql").write_text("SELECT * FROM missing_table;")
    with pytest.raises(psycopg.Error):
        migrate(db, "up", tmp_path)
    assert db.execute("SELECT to_regclass('migration_probe')").fetchone()[0] is None
    assert db.execute("SELECT to_regclass('schema_migrations')").fetchone()[0] is None


def test_changed_applied_migration_is_rejected(db, tmp_path):
    for path in MIGRATIONS.glob("*.sql"):
        (tmp_path / path.name).write_bytes(path.read_bytes())
    migrate(db, "up", tmp_path)
    target = next(tmp_path.glob("*.up.sql"))
    target.write_text(target.read_text() + "\n-- changed")
    with pytest.raises(ValueError, match="has changed"):
        migrate(db, "up", tmp_path)


def test_line_endings_alone_are_not_a_change(db, tmp_path):
    # Production's ledger holds checksums of CRLF files from a Windows-built image (2026-12-03).
    for path in MIGRATIONS.glob("*.sql"):
        lf = path.read_bytes().replace(b"\r\n", b"\n")
        (tmp_path / path.name).write_bytes(lf.replace(b"\n", b"\r\n"))
    migrate(db, "up", tmp_path)
    for path in tmp_path.glob("*.sql"):
        path.write_bytes(path.read_bytes().replace(b"\r\n", b"\n"))
    migrate(db, "up", tmp_path)
    assert db.execute("SELECT count(*) FROM schema_migrations").fetchone()[0] == MIGRATION_COUNT
    target = next(tmp_path.glob("*.up.sql"))
    target.write_bytes(target.read_bytes() + b"\n-- changed\n")
    with pytest.raises(ValueError, match="has changed"):
        migrate(db, "up", tmp_path)


def test_failed_downgrade_keeps_schema_and_ledger(db, tmp_path):
    for path in MIGRATIONS.glob("*.sql"):
        (tmp_path / path.name).write_bytes(path.read_bytes())
    migrate(db, "up", tmp_path)
    sorted(tmp_path.glob("*.down.sql"))[-1].write_text(
        "CREATE TABLE downgrade_probe(id integer); SELECT * FROM missing_table;"
    )
    with pytest.raises(psycopg.Error):
        migrate(db, "down", tmp_path)
    assert db.execute("SELECT count(*) FROM schema_migrations").fetchone()[0] == MIGRATION_COUNT
    assert db.execute("SELECT to_regclass('users')").fetchone()[0] is not None
    assert db.execute("SELECT to_regclass('downgrade_probe')").fetchone()[0] is None


def test_owner_consent_defaults_and_invalid_metrics(db):
    migrate(db, "up")
    a, b, item_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    user(db, a)
    user(db, b)
    db.execute("INSERT INTO user_settings (user_id,continuation_time_sec) VALUES (%s,0)", (a,))
    assert db.execute(
        "SELECT tracking_paused, archive_generation FROM user_settings WHERE user_id=%s", (a,)
    ).fetchone() == (True, 0)
    db.execute(
        "INSERT INTO consent_records (id,user_id,consent_version,allowed_types,given_at) "
        "VALUES (%s,%s,'v1',ARRAY['VIDEO']::content_type[],now())",
        (uuid.uuid4(), a),
    )
    with pytest.raises(psycopg.errors.UniqueViolation):
        db.execute(
            "INSERT INTO consent_records (id,user_id,consent_version,allowed_types,given_at) "
            "VALUES (%s,%s,'v1',ARRAY['VIDEO']::content_type[],now())",
            (uuid.uuid4(), a),
        )
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute(
            "INSERT INTO consent_records (id,user_id,consent_version,allowed_types,given_at) "
            "VALUES (%s,%s,'v1',ARRAY[NULL]::content_type[],now())",
            (uuid.uuid4(), b),
        )
    item(db, item_id, a)
    statement = (
        "INSERT INTO engagement_events "
        "(id,user_id,content_item_id,occurred_at,metric,observed_value,threshold_value,"
        "rule_version,watched_seconds,video_duration_seconds) "
        "VALUES (%s,%s,%s,now(),'WATCH_RATIO',%s,0.1,'v1',1,10)"
    )
    with pytest.raises(psycopg.errors.ForeignKeyViolation):
        db.execute(statement, (uuid.uuid4(), b, item_id, 0.5))
    for value in (float("nan"), float("inf"), -1):
        with pytest.raises(psycopg.errors.CheckViolation):
            db.execute(statement, (uuid.uuid4(), a, item_id, value))
    db.execute(statement, (uuid.uuid4(), a, item_id, 0.5))
    db.execute("DELETE FROM users WHERE id=%s", (a,))
    assert db.execute("SELECT count(*) FROM content_items").fetchone()[0] == 0
    assert db.execute("SELECT count(*) FROM engagement_events").fetchone()[0] == 0
    assert db.execute("SELECT count(*) FROM users WHERE id=%s", (b,)).fetchone()[0] == 1


def test_email_consent_history_and_watch_duration(db):
    migrate(db, "up")
    a = uuid.uuid4()
    user(db, a)
    with pytest.raises(psycopg.errors.UniqueViolation):
        db.execute(
            "INSERT INTO users (id,email,oauth_provider,oauth_subject,"
            "wrapped_data_key,kms_key_name) "
            "VALUES (%s,%s,'issuer','subject',%s,'key')",
            (uuid.uuid4(), f"{a}@EXAMPLE.TEST", b"test"),
        )
    for revoked in (True, True, False):
        db.execute(
            "INSERT INTO consent_records "
            "(id,user_id,consent_version,allowed_types,given_at,revoked_at) "
            "VALUES (%s,%s,'v1',ARRAY['VIDEO']::content_type[],now(),"
            "CASE WHEN %s THEN now() ELSE NULL END)",
            (uuid.uuid4(), a, revoked),
        )
    assert db.execute("SELECT count(*) FROM consent_records").fetchone()[0] == 3
    item_id = uuid.uuid4()
    item(db, item_id, a)
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute(
            "INSERT INTO engagement_events "
            "(id,user_id,content_item_id,occurred_at,metric,observed_value,threshold_value,"
            "rule_version,watched_seconds,video_duration_seconds) "
            "VALUES (%s,%s,%s,now(),'WATCH_RATIO',0.5,0.1,'v1',1,NULL)",
            (uuid.uuid4(), a, item_id),
        )


def receipt(conn, owner, client_id, content):
    conn.execute(
        "INSERT INTO upload_receipts (user_id,client_item_id,content_item_id) VALUES (%s,%s,%s)",
        (owner, client_id, content),
    )


def test_receipts_remember_every_capture_id_and_stay_with_the_owner(db):
    migrate(db, "up")
    alice, bob, content = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    user(db, alice)
    user(db, bob)
    item(db, content, alice)
    first = uuid.uuid4()
    receipt(db, alice, first, content)
    receipt(db, alice, uuid.uuid4(), content)  # a second capture id for the same URL
    with pytest.raises(psycopg.errors.UniqueViolation):  # a retried id is a duplicate
        receipt(db, alice, first, content)
    with pytest.raises(psycopg.errors.ForeignKeyViolation):  # another user's item is refused
        receipt(db, bob, uuid.uuid4(), content)
    db.execute("DELETE FROM users WHERE id = %s", (alice,))
    assert db.execute("SELECT count(*) FROM upload_receipts").fetchone()[0] == 0


def down_through(db, version: str) -> None:
    """Step down until `version` is undone, so later migrations don't break the test."""
    while db.execute("SELECT 1 FROM schema_migrations WHERE version = %s", (version,)).fetchone():
        migrate(db, "down")


def test_browse_index_comes_and_goes_with_its_migration(db):
    """BAC-41 R-17: migration 005 adds the list-order index; its down drops only that."""
    migrate(db, "up")
    assert db.execute("SELECT to_regclass('content_items_user_captured')").fetchone()[0]
    down_through(db, "005_items_browse_index")
    assert db.execute("SELECT to_regclass('content_items_user_captured')").fetchone()[0] is None
    assert db.execute("SELECT to_regclass('content_items')").fetchone()[0] is not None


def chunk(conn, owner, item_id, position=0, *, embedded=True, **overrides):
    values = {
        "id": uuid.uuid4(),
        "user_id": owner,
        "content_item_id": item_id,
        "position": position,
        "text_origin": "TITLE",
        "text": b"ciphertext",
        "content_fingerprint": "f" * 64,
        "embedding": b"e" * 1536 if embedded else None,
        "embedding_bin": b"b" * 48 if embedded else None,
        "embedding_model": "intfloat/multilingual-e5-small" if embedded else None,
        "embedding_model_version": "rev|chunker-1" if embedded else None,
        "embedding_dim": 384 if embedded else None,
        "embedded_at": datetime(2026, 11, 15, tzinfo=UTC) if embedded else None,
    }
    values.update(overrides)
    columns = sql.SQL(",").join(map(sql.Identifier, values))
    placeholders = sql.SQL(",").join(sql.Placeholder() * len(values))
    conn.execute(
        sql.SQL("INSERT INTO content_chunks ({}) VALUES ({})").format(columns, placeholders),
        list(values.values()),
    )
    return values["id"]


def test_content_chunks_columns_and_origin(db):
    migrate(db, "up")
    columns = dict(
        db.execute(
            "SELECT column_name, is_nullable FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = 'content_chunks'"
        ).fetchall()
    )
    assert columns == {
        "id": "NO",
        "user_id": "NO",
        "content_item_id": "NO",
        "position": "NO",
        "text_origin": "NO",
        "text": "NO",
        "content_fingerprint": "NO",
        "embedding": "YES",
        "embedding_bin": "YES",
        "embedding_model": "YES",
        "embedding_model_version": "YES",
        "embedding_dim": "YES",
        "embedded_at": "YES",
    }
    labels = db.execute("SELECT unnest(enum_range(NULL::chunk_origin))::text").fetchall()
    assert [row[0] for row in labels] == ["TITLE", "DESCRIPTION"]


def test_content_chunks_checks(db):
    migrate(db, "up")
    a, item_id = uuid.uuid4(), uuid.uuid4()
    user(db, a)
    item(db, item_id, a)
    chunk(db, a, item_id, 0, embedded=False)  # chunk stored before its embedding: allowed
    chunk(db, a, item_id, 1, text_origin="DESCRIPTION")
    with pytest.raises(psycopg.errors.CheckViolation):  # embedding without its model
        chunk(db, a, item_id, 2, embedding_model=None)
    with pytest.raises(psycopg.errors.CheckViolation):  # model without an embedding
        chunk(db, a, item_id, 2, embedded=False, embedding_model="m")
    with pytest.raises(psycopg.errors.CheckViolation):
        chunk(db, a, item_id, -1)
    with pytest.raises(psycopg.errors.CheckViolation):
        chunk(db, a, item_id, 2, embedding_dim=0)
    with pytest.raises(psycopg.errors.InvalidTextRepresentation):
        chunk(db, a, item_id, 2, text_origin="PAGE_TEXT")
    with pytest.raises(psycopg.errors.UniqueViolation):  # one chunk per position
        chunk(db, a, item_id, 1)


def test_content_chunks_stay_with_the_owner_and_cascade(db):
    migrate(db, "up")
    alice, bob, alice_item, other = uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    user(db, alice)
    user(db, bob)
    item(db, alice_item, alice)
    item(db, other, alice)
    with pytest.raises(psycopg.errors.ForeignKeyViolation):  # bob can't attach to alice's item
        chunk(db, bob, alice_item)
    chunk(db, alice, alice_item, 0)
    chunk(db, alice, alice_item, 1)
    chunk(db, alice, other, 0)
    db.execute("DELETE FROM content_items WHERE id = %s", (alice_item,))
    assert db.execute("SELECT count(*) FROM content_chunks").fetchone()[0] == 1
    db.execute("DELETE FROM users WHERE id = %s", (alice,))
    assert db.execute("SELECT count(*) FROM content_chunks").fetchone()[0] == 0


def skipped_column(db) -> bool:
    return (
        db.execute(
            "SELECT 1 FROM information_schema.columns "
            "WHERE table_name = 'content_items' AND column_name = 'embedding_skipped_version' "
            "AND table_schema = current_schema()"
        ).fetchone()
        is not None
    )


def test_embedding_skipped_version_downgrade(db):
    migrate(db, "up")
    assert skipped_column(db)
    down_through(db, "004_embedding_skipped")
    assert not skipped_column(db)
    assert db.execute("SELECT to_regclass('content_chunks')").fetchone()[0] is not None


def test_content_chunks_downgrade(db):
    migrate(db, "up")
    down_through(db, "003_content_chunks")
    assert db.execute("SELECT to_regclass('content_chunks')").fetchone()[0] is None
    assert db.execute("SELECT to_regtype('chunk_origin')").fetchone()[0] is None
    assert db.execute("SELECT to_regclass('content_items')").fetchone()[0] is not None
    migrate(db, "up")
    assert db.execute("SELECT to_regclass('content_chunks')").fetchone()[0] is not None


def test_everything_referencing_an_item_is_deleted_with_it(db):
    """BAC-43 R-8: deleting an item must never fail on, or leave behind, a referencing row.
    Covers tables added by later migrations too (chunks, topic memberships, summary sources)."""
    migrate(db, "up")
    rows = db.execute(
        "SELECT conrelid::regclass::text, conname, confdeltype FROM pg_constraint "
        "WHERE contype = 'f' AND confrelid = 'content_items'::regclass"
    ).fetchall()
    assert {table for table, _, _ in rows} >= {"engagement_events", "upload_receipts"}
    assert [(table, name) for table, name, action in rows if action != "c"] == []


def test_account_deletion_migration_adds_and_removes_tombstones(db):
    """BAC-42 R-9: `006` adds `deleted_identities`; its down migration removes it."""
    migrate(db, "up")
    assert db.execute("SELECT to_regclass('deleted_identities')").fetchone()[0] is not None
    with pytest.raises(psycopg.errors.CheckViolation):
        db.execute("INSERT INTO deleted_identities (identity_hash) VALUES (%s)", (b"short",))
    down_through(db, "006_account_deletion")
    assert db.execute("SELECT to_regclass('deleted_identities')").fetchone()[0] is None
    assert db.execute("SELECT to_regclass('users')").fetchone()[0] is not None


# --- BAC-57: topics (R-1 to R-3) ---


def topic(conn, owner, topic_id=None, *, algorithm="bertopic", name=b"sealed"):
    topic_id = topic_id or uuid.uuid4()
    conn.execute(
        "INSERT INTO topics (id, user_id, name, algorithm, algorithm_version, created_at, "
        "updated_at) VALUES (%s, %s, %s, %s, 'test', now(), now())",
        (topic_id, owner, name, algorithm),
    )
    return topic_id


def member(conn, owner, topic_id, item_id, score=0.5):
    conn.execute(
        "INSERT INTO topic_memberships (user_id, topic_id, content_item_id, score, created_at) "
        "VALUES (%s, %s, %s, %s, now())",
        (owner, topic_id, item_id, score),
    )


def test_topics_columns_and_checks(db):
    migrate(db, "up")
    a = uuid.uuid4()
    user(db, a)
    columns = dict(
        db.execute(
            "SELECT column_name, is_nullable FROM information_schema.columns "
            "WHERE table_name = 'topics' AND table_schema = current_schema()"
        ).fetchall()
    )
    assert columns == {
        "id": "NO",
        "user_id": "NO",
        "name": "YES",  # NULL while a topic that lost a member is rebuilt (R-21b)
        "algorithm": "NO",
        "algorithm_version": "NO",
        "is_stale": "NO",
        "stale_since": "YES",
        "summary_requested_at": "YES",  # BAC-58 R-3
        "created_at": "NO",
        "updated_at": "NO",
    }
    topic(db, a, name=None)
    topic(db, a, algorithm="kmeans")
    with pytest.raises(psycopg.errors.CheckViolation):
        topic(db, a, algorithm="lda")
    stale = db.execute("SELECT DISTINCT is_stale FROM topics").fetchall()
    assert stale == [(False,)]
    users_columns = {
        row[0]
        for row in db.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_name = 'users' AND table_schema = current_schema()"
        ).fetchall()
    }
    assert {"topics_built_version", "topics_skipped_version"} <= users_columns


def test_topic_memberships_stay_with_the_owner_and_cascade(db):
    migrate(db, "up")
    alice, bob = uuid.uuid4(), uuid.uuid4()
    user(db, alice)
    user(db, bob)
    first, second, bobs_item = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    item(db, first, alice)
    item(db, second, alice)
    item(db, bobs_item, bob)
    alices_topic, other_topic = topic(db, alice), topic(db, alice)
    bobs_topic = topic(db, bob)
    with pytest.raises(psycopg.errors.ForeignKeyViolation):  # bob's item in alice's topic
        member(db, alice, alices_topic, bobs_item)
    with pytest.raises(psycopg.errors.ForeignKeyViolation):  # alice's item in bob's topic
        member(db, alice, bobs_topic, first)
    with pytest.raises(psycopg.errors.CheckViolation):
        member(db, alice, alices_topic, first, score=1.5)
    member(db, alice, alices_topic, first)
    with pytest.raises(psycopg.errors.UniqueViolation):  # one topic per item (R-2)
        member(db, alice, other_topic, first)
    member(db, alice, alices_topic, second)
    assigned = db.execute("SELECT DISTINCT assigned_by::text FROM topic_memberships").fetchall()
    assert assigned == [("ALGORITHM",)]
    db.execute("DELETE FROM content_items WHERE id = %s", (first,))
    assert db.execute("SELECT count(*) FROM topic_memberships").fetchone()[0] == 1
    db.execute("DELETE FROM topics WHERE id = %s", (alices_topic,))
    assert db.execute("SELECT count(*) FROM topic_memberships").fetchone()[0] == 0
    db.execute("DELETE FROM users WHERE id = %s", (alice,))
    assert db.execute("SELECT count(*) FROM topics WHERE user_id = %s", (alice,)).fetchone()[0] == 0
    assert db.execute("SELECT count(*) FROM topics").fetchone()[0] == 1  # bob's stays


def test_topics_downgrade(db):
    migrate(db, "up")
    down_through(db, "007_topics")
    for name in ("topics", "topic_memberships"):
        assert db.execute("SELECT to_regclass(%s)", (name,)).fetchone()[0] is None
    assert db.execute("SELECT to_regtype('topic_assignment')").fetchone()[0] is None
    left = db.execute(
        "SELECT count(*) FROM information_schema.columns WHERE table_name = 'users' "
        "AND column_name LIKE 'topics_%%' AND table_schema = current_schema()"
    ).fetchone()[0]
    assert left == 0
    assert db.execute("SELECT to_regclass('content_chunks')").fetchone()[0] is not None
    migrate(db, "up")
    assert db.execute("SELECT to_regclass('topics')").fetchone()[0] is not None


# --- BAC-58: summaries (R-1 to R-3) ---


def summary(conn, owner, topic_id, summary_id=None):
    summary_id = summary_id or uuid.uuid4()
    conn.execute(
        "INSERT INTO summaries (id, user_id, topic_id, overview, sections, model_version, "
        "generated_at) VALUES (%s, %s, %s, 'o', 's', 'm+p1', now())",
        (summary_id, owner, topic_id),
    )
    return summary_id


def source(conn, owner, summary_id, item_id, position=0, at=None):
    conn.execute(
        "INSERT INTO summary_sources (user_id, summary_id, content_item_id, position, "
        "source_timestamp_sec) VALUES (%s, %s, %s, %s, %s)",
        (owner, summary_id, item_id, position, at),
    )


def test_summaries_stay_with_the_owner_and_cascade(db):
    migrate(db, "up")
    alice, bob = uuid.uuid4(), uuid.uuid4()
    user(db, alice)
    user(db, bob)
    first, second, bobs_item = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    item(db, first, alice)
    item(db, second, alice)
    item(db, bobs_item, bob)
    alices_topic, bobs_topic = topic(db, alice), topic(db, bob)
    with pytest.raises(psycopg.errors.ForeignKeyViolation):  # a summary of bob's topic
        summary(db, alice, bobs_topic)
    s = summary(db, alice, alices_topic)
    with pytest.raises(psycopg.errors.UniqueViolation):  # one summary per topic (R-1)
        summary(db, alice, alices_topic)
    with pytest.raises(psycopg.errors.ForeignKeyViolation):  # bob's item as a source
        source(db, alice, s, bobs_item)
    with pytest.raises(psycopg.errors.CheckViolation):
        source(db, alice, s, first, at=-1)
    source(db, alice, s, first, 0, 195)
    source(db, alice, s, second, 1)
    stale = db.execute("SELECT is_stale FROM summaries").fetchone()[0]
    assert stale is False
    db.execute("DELETE FROM content_items WHERE id = %s", (first,))
    assert db.execute("SELECT count(*) FROM summary_sources").fetchone()[0] == 1
    assert db.execute("SELECT count(*) FROM summaries").fetchone()[0] == 1
    db.execute("DELETE FROM topics WHERE id = %s", (alices_topic,))
    assert db.execute("SELECT count(*) FROM summaries").fetchone()[0] == 0
    assert db.execute("SELECT count(*) FROM summary_sources").fetchone()[0] == 0
    marker = db.execute(
        "SELECT is_nullable FROM information_schema.columns WHERE table_name = 'topics' "
        "AND column_name = 'summary_requested_at' AND table_schema = current_schema()"
    ).fetchone()
    assert marker == ("YES",)


def test_summaries_downgrade(db):
    migrate(db, "up")
    down_through(db, "008_summaries")
    for name in ("summaries", "summary_sources"):
        assert db.execute("SELECT to_regclass(%s)", (name,)).fetchone()[0] is None
    left = db.execute(
        "SELECT count(*) FROM information_schema.columns WHERE table_name = 'topics' "
        "AND column_name = 'summary_requested_at' AND table_schema = current_schema()"
    ).fetchone()[0]
    assert left == 0
    assert db.execute("SELECT to_regclass('topics')").fetchone()[0] is not None
    migrate(db, "up")
    assert db.execute("SELECT to_regclass('summaries')").fetchone()[0] is not None


def _has_video_id_column(db) -> bool:
    return bool(
        db.execute(
            "SELECT 1 FROM information_schema.columns WHERE table_name = 'content_items' "
            "AND column_name = 'platform_item_id' AND table_schema = current_schema()"
        ).fetchone()
    )


def test_video_id_column_is_cleared_and_dropped(db):
    """BAC-88 R-5: 009 clears and drops the column; down adds it back, empty."""
    migrate(db, "up")
    down_through(db, "009_drop_platform_item_id")
    alice = uuid.uuid4()
    user(db, alice)
    item(db, uuid.uuid4(), alice)
    db.execute("UPDATE content_items SET platform_item_id = 'storedVideo'")
    migrate(db, "up")
    assert not _has_video_id_column(db)
    assert db.execute("SELECT count(*) FROM content_items").fetchone()[0] == 1
    migrate(db, "down")
    assert _has_video_id_column(db)
    assert db.execute(
        "SELECT count(*) FROM content_items WHERE platform_item_id IS NOT NULL"
    ).fetchone() == (0,)
    migrate(db, "up")
    assert not _has_video_id_column(db)


def test_vacuum_rewrites_content_items_after_the_drop(db):
    """BAC-88 R-5, in the production order: a stored value, 009 up, then the rewrite.

    Whether the old bytes are gone can't be read through SQL; a new file for the table is
    what shows the rewrite happened. `pg_statistic` is only rewritten with enough rights,
    so the test accepts either answer."""
    migrate(db, "up")
    down_through(db, "009_drop_platform_item_id")
    alice = uuid.uuid4()
    user(db, alice)
    item(db, uuid.uuid4(), alice)
    db.execute("UPDATE content_items SET platform_item_id = 'storedVideo'")
    db.execute("ANALYZE content_items")
    migrate(db, "up")
    before = db.execute("SELECT pg_relation_filenode('content_items')").fetchone()[0]
    assert vacuum(db) in (True, False)
    after = db.execute("SELECT pg_relation_filenode('content_items')").fetchone()[0]
    assert after != before
    assert db.execute("SELECT count(*) FROM content_items").fetchone()[0] == 1
    assert not _has_video_id_column(db)


class _CatalogLocked:
    """Stands in for a connection whose `pg_statistic` lock is held by someone else."""

    autocommit = True

    def execute(self, sql, params=None):
        if sql.startswith("VACUUM FULL pg_catalog"):
            raise psycopg.errors.LockNotAvailable()
        return self

    def fetchone(self):
        return (1,)


def test_vacuum_reports_no_when_pg_statistic_is_locked():
    assert vacuum(_CatalogLocked()) is False


def _deploy_guard(tmp_path: Path, *, with_009: bool, log_line: str, commit_log: bool = True):
    """Runs deploy.sh's BAC-88 guard against a throwaway repository; returns the exit code."""
    deploy = (Path(__file__).resolve().parents[1] / "deploy" / "deploy.sh").read_text()
    guard = deploy.split("# (guard start)\n", 1)[1].split("# (guard end)", 1)[0]
    repo = tmp_path / "repo"
    (repo / "server" / "migrations").mkdir(parents=True)
    log = repo / "docs" / "specs" / "BAC-88-video-id-plaintext" / "CHANGELOG.md"
    log.parent.mkdir(parents=True)
    log.write_text("# change log\n" + (log_line if commit_log else "") + "\n")
    if with_009:
        (repo / "server" / "migrations" / "009_drop_platform_item_id.up.sql").write_text("--\n")
    git = ["git", "-C", str(repo), "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
    subprocess.run([*git[:3], "init", "-q"], check=True)
    subprocess.run([*git, "add", "-A"], check=True)
    subprocess.run([*git, "commit", "-q", "-m", "t"], check=True)
    if not commit_log:
        log.write_text("# change log\n" + log_line + "\n")  # only in the working tree
    preamble = 'die() { echo "$*" >&2; exit 1; }\n'
    script = f"{preamble}REPO_ROOT={repo}\nSERVER_DIR={repo}/server\n{guard}"
    return subprocess.run(["bash", "-c", script], capture_output=True).returncode


PASSED = "`youtube=12 differ=0 web=3 failed=0`"
DIFFER = "youtube=12 differ=1 web=3 failed=0"
FAILED = "youtube=12 differ=0 web=3 failed=2"


def test_deploy_refuses_009_until_the_check_line_is_committed(tmp_path):
    """BAC-88 plan steps 9 and 10: deploy.sh only runs migration 009 after the recorded check."""
    assert _deploy_guard(tmp_path / "a", with_009=True, log_line="") == 1
    assert _deploy_guard(tmp_path / "b", with_009=True, log_line=DIFFER) == 1
    assert _deploy_guard(tmp_path / "c", with_009=True, log_line=FAILED) == 1
    assert _deploy_guard(tmp_path / "d", with_009=True, log_line=PASSED, commit_log=False) == 1
    assert _deploy_guard(tmp_path / "e", with_009=True, log_line=PASSED) == 0
    assert _deploy_guard(tmp_path / "f", with_009=False, log_line="") == 0


def test_vacuum_refuses_a_transaction(db):
    db.autocommit = False
    try:
        with pytest.raises(ValueError):
            vacuum(db)
    finally:
        db.rollback()
        db.autocommit = True
