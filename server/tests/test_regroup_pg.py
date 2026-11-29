"""BAC-57 step 4: the `regroup_topics` job against real PostgreSQL (synthetic data only).

R-4 to R-6, R-14 to R-18, R-20, R-20a, R-25. Skipped without BAC28_TEST_DATABASE_URL.
k-means is used where the algorithm doesn't matter (fast, deterministic); BERTopic once.
"""

import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

import psycopg
import pytest
from topics_support import MODEL_VERSION, cluster_vectors, seed, store_chunks, upload, user_id

from app.crypto import DecryptionError, open_user
from app.jobs import regroup_topics
from app.jobs.embed_item import Outcome
from app.repo import users as users_repo

CANARY = "zqxcanary "


@pytest.fixture(autouse=True)
def no_content_in_logs(caplog):
    """R-25: no title, name or keyword is ever logged."""
    caplog.set_level(logging.DEBUG)
    yield
    for secret in ("zqxcanary", "rust", "sourdough", "marathon", "borrow"):
        assert secret not in caplog.text.lower()


def regroup(api, name, algorithm="kmeans", **kwargs):
    return regroup_topics.run(
        api.pg.connect,
        api.kek,
        user_id(api, name),
        model_version=MODEL_VERSION,
        algorithm=algorithm,
        **kwargs,
    )


def topics(api, name):
    """[(id, name plaintext, sorted member ids, is_stale, updated_at)] largest first."""
    owner = user_id(api, name)
    with api.pg.connect() as conn:
        user = users_repo.find_by_id(conn, owner)
        cipher = open_user(api.kek, user.id, user.kms_key_name, user.wrapped_data_key)
        rows = conn.execute(
            "SELECT id, name, is_stale, updated_at FROM topics WHERE user_id = %s", (owner,)
        ).fetchall()
        members = conn.execute(
            "SELECT topic_id, content_item_id FROM topic_memberships WHERE user_id = %s",
            (owner,),
        ).fetchall()
    found = []
    for topic_id, sealed, stale, updated in rows:
        plain = cipher.decrypt_str(sealed, table="topics", row_id=topic_id, field="name")
        ids = sorted(i for t, i in members if t == topic_id)
        found.append((topic_id, plain, ids, stale, updated))
    return sorted(found, key=lambda t: (-len(t[2]), t[0]))


def built(api, name):
    with api.pg.connect() as conn:
        return conn.execute(
            "SELECT topics_built_version, topics_skipped_version FROM users WHERE id = %s",
            (user_id(api, name),),
        ).fetchone()


def by_label(items):
    groups = {}
    for item_id, label in items:
        groups.setdefault(label, []).append(item_id)
    return sorted((sorted(g) for g in groups.values()), key=lambda g: g[0])


def test_below_min_items_there_are_no_topics(api):
    items = seed(api, "alice", per_group=3, groups=3)  # 9 items
    assert regroup(api, "alice") is Outcome.DONE
    assert topics(api, "alice") == []
    assert built(api, "alice")[0] is not None  # the run counts as done
    # Existing topics go when the input drops below MIN_ITEMS.
    store_chunks(api, "alice", [items[0][0]], cluster_vectors([1]))
    with api.pg.connect() as conn:
        conn.execute("UPDATE users SET topics_built_version = NULL")
    assert regroup(api, "alice") is Outcome.DONE
    assert topics(api, "alice") == []


def test_thirty_items_give_three_named_encrypted_topics(api):
    items = seed(api, "alice", canary=CANARY)
    assert regroup(api, "alice") is Outcome.DONE
    found = topics(api, "alice")
    assert [t[2] for t in sorted(found, key=lambda t: t[2][0])] == by_label(items)
    names = {t[1] for t in found}
    assert any("rust" in n for n in names) and any("sourdough" in n for n in names)
    assert all(not t[3] for t in found)  # fresh
    with api.pg.connect() as conn:
        raw = conn.execute("SELECT name FROM topics").fetchall()
    assert all(b"rust" not in bytes(r[0]) and b"sourdough" not in bytes(r[0]) for r in raw)
    wrong = found[0]
    with api.pg.connect() as conn:
        user = users_repo.find_by_id(conn, user_id(api, "alice"))
        sealed = conn.execute("SELECT name FROM topics WHERE id = %s", (wrong[0],)).fetchone()[0]
    cipher = open_user(api.kek, user.id, user.kms_key_name, user.wrapped_data_key)
    with pytest.raises(DecryptionError):  # bound to its own row (R-25)
        cipher.decrypt_str(sealed, table="topics", row_id=uuid.uuid4(), field="name")


def test_bertopic_groups_the_same_clusters(api):
    items = seed(api, "alice")
    assert regroup(api, "alice", algorithm="bertopic") is Outcome.DONE
    found = topics(api, "alice")
    assert sorted((t[2] for t in found), key=lambda g: g[0]) == by_label(items)
    with api.pg.connect() as conn:
        assert conn.execute("SELECT DISTINCT algorithm FROM topics").fetchall() == [("bertopic",)]


def test_items_without_current_chunks_are_left_out(api):
    items = seed(api, "alice")
    extra = upload(api, "alice", ["old model item"])
    store_chunks(api, "alice", extra, cluster_vectors([0]), version="older-model")
    regroup(api, "alice")
    members = {i for t in topics(api, "alice") for i in t[2]}
    assert extra[0] not in members and len(members) == len(items)


def test_a_second_run_with_unchanged_input_changes_nothing(api, caplog):
    seed(api, "alice")
    regroup(api, "alice")
    first = topics(api, "alice")
    caplog.clear()
    assert regroup(api, "alice") is Outcome.DONE
    assert "reason=unchanged" in caplog.text
    assert topics(api, "alice") == first  # same IDs, names, members and updated_at


def test_a_topic_keeps_its_id_when_it_gains_an_item(api):
    seed(api, "alice")
    regroup(api, "alice")
    before = {t[0]: set(t[2]) for t in topics(api, "alice")}
    new = upload(api, "alice", ["rust borrow checker again"])
    store_chunks(api, "alice", new, cluster_vectors([0], seed=9))
    with api.pg.connect() as conn:  # what embed_item does (R-21)
        conn.execute("UPDATE users SET topics_built_version = NULL")
    regroup(api, "alice")
    after = {t[0]: set(t[2]) for t in topics(api, "alice")}
    assert set(after) == set(before)
    grown = [tid for tid in after if new[0] in after[tid]]
    assert len(grown) == 1 and after[grown[0]] == before[grown[0]] | {new[0]}


def test_two_runs_at_once_leave_one_set(api):
    seed(api, "alice")
    owner = user_id(api, "alice")
    barrier = threading.Barrier(2)

    def one():
        barrier.wait()
        # Bypass the process lock, as two Cloud Run instances would.
        return regroup_topics._run(
            api.pg.connect,
            api.kek,
            owner,
            MODEL_VERSION,
            "kmeans",
            lambda: regroup_topics.datetime.now(regroup_topics.UTC),
            regroup_topics._Counts(),
        )

    with ThreadPoolExecutor(2) as pool:
        reasons = sorted(f.result() for f in [pool.submit(one), pool.submit(one)])
    assert reasons == ["another_copy", "written"]
    assert len(topics(api, "alice")) == 3


def test_a_second_regroup_in_the_process_answers_retry(api):
    seed(api, "alice", per_group=3)
    assert regroup_topics._PROCESS_LOCK.acquire(blocking=False)
    try:
        assert regroup(api, "alice") is Outcome.RETRY
    finally:
        regroup_topics._PROCESS_LOCK.release()


def test_an_item_deleted_while_clustering_adds_no_membership(api, monkeypatch):
    items = seed(api, "alice")
    victim = items[0][0]
    real = regroup_topics._plan

    def plan_then_delete(*args, **kwargs):
        planned = real(*args, **kwargs)
        with api.pg.connect() as conn:  # bypasses the delete route, so no stale mark
            conn.execute("DELETE FROM content_items WHERE id = %s", (victim,))
        return planned

    monkeypatch.setattr(regroup_topics, "_plan", plan_then_delete)
    assert regroup(api, "alice") is Outcome.DONE
    # The input changed under the lock, so nothing was written; the delete queued its own.
    assert topics(api, "alice") == []
    monkeypatch.setattr(regroup_topics, "_plan", real)
    assert regroup(api, "alice") is Outcome.DONE
    assert victim not in {i for t in topics(api, "alice") for i in t[2]}


def test_membership_insert_skips_a_vanished_item(api):
    """R-18: the write itself never fails on a missing item."""
    from datetime import UTC, datetime

    from app.repo import topics as topics_repo

    items = seed(api, "alice", per_group=4, groups=1)
    owner = user_id(api, "alice")
    gone = uuid.uuid4()
    with api.pg.connect() as conn, conn.transaction():
        topics_repo.lock_user(conn, owner)
        topics_repo.write(
            conn,
            owner,
            [
                topics_repo.NewTopic(
                    uuid.uuid4(), b"sealed", ((items[0][0], 0.9), (gone, 0.8)), False
                )
            ],
            algorithm="kmeans",
            algorithm_version="t",
            built_version="fp",
            now=datetime.now(UTC),
        )
        rows = conn.execute("SELECT content_item_id FROM topic_memberships").fetchall()
    assert rows == [(items[0][0],)]


def test_missing_user_is_done_and_database_down_retries(api):
    assert (
        regroup_topics.run(
            api.pg.connect, api.kek, uuid.uuid4(), model_version=MODEL_VERSION, algorithm="kmeans"
        )
        is Outcome.DONE
    )

    def down():
        raise psycopg.OperationalError("down")

    assert (
        regroup_topics.run(
            down, api.kek, uuid.uuid4(), model_version=MODEL_VERSION, algorithm="kmeans"
        )
        is Outcome.RETRY
    )


def test_destroyed_key_is_done_and_marks_the_user_skipped(api):
    seed(api, "alice", per_group=4)
    with api.pg.connect() as conn:
        key = users_repo.find_by_id(conn, user_id(api, "alice")).kms_key_name
    api.kek.destroy(key)
    assert regroup(api, "alice") is Outcome.DONE
    assert built(api, "alice")[1] == regroup_topics.TOPICS_VERSION


def test_users_are_kept_apart(api):
    seed(api, "alice")
    seed(api, "bob")  # identical titles
    regroup(api, "alice")
    regroup(api, "bob")
    alice_items = {i for t in topics(api, "alice") for i in t[2]}
    bob_items = {i for t in topics(api, "bob") for i in t[2]}
    assert len(alice_items) == len(bob_items) == 30 and not alice_items & bob_items
    with api.pg.connect() as conn:
        mixed = conn.execute(
            "SELECT count(*) FROM topic_memberships m JOIN content_items i "
            "ON i.id = m.content_item_id WHERE i.user_id <> m.user_id"
        ).fetchone()[0]
    assert mixed == 0


def test_user_memberships_survive_a_regroup(api):
    items = seed(api, "alice")
    regroup(api, "alice")
    owner = user_id(api, "alice")
    placed = items[0][0]
    with api.pg.connect() as conn:
        topic_id = conn.execute(
            "SELECT topic_id FROM topic_memberships WHERE content_item_id = %s", (placed,)
        ).fetchone()[0]
        conn.execute(
            "UPDATE topic_memberships SET assigned_by = 'USER' WHERE content_item_id = %s",
            (placed,),
        )
        conn.execute("UPDATE users SET topics_built_version = NULL WHERE id = %s", (owner,))
    regroup(api, "alice")
    with api.pg.connect() as conn:
        row = conn.execute(
            "SELECT topic_id, assigned_by::text FROM topic_memberships WHERE content_item_id = %s",
            (placed,),
        ).fetchone()
    assert row == (topic_id, "USER")


def test_max_items_groups_only_the_most_recent(api, monkeypatch, caplog):
    items = seed(api, "alice")
    monkeypatch.setattr(regroup_topics, "MAX_ITEMS", 20)
    regroup(api, "alice")
    members = {i for t in topics(api, "alice") for i in t[2]}
    assert members == {i for i, _ in items[10:]}  # uploaded last = captured last
    assert "cap_applied=true eligible=30 grouped=20" in caplog.text
