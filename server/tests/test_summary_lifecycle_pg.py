"""BAC-58 plan step 7: deletion, regrouping, the sweep and the export (R-11, R-12, R-14,
R-15; BAC-17 R-14a). Synthetic data only; skipped without BAC28_TEST_DATABASE_URL."""

import json
import types
from datetime import timedelta

import pytest
from summary_support import marker, run_job, stored
from topics_support import MODEL_VERSION, cluster_vectors, seed, store_chunks, upload, user_id

from app import config
from app.jobs import runtime, sweep
from app.jobs.embed_item import Outcome
from app.summary import endpoint


@pytest.fixture
def jobs(api, monkeypatch):
    """The real runtime functions, on the test schema and the recording queue."""
    monkeypatch.setenv("TOPICTRAIL_SUMMARIES_ENABLED", "true")
    monkeypatch.setenv("TOPICTRAIL_SUMMARY_ALLOWLIST", "ann")
    monkeypatch.setenv("TOPICTRAIL_TOPIC_ALGORITHM", "kmeans")
    monkeypatch.setattr(runtime, "_pool", lambda: types.SimpleNamespace(connection=api.pg.connect))
    monkeypatch.setattr(runtime, "_queue", api.queue)
    monkeypatch.setattr(runtime, "MODEL_VERSION", MODEL_VERSION)
    monkeypatch.setattr(config, "get_kek", lambda: api.kek)
    return runtime


def topics_of(api, name):
    """{topic id: set of member ids}."""
    with api.pg.connect() as conn:
        rows = conn.execute(
            "SELECT topic_id, content_item_id FROM topic_memberships WHERE user_id = %s",
            (user_id(api, name),),
        ).fetchall()
    found: dict = {}
    for topic_id, item_id in rows:
        found.setdefault(topic_id, set()).add(item_id)
    return found


def summarized(api, jobs, name="ann", model=None):
    """Seed three clusters of 10, regroup, and build the summary of one topic."""
    seeded = seed(api, name)
    assert jobs.run_regroup(user_id(api, name)) is Outcome.DONE
    topic_id, members = next(iter(topics_of(api, name).items()))
    with api.pg.connect() as conn:
        conn.execute("UPDATE topics SET summary_requested_at = now() WHERE id = %s", (topic_id,))
    assert run_job(api, name, topic_id, model or endpoint.FakeModel()) is Outcome.DONE
    assert stored(api, name, topic_id) is not None
    api.queue.summaries.clear()
    return topic_id, members, seeded


def auth(name):
    return {"Authorization": f"Bearer {name}"}


def has_summary(api, name, topic_id):
    found = {t["id"]: t for t in api.get("/v1/topics", headers=auth(name)).json()["topics"]}
    return found.get(str(topic_id), {}).get("hasSummary")


def test_deleting_a_cited_item_deletes_the_summary_in_the_same_transaction(api, jobs):
    topic_id, members, _ = summarized(api, jobs)
    item = sorted(members)[0]
    assert api.delete(f"/v1/items/{item}", headers=auth("ann")).status_code == 204
    assert stored(api, "ann", topic_id) is None
    assert marker(api, "ann", topic_id) is not None
    assert has_summary(api, "ann", topic_id) is False
    assert api.get(f"/v1/topics/{topic_id}/summary", headers=auth("ann")).status_code == 404
    assert api.queue.summaries == []  # the delete queues the regroup, not the summary


def test_deleting_an_uncited_member_deletes_the_summary_too(api, jobs):
    only_s1 = json.dumps(
        {
            "overview": "What the saved sources cover.",
            "sections": [
                {
                    "heading": f"Group {n}",
                    "body": "A preview.",
                    "detail": "More detail.",
                    "sources": [{"ref": "S1", "at": None}],
                }
                for n in (1, 2)
            ],
        }
    )
    topic_id, members, _ = summarized(api, jobs, model=endpoint.FakeModel(replies=[only_s1]))
    cited = {row[0] for row in stored(api, "ann", topic_id)["sources"]}
    uncited = sorted(members - cited)[0]
    response = api.post("/v1/items/delete", headers=auth("ann"), json={"ids": [str(uncited)]})
    assert response.status_code == 200, response.text
    assert stored(api, "ann", topic_id) is None


def test_clear_all_data_deletes_every_summary(api, jobs):
    summarized(api, jobs)
    response = api.post("/v1/items/delete", headers=auth("ann"), json={"all": True})
    assert response.status_code == 200, response.text
    with api.pg.connect() as conn:
        assert conn.execute("SELECT count(*) FROM summaries").fetchone()[0] == 0


def test_after_the_regroup_the_rebuild_is_queued_for_an_allowed_user_only(api, jobs, monkeypatch):
    topic_id, members, _ = summarized(api, jobs)
    api.delete(f"/v1/items/{sorted(members)[0]}", headers=auth("ann"))
    owner = user_id(api, "ann")
    assert jobs.run_regroup(owner) is Outcome.DONE
    kept = [t for t, m in topics_of(api, "ann").items() if m == members - {sorted(members)[0]}]
    assert kept == [topic_id]  # the topic kept its ID
    assert api.queue.summaries == [(owner, topic_id)]
    assert run_job(api, "ann", topic_id, endpoint.FakeModel()) is Outcome.DONE
    assert stored(api, "ann", topic_id) is not None and marker(api, "ann", topic_id) is None

    api.queue.summaries.clear()
    monkeypatch.setenv("TOPICTRAIL_SUMMARY_ALLOWLIST", "someone-else")
    api.delete(f"/v1/items/{sorted(members)[1]}", headers=auth("ann"))
    assert jobs.run_regroup(owner) is Outcome.DONE
    assert api.queue.summaries == []


def test_regroup_gaining_keeps_a_stale_summary_and_losing_deletes_it(api, jobs):
    topic_id, members, seeded = summarized(api, jobs)
    label = next(lab for item, lab in seeded if item in members)
    new = upload(api, "ann", ["one more item of the same group"])
    store_chunks(api, "ann", new, cluster_vectors([label], seed=9))
    owner = user_id(api, "ann")
    assert jobs.run_regroup(owner) is Outcome.DONE
    assert topics_of(api, "ann")[topic_id] == members | set(new)
    found = stored(api, "ann", topic_id)
    assert found is not None and found["is_stale"] is True
    assert marker(api, "ann", topic_id) is None and api.queue.summaries == []

    moved = sorted(members)[0]
    other = (label + 1) % 3
    store_chunks(api, "ann", [moved], cluster_vectors([other], seed=11))
    assert jobs.run_regroup(owner) is Outcome.DONE
    assert moved not in topics_of(api, "ann")[topic_id]
    assert stored(api, "ann", topic_id) is None
    assert marker(api, "ann", topic_id) is not None
    assert api.queue.summaries == [(owner, topic_id)]


def test_the_sweep_queues_lost_requests_of_allowed_users_only(api, jobs):
    topic_id, _, _ = summarized(api, jobs)
    summarized(api, jobs, name="bob")
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE topics SET summary_requested_at = now() - %s", (timedelta(minutes=31),)
        )
        stale_one = conn.execute(
            "SELECT id FROM topics WHERE user_id = %s AND id <> %s LIMIT 1",
            (user_id(api, "ann"), topic_id),
        ).fetchone()[0]
        conn.execute("UPDATE topics SET is_stale = true WHERE id = %s", (stale_one,))
    queued = sweep.run(
        api.pg.connect, api.queue, MODEL_VERSION, summaries_allowed=config.summaries_allowed
    )
    owner = user_id(api, "ann")
    found = set(api.queue.summaries)
    assert (owner, topic_id) in found and (owner, stale_one) not in found
    assert all(user == owner for user, _ in found)  # bob isn't on the list
    assert queued >= len(found)
    assert marker(api, "ann", topic_id) is not None  # reset, not cleared
    api.queue.summaries.clear()
    sweep.run(api.pg.connect, api.queue, MODEL_VERSION, summaries_allowed=config.summaries_allowed)
    assert api.queue.summaries == []  # just reset: not queued again at once


def test_the_export_lists_summaries_with_their_detail(api, jobs):
    topic_id, _, _ = summarized(api, jobs)
    body = api.get("/v1/export", headers=auth("ann")).json()
    assert [s["topicId"] for s in body["summaries"]] == [str(topic_id)]
    summary = body["summaries"][0]
    assert body["formatVersion"] == 1
    detail = stored(api, "ann", topic_id)["sections"]["sections"]
    assert [s["detail"] for s in summary["sections"]] == [s["detail"] for s in detail]
    assert [s["body"] for s in summary["sections"]] == [s["body"] for s in detail]
    assert summary["sources"] and summary["sources"][0]["sourceUrl"].startswith("https://")


def test_a_topic_without_a_summary_gets_no_request_when_it_loses_a_member(api, jobs):
    """R-11: no model call that nobody asked for."""
    seed(api, "ann")
    owner = user_id(api, "ann")
    assert jobs.run_regroup(owner) is Outcome.DONE
    topic_id, members = next(iter(topics_of(api, "ann").items()))
    assert api.delete(f"/v1/items/{sorted(members)[0]}", headers=auth("ann")).status_code == 204
    assert marker(api, "ann", topic_id) is None
    assert jobs.run_regroup(owner) is Outcome.DONE
    assert all(marker(api, "ann", t) is None for t in topics_of(api, "ann"))
    assert api.queue.summaries == []


def test_nothing_is_queued_for_an_account_marked_for_deletion(api, jobs):
    """R-5.1, R-11, R-12."""
    topic_id, members, _ = summarized(api, jobs)
    owner = user_id(api, "ann")
    api.delete(f"/v1/items/{sorted(members)[0]}", headers=auth("ann"))
    with api.pg.connect() as conn:
        conn.execute("UPDATE users SET deletion_requested_at = now() WHERE id = %s", (owner,))
    assert jobs.run_regroup(owner) is Outcome.DONE
    assert api.queue.summaries == []
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE topics SET summary_requested_at = now() - %s WHERE user_id = %s",
            (timedelta(minutes=31), owner),
        )
    sweep.run(api.pg.connect, api.queue, MODEL_VERSION, summaries_allowed=config.summaries_allowed)
    assert api.queue.summaries == []


def test_a_delete_during_a_failing_job_keeps_its_rebuild(api, jobs):
    """R-5.8, R-11: the delete gives the marker a new value, so the failing job's
    compare-and-clear leaves it, and the rebuild still happens."""
    topic_id, members, _ = summarized(api, jobs)
    with api.pg.connect() as conn:
        conn.execute("UPDATE topics SET summary_requested_at = now() WHERE id = %s", (topic_id,))

    def delete_member(_call):
        if len(model.calls) == 1:
            item = sorted(members)[0]
            assert api.delete(f"/v1/items/{item}", headers=auth("ann")).status_code == 204

    model = endpoint.FakeModel(replies=["not json", "not json"], during=delete_member)
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert stored(api, "ann", topic_id) is None
    assert marker(api, "ann", topic_id) is not None
