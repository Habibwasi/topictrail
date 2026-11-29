"""BAC-57 step 5: triggers, debounce, stale marks, deletes and the sweep (R-12, R-13, R-15,
R-19, R-21 to R-21c). Synthetic data only; PostgreSQL tests skip without
BAC28_TEST_DATABASE_URL."""

import time
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
from topics_support import MODEL_VERSION, auth, seed, upload, user_id

from app.embedding.fake import FakeEmbedder
from app.jobs import embed_item, regroup_topics, sweep
from app.jobs.cloud_tasks import CloudTasksJobQueue
from app.jobs.embed_item import Outcome
from app.jobs.queue import JobQueue, LocalJobQueue, NoJobQueue
from app.repo import topics as topics_repo
from app.topics.version import TOPICS_VERSION


def regroup(api, name):
    return regroup_topics.run(
        api.pg.connect, api.kek, user_id(api, name), model_version=MODEL_VERSION, algorithm="kmeans"
    )


def topic_rows(api, name):
    with api.pg.connect() as conn:
        return {
            r[0]: {"name": r[1], "stale": r[2], "since": r[3]}
            for r in conn.execute(
                "SELECT id, name, is_stale, stale_since FROM topics WHERE user_id = %s",
                (user_id(api, name),),
            ).fetchall()
        }


def topic_of(api, item_id):
    with api.pg.connect() as conn:
        row = conn.execute(
            "SELECT topic_id FROM topic_memberships WHERE content_item_id = %s", (item_id,)
        ).fetchone()
    return None if row is None else row[0]


def built_version(api, name):
    with api.pg.connect() as conn:
        return conn.execute(
            "SELECT topics_built_version FROM users WHERE id = %s", (user_id(api, name),)
        ).fetchone()[0]


def grouped(api, name="alice"):
    items = seed(api, name)
    assert regroup(api, name) is Outcome.DONE
    return items


def embed(api, name, item_id, on_stored=None):
    return embed_item.run(
        api.pg.connect,
        api.kek,
        lambda: FakeEmbedder(),
        user_id(api, name),
        item_id,
        on_stored=on_stored,
    )


# --- R-12, R-21: a new embedding ---


def test_storing_chunks_marks_topics_stale_and_queues_one_regroup(api):
    grouped(api)
    (new,) = upload(api, "alice", ["fresh item about rust"])
    assert api.queue.regroups == []  # upload alone queues no regroup
    called = []
    assert embed(api, "alice", new, on_stored=called.append) is Outcome.DONE
    assert called == [user_id(api, "alice")]
    rows = topic_rows(api, "alice")
    assert rows and all(r["stale"] and r["since"] is not None for r in rows.values())
    assert built_version(api, "alice") is None
    called.clear()
    assert embed(api, "alice", new, on_stored=called.append) is Outcome.DONE  # unchanged
    assert called == []


def test_a_queue_failure_after_storing_never_fails_the_embed(api):
    grouped(api)
    (new,) = upload(api, "alice", ["fresh item"])

    def down(_):
        raise RuntimeError("queue down")

    assert embed(api, "alice", new, on_stored=down) is Outcome.DONE
    with api.pg.connect() as conn:
        chunks = conn.execute(
            "SELECT count(*) FROM content_chunks WHERE content_item_id = %s", (new,)
        ).fetchone()[0]
    assert chunks >= 1
    assert all(r["stale"] for r in topic_rows(api, "alice").values())


def test_the_embed_write_waits_for_the_topic_lock_before_locking_the_item(api):
    """R-21 lock order: advisory lock first, then the item row (as deletes do)."""
    grouped(api)
    (new,) = upload(api, "alice", ["fresh item"])
    owner = user_id(api, "alice")
    holder = api.pg.connect()
    holder.autocommit = False
    topics_repo.lock_user(holder, owner)  # a regroup write in progress
    with ThreadPoolExecutor(1) as pool:
        future = pool.submit(embed, api, "alice", new)
        time.sleep(1.0)
        assert not future.done()
        with api.pg.connect() as probe:  # the item row is still free
            probe.execute(
                "SELECT 1 FROM content_items WHERE id = %s FOR UPDATE NOWAIT", (new,)
            ).fetchone()
        holder.rollback()
        assert future.result(timeout=30) is Outcome.DONE
    holder.close()
    assert all(r["stale"] for r in topic_rows(api, "alice").values())
    assert built_version(api, "alice") is None


def test_an_embed_during_a_regroup_keeps_its_stale_marks(api, monkeypatch):
    """R-15, R-21: the regroup sees the changed input under the lock and writes nothing."""
    grouped(api)
    with api.pg.connect() as conn:
        conn.execute("UPDATE topics SET is_stale = true")  # force a regroup to run
    (new,) = upload(api, "alice", ["fresh item"])
    real = regroup_topics._plan

    def plan_then_embed(*args, **kwargs):
        planned = real(*args, **kwargs)
        assert embed(api, "alice", new) is Outcome.DONE
        return planned

    monkeypatch.setattr(regroup_topics, "_plan", plan_then_embed)
    assert regroup(api, "alice") is Outcome.DONE
    assert all(r["stale"] for r in topic_rows(api, "alice").values())
    assert built_version(api, "alice") is None


# --- R-12, R-13: the queues ---


def test_every_queue_can_queue_a_regroup():
    for queue in (JobQueue, NoJobQueue, LocalJobQueue, CloudTasksJobQueue):
        assert callable(getattr(queue, "enqueue_regroup", None)), queue
    NoJobQueue().enqueue_regroup(uuid.uuid4())  # drops it with a warning


def test_local_queue_runs_one_regroup_per_burst_after_the_delay():
    ran = []
    user = uuid.uuid4()
    local = LocalJobQueue(
        lambda u, i: Outcome.DONE,
        run_regroup=lambda u: ran.append((u, time.monotonic())) or Outcome.DONE,
        regroup_delay=0.4,
    )
    local.start()
    try:
        started = time.monotonic()
        for _ in range(5):
            local.enqueue_regroup(user)
        assert local.pending_regroups() == 1
        time.sleep(0.2)
        assert ran == []
        time.sleep(0.5)
        local.drain()
        assert [u for u, _ in ran] == [user]
        assert ran[0][1] - started >= 0.4
        local.enqueue_regroup(user)  # a later trigger gets its own run
        time.sleep(0.6)
        local.drain()
        assert len(ran) == 2
    finally:
        local.stop()


# --- R-21a, R-21b: deletes ---


def test_deleting_a_member_marks_only_its_topic_and_drops_the_name(api):
    items = grouped(api)
    victim = items[0][0]
    hit = topic_of(api, victim)
    before = topic_rows(api, "alice")
    response = api.post("/v1/items/delete", headers=auth("alice"), json={"ids": [str(victim)]})
    assert response.status_code == 200
    after = topic_rows(api, "alice")
    assert after[hit]["stale"] and after[hit]["since"] is not None and after[hit]["name"] is None
    for topic_id, row in after.items():
        if topic_id != hit:
            assert row == before[topic_id]
    assert api.queue.regroups == [user_id(api, "alice")]


def test_a_failed_delete_marks_and_queues_nothing(api):
    grouped(api)
    before = topic_rows(api, "alice")
    missing = uuid.uuid4()
    assert api.delete(f"/v1/items/{missing}", headers=auth("alice")).status_code == 404
    assert topic_rows(api, "alice") == before
    assert api.queue.regroups == []


@pytest.mark.parametrize("how", ["range", "single"])
def test_range_and_single_deletes_mark_the_topic_too(api, how):
    items = grouped(api)
    victim = items[0][0]  # the first upload: captured 2026-10-01 00:00
    hit = topic_of(api, victim)
    if how == "single":
        assert api.delete(f"/v1/items/{victim}", headers=auth("alice")).status_code == 204
    else:
        body = {"from": "2026-10-01T00:00:00Z", "to": "2026-10-01T00:00:30Z"}
        response = api.post("/v1/items/delete", headers=auth("alice"), json=body)
        assert response.json()["deletedCount"] == 1
    row = topic_rows(api, "alice")[hit]
    assert row["stale"] and row["name"] is None
    assert api.queue.regroups == [user_id(api, "alice")]


def test_deleting_an_item_in_no_topic_marks_nothing(api):
    grouped(api)
    (loose,) = upload(api, "alice", ["never embedded"])
    before = topic_rows(api, "alice")
    api.post("/v1/items/delete", headers=auth("alice"), json={"ids": [str(loose)]})
    assert topic_rows(api, "alice") == before


def test_a_lost_regroup_leaves_the_name_erased(api):
    items = grouped(api)
    hit = topic_of(api, items[0][0])
    api.post("/v1/items/delete", headers=auth("alice"), json={"ids": [str(items[0][0])]})
    # No regroup ever runs; the name stays gone however long it takes.
    with api.pg.connect() as conn:
        conn.execute("UPDATE topics SET stale_since = now() - interval '1 day'")
    assert topic_rows(api, "alice")[hit]["name"] is None


def test_clearing_all_data_removes_every_topic(api):
    grouped(api)
    response = api.post("/v1/items/delete", headers=auth("alice"), json={"all": True})
    assert response.status_code == 200
    assert topic_rows(api, "alice") == {}
    assert built_version(api, "alice") is None


def test_deleting_a_whole_topic_leaves_it_empty_until_the_regroup(api):
    items = grouped(api)
    hit = topic_of(api, items[0][0])
    members = [str(i) for i, _ in items if topic_of(api, i) == hit]
    api.post("/v1/items/delete", headers=auth("alice"), json={"ids": members})
    assert hit in topic_rows(api, "alice")  # empty, nameless, stale
    assert regroup(api, "alice") is Outcome.DONE
    assert hit not in topic_rows(api, "alice")


def test_a_delete_during_a_regroup_leaves_no_membership_of_the_deleted_item(api, monkeypatch):
    items = grouped(api)
    with api.pg.connect() as conn:
        conn.execute("UPDATE topics SET is_stale = true")
    victim = items[5][0]
    hit = topic_of(api, victim)
    real = regroup_topics._plan

    def plan_then_delete(*args, **kwargs):
        planned = real(*args, **kwargs)
        body = {"ids": [str(victim)]}
        assert api.post("/v1/items/delete", headers=auth("alice"), json=body).is_success
        return planned

    monkeypatch.setattr(regroup_topics, "_plan", plan_then_delete)
    assert regroup(api, "alice") is Outcome.DONE
    assert topic_of(api, victim) is None
    assert topic_rows(api, "alice")[hit]["stale"]


# --- R-19: the sweep ---


class Recorder:
    def __init__(self):
        self.embeds, self.regroups = [], []

    def enqueue_embed(self, user, item):
        self.embeds.append(user)

    def enqueue_regroup(self, user):
        self.regroups.append(user)


def run_sweep(api):
    queue = Recorder()
    sweep.run(api.pg.connect, queue, MODEL_VERSION)
    return queue.regroups


def test_sweep_queues_users_never_built_or_stale_for_long(api):
    seed(api, "never", per_group=4)  # 12 items, never regrouped
    grouped(api, "stale")
    grouped(api, "fresh")
    grouped(api, "recent")
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE topics SET is_stale = true, stale_since = now() - interval '11 minutes' "
            "WHERE user_id = %s",
            (user_id(api, "stale"),),
        )
        conn.execute(
            "UPDATE topics SET is_stale = true, stale_since = now() WHERE user_id = %s",
            (user_id(api, "recent"),),
        )
    assert sorted(run_sweep(api)) == sorted([user_id(api, "never"), user_id(api, "stale")])


def test_sweep_queues_a_small_archive_with_an_old_stale_topic(api):
    items = grouped(api)
    keep = {i for i, _ in items[:5]}
    gone = [str(i) for i, _ in items if i not in keep]
    api.post("/v1/items/delete", headers=auth("alice"), json={"ids": gone})
    with api.pg.connect() as conn:
        conn.execute("UPDATE topics SET stale_since = now() - interval '11 minutes'")
    assert run_sweep(api) == [user_id(api, "alice")]
    assert regroup(api, "alice") is Outcome.DONE
    assert topic_rows(api, "alice") == {}  # 5 items: below MIN_ITEMS


def test_sweep_leaves_a_skipped_user_alone_until_the_version_changes(api):
    grouped(api)
    owner = user_id(api, "alice")
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE users SET topics_skipped_version = %s, topics_built_version = NULL",
            (TOPICS_VERSION,),
        )
        conn.execute("UPDATE topics SET is_stale = true, stale_since = now() - interval '1 day'")
    assert run_sweep(api) == []
    assert run_sweep(api) == []
    with api.pg.connect() as conn:
        conn.execute("UPDATE users SET topics_skipped_version = 'topics-0'")
    assert run_sweep(api) == [owner]
