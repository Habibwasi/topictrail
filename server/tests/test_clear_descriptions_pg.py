"""BAC-97 T9 to T13: the one-off job that clears confirmed wrong descriptions. Synthetic data
only; PostgreSQL tests skip without BAC28_TEST_DATABASE_URL."""

import json
import uuid
from datetime import UTC, datetime

import pytest
from psycopg.conninfo import make_conninfo
from summary_support import cipher_for, make_topic, marker
from topics_support import MODEL_VERSION, upload, user_id

from app import clear_descriptions
from app.clear_descriptions import ITEMS_VARIABLE, RepairError, Result, clear, parse
from app.embedding.fake import FakeEmbedder
from app.jobs import embed_item, sweep
from app.repo import summaries as summaries_repo

WRONG = "oil prices canary"


def snapshot(api, table: str, name: str) -> list[str]:
    """Every row of the user's `table` as text, without `content_items.description`."""
    with api.pg.connect() as conn:
        return [
            r[0]
            for r in conn.execute(
                f"SELECT (to_jsonb(t) - 'description')::text FROM {table} t "
                "WHERE user_id = %s ORDER BY 1",
                (user_id(api, name),),
            ).fetchall()
        ]


def described(api, name: str) -> set[uuid.UUID]:
    with api.pg.connect() as conn:
        return {
            r[0]
            for r in conn.execute(
                "SELECT id FROM content_items WHERE user_id = %s AND description IS NOT NULL",
                (user_id(api, name),),
            ).fetchall()
        }


def chunked(api, name: str) -> set[uuid.UUID]:
    with api.pg.connect() as conn:
        return {
            r[0]
            for r in conn.execute(
                "SELECT content_item_id FROM content_chunks WHERE user_id = %s",
                (user_id(api, name),),
            ).fetchall()
        }


def topic_row(api, topic_id) -> tuple:
    with api.pg.connect() as conn:
        return conn.execute(
            "SELECT name IS NOT NULL, is_stale, "
            "EXISTS (SELECT 1 FROM summaries s WHERE s.topic_id = t.id) "
            "FROM topics t WHERE id = %s",
            (topic_id,),
        ).fetchone()


def add_summary(api, name: str, topic_id) -> None:
    summary_id = uuid.uuid4()
    cipher = cipher_for(api, name)

    def seal(text: str, field: str) -> bytes:
        return cipher.encrypt_str(text, table="summaries", row_id=summary_id, field=field)

    with api.pg.connect() as conn, conn.transaction():
        summaries_repo.store(
            conn,
            user_id(api, name),
            topic_id,
            summary_id,
            overview=seal(WRONG, "overview"),
            sections=seal("[]", "sections"),
            model_version="test",
            generated_at=datetime.now(UTC),
            sources=[],
        )


def run(api, name: str, items, *, apply: bool = True) -> Result:
    with api.pg.connect() as conn:
        return clear(conn, user_id(api, name), list(items), apply=apply)


@pytest.fixture
def archive(api):
    """Alice has two topics with a summary each, Bob has one; every item has a description."""
    topics = {}
    for name, key in (("alice", "wrong"), ("alice", "right"), ("bob", "bob")):
        topics[key] = make_topic(api, name, [f"{key} {i}" for i in range(3)], [WRONG] * 3)
        add_summary(api, name, topics[key][0])
    return topics


# --- T9: only the confirmed items change ---


def test_only_the_given_items_lose_their_description(api, archive):
    _, items = archive["wrong"]
    tables = ("content_items", "engagement_events", "upload_receipts", "topic_memberships")
    before = {(t, n): snapshot(api, t, n) for t in tables for n in ("alice", "bob")}
    everything = described(api, "alice")
    assert run(api, "alice", items[:2]) == Result(2, 2, 1)
    assert described(api, "alice") == everything - set(items[:2])
    assert chunked(api, "alice") == everything - set(items[:2])
    # Title, URL, times, score, events, receipts and memberships are as they were.
    assert {(t, n): snapshot(api, t, n) for t in tables for n in ("alice", "bob")} == before
    assert described(api, "bob") == chunked(api, "bob") == set(archive["bob"][1])


def test_a_second_run_changes_nothing(api, archive):
    _, items = archive["wrong"]
    run(api, "alice", items[:2])
    before = {t: snapshot(api, t, "alice") for t in ("content_items", "content_chunks", "topics")}
    assert run(api, "alice", items[:2]) == Result(2, 0, 0)
    assert {t: snapshot(api, t, "alice") for t in before} == before


# --- T10: derived data follows, through the existing sweep ---


def test_only_the_affected_topic_loses_its_name_and_summary(api, archive):
    run(api, "alice", archive["wrong"][1][:1])
    assert topic_row(api, archive["wrong"][0]) == (False, True, False)
    assert marker(api, "alice", archive["wrong"][0]) is not None  # a rebuild is wanted
    assert topic_row(api, archive["right"][0]) == (True, False, True)
    assert topic_row(api, archive["bob"][0]) == (True, False, True)


def test_the_sweep_embeds_the_items_again_from_the_title_and_queues_the_regroup(api, archive):
    (item, *_) = archive["wrong"][1]
    owner = user_id(api, "alice")
    with api.pg.connect() as conn:
        assert sweep.find_items(conn, MODEL_VERSION) == []
    run(api, "alice", [item])
    with api.pg.connect() as conn:
        assert sweep.find_items(conn, MODEL_VERSION) == [(owner, item)]
    embed_item.run(
        api.pg.connect,
        api.kek,
        FakeEmbedder,
        owner,
        item,
        on_stored=api.queue.enqueue_regroup,
    )
    assert api.queue.regroups == [owner]
    cipher = cipher_for(api, "alice")
    with api.pg.connect() as conn:
        rows = conn.execute(
            "SELECT id, text_origin::text, text FROM content_chunks WHERE content_item_id = %s",
            (item,),
        ).fetchall()
    texts = [
        (origin, cipher.decrypt_bytes(text, table="content_chunks", row_id=chunk_id, field="text"))
        for chunk_id, origin, text in rows
    ]
    assert texts == [("TITLE", b"wrong 0")]


# --- T12: all or nothing ---


def test_an_unknown_foreign_or_web_item_stops_the_job(api, archive):
    items = archive["wrong"][1]
    (web,) = upload(api, "alice", ["a page"])
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE content_items SET platform = 'WEB', content_type = 'ARTICLE' WHERE id = %s",
            (web,),
        )
    before = described(api, "alice"), chunked(api, "alice"), described(api, "bob")
    for other in (uuid.uuid4(), archive["bob"][1][0], web):
        with pytest.raises(RepairError, match="1 of 2 items") as error:
            run(api, "alice", [items[0], other])
        assert str(other) not in str(error.value)
    assert (described(api, "alice"), chunked(api, "alice"), described(api, "bob")) == before


# --- T11, T13: the command ---


@pytest.fixture
def command(api, monkeypatch):
    url = make_conninfo(api.pg.url, options=f"-c search_path={api.pg.schema}")
    monkeypatch.setenv("DATABASE_URL", url)

    def call(name, items, *args):
        value = {"userId": str(user_id(api, name)), "itemIds": [str(i) for i in items]}
        monkeypatch.setenv(ITEMS_VARIABLE, json.dumps(value))
        return clear_descriptions.main(list(args))

    return call


def test_without_apply_it_only_counts(api, archive, command, capsys):
    tables = ("content_items", "content_chunks", "topics", "summaries")
    everything = described(api, "alice")
    before = {t: snapshot(api, t, "alice") for t in tables}
    assert command("alice", archive["wrong"][1][:2]) == 0
    assert capsys.readouterr().out == ("items=2 with_description=2 topics=1 cleared=0 (dry run)\n")
    assert {t: snapshot(api, t, "alice") for t in tables} == before
    assert described(api, "alice") == everything


def test_apply_clears_and_prints_counts_only(api, archive, command, capsys):
    items = archive["wrong"][1][:2]
    assert command("alice", items, "--apply") == 0
    captured = capsys.readouterr()
    assert captured.out == "items=2 with_description=2 topics=1 cleared=2\n"
    assert captured.err == ""
    assert not described(api, "alice") & set(items)


def test_a_refused_run_prints_no_id(api, archive, command, capsys):
    foreign = archive["bob"][1][0]
    assert command("alice", [foreign], "--apply") == 1
    captured = capsys.readouterr()
    assert captured.out == ""
    assert "nothing was changed" in captured.err and str(foreign) not in captured.err


@pytest.mark.parametrize(
    "value",
    [
        "not json secret-canary",
        "[]",
        "{}",
        '{"userId": "secret-canary", "itemIds": []}',
        '{"userId": "00000000-0000-0000-0000-000000000001", "itemIds": "secret-canary"}',
        '{"userId": "00000000-0000-0000-0000-000000000001", "itemIds": ["secret-canary"]}',
        '{"userId": "00000000-0000-0000-0000-000000000001", "itemIds": [1]}',
        '{"userId": "00000000-0000-0000-0000-000000000001", "itemIds": []}',
    ],
)
def test_a_bad_value_is_refused_without_repeating_it(value):
    with pytest.raises(RepairError) as error:
        parse(value)
    assert "secret-canary" not in str(error.value)


def test_unknown_arguments_and_missing_settings_are_refused(monkeypatch):
    monkeypatch.delenv(ITEMS_VARIABLE, raising=False)
    assert clear_descriptions.main([]) == 2
    assert clear_descriptions.main(["--aply"]) == 2
