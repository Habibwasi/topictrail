"""BAC-58 plan step 6: the summary routes (R-7 to R-10, R-13). Synthetic data only; skipped
without BAC28_TEST_DATABASE_URL."""

import uuid
from datetime import timedelta
from pathlib import Path

import pytest
import yaml
from jsonschema import Draft202012Validator
from summary_support import make_topic, marker, run_job, stored
from topics_support import auth

from app import rate_limit
from app.summary import endpoint

API = yaml.safe_load(
    (Path(__file__).resolve().parents[2] / "docs/design/api/openapi.yaml").read_text()
)
TITLES = ["Rust ownership explained", "Borrowing in Rust", "Lifetimes in Rust"]


def schema(name):
    return Draft202012Validator(
        {"$ref": f"#/components/schemas/{name}", "components": API["components"]}
    )


@pytest.fixture(autouse=True)
def summaries_on(monkeypatch):
    monkeypatch.setenv("TOPICTRAIL_SUMMARIES_ENABLED", "true")
    monkeypatch.setenv("TOPICTRAIL_SUMMARY_ALLOWLIST", "ann, bob")
    rate_limit.SUMMARY_REQUESTS.reset()
    rate_limit.SUMMARY_EXPANDS.reset()
    yield
    rate_limit.SUMMARY_REQUESTS.reset()
    rate_limit.SUMMARY_EXPANDS.reset()


def url(topic_id, tail=""):
    return f"/v1/topics/{topic_id}/summary{tail}"


def built(api, name="ann", descriptions=None):
    topic_id, items = make_topic(api, name, TITLES, descriptions)
    assert run_job(api, name, topic_id, endpoint.FakeModel()).value == "done"
    return topic_id, items


# --- POST (R-7) ---


def test_two_requests_queue_one_job_and_a_lost_one_is_queued_again(api):
    topic_id, _ = make_topic(api, "ann", TITLES, requested=False)
    for _ in range(2):
        assert api.post(url(topic_id), headers=auth("ann")).status_code == 202
    owner = api.queue.summaries[0][0]
    assert api.queue.summaries == [(owner, topic_id)]
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE topics SET summary_requested_at = summary_requested_at - %s WHERE id = %s",
            (timedelta(minutes=31), topic_id),
        )
    assert api.post(url(topic_id), headers=auth("ann")).status_code == 202
    assert len(api.queue.summaries) == 2


def test_unknown_or_another_users_topic_is_404(api):
    bobs_topic, _ = make_topic(api, "bob", TITLES, requested=False)
    for topic_id in (uuid.uuid4(), bobs_topic):
        response = api.post(url(topic_id), headers=auth("ann"))
        assert response.status_code == 404 and response.json()["code"] == "NOT_FOUND"
    assert api.queue.summaries == []
    assert marker(api, "bob", bobs_topic) is None


def test_a_queue_failure_still_answers_202_and_keeps_the_marker(api):
    topic_id, _ = make_topic(api, "ann", TITLES, requested=False)
    api.queue.error = RuntimeError("down")
    assert api.post(url(topic_id), headers=auth("ann")).status_code == 202
    assert marker(api, "ann", topic_id) is not None


# --- Switch and allow-list (R-8) ---


@pytest.mark.parametrize("setting", ["off", "unlisted"])
def test_refused_before_anything_is_read(api, monkeypatch, setting):
    topic_id, _ = built(api, "carl") if setting == "off" else (uuid.uuid4(), None)
    if setting == "off":
        monkeypatch.setenv("TOPICTRAIL_SUMMARIES_ENABLED", "false")
        monkeypatch.setenv("TOPICTRAIL_SUMMARY_ALLOWLIST", "carl")
    import psycopg

    seen = []
    original = psycopg.Connection.execute

    def spy(self, query, *args, **kwargs):
        seen.append(str(query))
        return original(self, query, *args, **kwargs)

    monkeypatch.setattr(psycopg.Connection, "execute", spy)
    for method, tail in (("get", ""), ("post", ""), ("post", "/expand")):
        response = getattr(api, method)(url(topic_id, tail), headers=auth("carl"))
        assert response.status_code == 403, response.text
        assert response.json()["code"] == "SUMMARIES_DISABLED"
    touched = [q for q in seen if any(t in q for t in ("summar", "topics", "content_items"))]
    assert touched == []
    assert api.queue.summaries == []


# --- Rate limits (R-9) ---


def test_rate_limits(api):
    topic_id, _ = built(api)
    for _ in range(10):
        assert api.post(url(topic_id), headers=auth("ann")).status_code == 202
    over = api.post(url(topic_id), headers=auth("ann"))
    assert over.status_code == 429 and over.json()["code"] == "RATE_LIMITED"
    assert int(over.headers["Retry-After"]) >= 1
    for _ in range(60):
        assert api.post(url(topic_id, "/expand"), headers=auth("ann")).status_code == 200
    over = api.post(url(topic_id, "/expand"), headers=auth("ann"))
    assert over.status_code == 429 and int(over.headers["Retry-After"]) >= 1
    bobs, _ = make_topic(api, "bob", TITLES, requested=False)
    assert api.post(url(bobs), headers=auth("bob")).status_code == 202  # bob is unaffected


# --- GET and expand (R-10) ---


def test_get_matches_the_contract_and_expand_shows_the_detail(api):
    topic_id, items = built(api, descriptions=["01:05 Intro\nmore", None, None])
    before = stored(api, "ann", topic_id)["raw"]
    response = api.get(url(topic_id), headers=auth("ann"))
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    short = response.json()
    schema("Summary").validate(short)
    assert [s["contentItemId"] for s in short["sources"]] == [str(i) for i in items]
    assert short["sources"][0]["title"] == TITLES[0]
    assert short["sources"][0]["sourceUrl"].startswith("https://www.youtube.com/watch?v=")
    source_ids = {s["contentItemId"] for s in short["sources"]}
    for section in short["sections"]:
        assert section["sourceIds"] and set(section["sourceIds"]) <= source_ids
    assert short["omittedItemCount"] == 0 and short["isStale"] is False
    expanded = api.post(url(topic_id, "/expand"), headers=auth("ann")).json()
    schema("Summary").validate(expanded)
    detail = stored(api, "ann", topic_id)["sections"]["sections"]
    assert [s["body"] for s in expanded["sections"]] == [s["detail"] for s in detail]
    assert [s["body"] for s in short["sections"]] == [s["body"] for s in detail]
    assert {k: v for k, v in expanded.items() if k != "sections"} == {
        k: v for k, v in short.items() if k != "sections"
    }
    assert stored(api, "ann", topic_id)["raw"] == before  # nothing stored by expand


def test_no_summary_is_404(api):
    topic_id, _ = make_topic(api, "ann", TITLES, requested=False)
    for method, tail in (("get", ""), ("post", "/expand")):
        response = getattr(api, method)(url(topic_id, tail), headers=auth("ann"))
        assert response.status_code == 404 and response.json()["code"] == "NOT_FOUND"


def test_another_users_summary_is_404(api):
    topic_id, _ = built(api, "bob")
    assert api.get(url(topic_id), headers=auth("ann")).status_code == 404


# --- hasSummary (R-13) ---


def test_topics_say_whether_they_have_a_summary(api):
    with_summary, _ = built(api)
    without, _ = make_topic(api, "ann", ["Sourdough bread", "Baking"], requested=False)
    found = {t["id"]: t for t in api.get("/v1/topics", headers=auth("ann")).json()["topics"]}
    assert found[str(with_summary)]["hasSummary"] is True
    assert found[str(without)]["hasSummary"] is False
    with api.pg.connect() as conn:
        conn.execute("UPDATE summaries SET is_stale = true WHERE topic_id = %s", (with_summary,))
    found = {t["id"]: t for t in api.get("/v1/topics", headers=auth("ann")).json()["topics"]}
    assert found[str(with_summary)]["hasSummary"] is True
    for topic in found.values():
        schema("Topic").validate(topic)
