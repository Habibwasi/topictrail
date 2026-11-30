"""BAC-58 plan step 5: the `summarize_topic` job against real PostgreSQL, with `FakeModel`.

R-5, R-6, R-19, R-20 and BAC-17 R-1, R-16, R-17. Skipped without BAC28_TEST_DATABASE_URL.
"""

import json
import logging
import threading
import uuid

import pytest
from summary_support import TOPIC_NAME, make_topic, marker, run_job, stored
from topics_support import user_id

from app.jobs import summarize_topic
from app.jobs.embed_item import Outcome
from app.repo import topics as topics_repo
from app.summary import endpoint, limits, mock_output, prompt

CANARY = "zqxcanary"
TITLES = [f"{CANARY} Rust ownership explained {n}" for n in range(3)]
DESCRIPTIONS = [
    "How the borrow checker tracks moves.\n03:15 Borrow checker",
    "Lifetimes and references in Rust programs.",
    None,
]


@pytest.fixture(autouse=True)
def no_content_in_logs(caplog):
    """BAC-17 R-17: no title, description, topic name, prompt, output or token in logs."""
    caplog.set_level(logging.DEBUG, logger="topictrail")
    yield
    text = caplog.text
    for secret in (CANARY, "borrow checker", TOPIC_NAME, "Mock section", "You write study"):
        assert secret.lower() not in text.lower()


def test_a_topic_is_summarized_stored_encrypted_and_the_marker_cleared(api):
    topic_id, items = make_topic(api, "ann", TITLES, DESCRIPTIONS)
    model = endpoint.FakeModel()
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert len(model.calls) == 1
    found = stored(api, "ann", topic_id)
    assert found["overview"] == mock_output.OVERVIEW
    assert found["model_version"] == f"{model.name}+p{prompt.PROMPT_VERSION}"
    assert [s[0] for s in found["sources"]] == items  # S order = score order
    assert found["sections"]["omittedItemCount"] == 0
    for raw in found["raw"]:
        assert b"Mock" not in raw and b"overview" not in raw  # sealed, not plaintext
    assert marker(api, "ann", topic_id) is None


def test_the_request_holds_titles_and_descriptions_and_nothing_else(api):
    """BAC-30 notice, BAC-17 R-1, BAC-58 R-20: the payload sent to Hugging Face."""
    topic_id, items = make_topic(api, "ann", TITLES, DESCRIPTIONS)
    model = endpoint.FakeModel()
    run_job(api, "ann", topic_id, model)
    owner = user_id(api, "ann")
    with api.pg.connect() as conn:
        client_ids = [
            str(r[0])
            for r in conn.execute(
                "SELECT client_item_id FROM content_items WHERE user_id = %s", (owner,)
            )
        ]
    body = model.calls[0].text()
    assert set(model.calls[0].body) == {
        "model",
        "messages",
        "response_format",
        "temperature",
        "max_tokens",
    }
    for title in TITLES:
        assert body.count(title) == 1
    for description in DESCRIPTIONS[:2]:
        assert json.dumps(description)[1:-1] in body
    assert TOPIC_NAME in body
    forbidden = [str(owner), str(topic_id), *map(str, items), *client_ids]
    forbidden += ["youtube.com", "watch?v=", "http", "@example.test", "WATCH_RATIO", "0.5", "300"]
    for value in forbidden:
        assert value not in body, value


def test_another_users_items_never_reach_the_request(api):
    """BAC-17 R-16: same topic name, a marker in B's items."""
    a_topic, a_items = make_topic(api, "ann", TITLES)
    make_topic(api, "bob", ["MARKER-B private notes", "MARKER-B second"])
    model = endpoint.FakeModel()
    run_job(api, "ann", a_topic, model)
    assert all("MARKER-B" not in c.text() for c in model.calls)
    assert {s[0] for s in stored(api, "ann", a_topic)["sources"]} <= set(a_items)


def test_danish_topic_asks_for_danish(api):
    titles = ["Hvordan man lærer Rust", "Det er en god video om hvad man skal gøre"]
    topic_id, _ = make_topic(api, "ann", titles, ["Hvad er det, og hvorfor er det vigtigt"] * 2)
    model = endpoint.FakeModel()
    run_job(api, "ann", topic_id, model)
    assert "Danish" in model.calls[0].system


def test_a_stale_topic_waits_without_a_call(api):
    topic_id, _ = make_topic(api, "ann", TITLES)
    with api.pg.connect() as conn:
        conn.execute("UPDATE topics SET is_stale = true WHERE id = %s", (topic_id,))
    model = endpoint.FakeModel()
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert model.calls == [] and marker(api, "ann", topic_id) is not None


def test_a_request_already_answered_makes_no_call(api):
    topic_id, _ = make_topic(api, "ann", TITLES, requested=False)
    model = endpoint.FakeModel()
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert model.calls == [] and stored(api, "ann", topic_id) is None


def test_members_changed_during_the_call_store_nothing(api):
    topic_id, items = make_topic(api, "ann", TITLES)

    def delete_one(_call):
        with api.pg.connect() as conn:
            conn.execute("DELETE FROM topic_memberships WHERE content_item_id = %s", (items[-1],))

    model = endpoint.FakeModel(during=delete_one)
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert stored(api, "ann", topic_id) is None
    assert marker(api, "ann", topic_id) is not None


def test_a_deleted_topic_ends_the_job(api):
    topic_id, _ = make_topic(api, "ann", TITLES)
    with api.pg.connect() as conn:
        conn.execute("DELETE FROM topics WHERE id = %s", (topic_id,))
    model = endpoint.FakeModel()
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert model.calls == []


def test_two_invalid_outputs_fail_and_keep_the_old_summary(api):
    topic_id, _ = make_topic(api, "ann", TITLES)
    run_job(api, "ann", topic_id, endpoint.FakeModel())
    before = stored(api, "ann", topic_id)
    with api.pg.connect() as conn:
        conn.execute("UPDATE topics SET summary_requested_at = now() WHERE id = %s", (topic_id,))
    model = endpoint.FakeModel(replies=["not json", '{"overview": "see https://x.org"}'])
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert len(model.calls) == 2
    assert stored(api, "ann", topic_id)["id"] == before["id"]
    assert marker(api, "ann", topic_id) is None  # a new request may try again


def test_one_invalid_output_is_retried_once(api):
    topic_id, _ = make_topic(api, "ann", TITLES)
    model = endpoint.FakeModel(replies=["not json"])
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert len(model.calls) == 2 and stored(api, "ann", topic_id) is not None


def test_a_waking_endpoint_retries_and_a_rejected_request_fails(api):
    topic_id, _ = make_topic(api, "ann", TITLES)
    model = endpoint.FakeModel(replies=[endpoint.EndpointUnavailable(503, 10)])
    assert run_job(api, "ann", topic_id, model) is Outcome.RETRY
    assert stored(api, "ann", topic_id) is None and marker(api, "ann", topic_id) is not None
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert stored(api, "ann", topic_id) is not None

    other, _ = make_topic(api, "ann", TITLES)
    model = endpoint.FakeModel(replies=[endpoint.EndpointRejected(401, 10)])
    assert run_job(api, "ann", other, model) is Outcome.DONE
    assert stored(api, "ann", other) is None and marker(api, "ann", other) is None


def test_the_time_budget_stops_before_a_call_that_would_not_fit(api, monkeypatch):
    monkeypatch.setattr(limits, "INPUT_BUDGET_TOKENS", 40)  # one item per segment
    topic_id, _ = make_topic(api, "ann", TITLES)
    ticks = iter([0.0, 0.0, 0.0, 200.0, 200.0, 200.0, 200.0])
    model = endpoint.FakeModel()
    outcome = run_job(api, "ann", topic_id, model, clock=lambda: next(ticks, 200.0))
    assert outcome is Outcome.DONE
    assert len(model.calls) == 1  # the second call would pass 270 s
    assert stored(api, "ann", topic_id) is None and marker(api, "ann", topic_id) is None


def test_segmented_topic_makes_an_overview_call(api, monkeypatch):
    monkeypatch.setattr(limits, "INPUT_BUDGET_TOKENS", 40)
    topic_id, items = make_topic(api, "ann", TITLES)
    model = endpoint.FakeModel()
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert len(model.calls) == len(items) + 1
    assert mock_output.is_overview_request(model.calls[-1].system)
    assert "<section>" in model.calls[-1].user
    assert len(stored(api, "ann", topic_id)["sections"]["sections"]) == len(items)


def test_one_summary_at_a_time_per_process(api):
    topic_id, _ = make_topic(api, "ann", TITLES)
    started, release = threading.Event(), threading.Event()

    def hold(_call):
        started.set()
        release.wait(10)

    first = threading.Thread(
        target=run_job, args=(api, "ann", topic_id, endpoint.FakeModel(during=hold))
    )
    first.start()
    assert started.wait(10)
    second = endpoint.FakeModel()
    assert run_job(api, "ann", topic_id, second) is Outcome.RETRY
    assert second.calls == []
    release.set()
    first.join(10)


@pytest.mark.parametrize("allowed", [lambda uid: False, lambda uid: uid == "someone-else"])
def test_a_user_not_allowed_causes_no_call(api, allowed):
    topic_id, _ = make_topic(api, "ann", TITLES)
    model = endpoint.FakeModel()
    assert run_job(api, "ann", topic_id, model, allowed=allowed) is Outcome.DONE
    assert model.calls == [] and marker(api, "ann", topic_id) is None


def test_no_model_configured_causes_nothing(api):
    topic_id, _ = make_topic(api, "ann", TITLES)
    assert run_job(api, "ann", topic_id, None) is Outcome.DONE
    assert stored(api, "ann", topic_id) is None


def test_items_without_embeddings_are_still_summarized(api, monkeypatch):
    monkeypatch.setattr(limits, "INPUT_BUDGET_TOKENS", 40)
    topic_id, items = make_topic(api, "ann", TITLES, embedded=False)
    model = endpoint.FakeModel()
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert {s[0] for s in stored(api, "ann", topic_id)["sources"]} == set(items)


def test_the_log_line(api, caplog):
    topic_id, _ = make_topic(api, "ann", TITLES)
    run_job(api, "ann", topic_id, endpoint.FakeModel())
    line = [r.getMessage() for r in caplog.records if "job=summarize_topic" in r.getMessage()][-1]
    for key in ("outcome=done", "status=200", "elapsed_ms=", "calls=1", "omitted=0"):
        assert key in line
    assert str(topic_id) not in caplog.text and str(uuid.UUID(int=0)) not in caplog.text


def test_unknown_user_ends_quietly(api):
    model = endpoint.FakeModel()
    outcome = summarize_topic.run(
        api.pg.connect,
        api.kek,
        model,
        uuid.uuid4(),
        uuid.uuid4(),
        model_version="x",
        allowed=lambda uid: True,
    )
    assert outcome is Outcome.DONE and model.calls == []


def test_an_account_marked_for_deletion_causes_no_call(api):
    """R-5.1, BAC-42 R-4: a deletion waiting for the reconciler sends nothing anywhere."""
    topic_id, _ = make_topic(api, "ann", TITLES)
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE users SET deletion_requested_at = now() WHERE id = %s", (user_id(api, "ann"),)
        )
    model = endpoint.FakeModel()
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert model.calls == [] and marker(api, "ann", topic_id) is None


def test_a_failing_job_keeps_a_request_made_while_it_ran(api):
    """R-5.8: the job clears only the marker it read; a delete's new request survives."""
    topic_id, _ = make_topic(api, "ann", TITLES)

    def request_again(_call):
        with api.pg.connect() as conn:
            conn.execute(
                "UPDATE topics SET summary_requested_at = clock_timestamp() WHERE id = %s",
                (topic_id,),
            )

    model = endpoint.FakeModel(replies=["not json", "not json"], during=request_again)
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert len(model.calls) == 2 and stored(api, "ann", topic_id) is None
    assert marker(api, "ann", topic_id) is not None


def test_the_read_waits_for_the_topic_lock(api):
    """R-5.2: topic, members and chunks are read under the topic lock, so a delete or a
    regroup can't commit between reading the topic's name and its members."""
    topic_id, _ = make_topic(api, "ann", TITLES)
    model = endpoint.FakeModel()
    result = {}
    with api.pg.connect() as holder, holder.transaction():
        topics_repo.lock_user(holder, user_id(api, "ann"))
        job = threading.Thread(
            target=lambda: result.update(outcome=run_job(api, "ann", topic_id, model))
        )
        job.start()
        with api.pg.connect() as conn:
            for _ in range(200):
                row = conn.execute(
                    "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' "
                    "AND classid = %s AND NOT granted",
                    (topics_repo.LOCK_NAMESPACE,),
                ).fetchone()
                if row[0]:
                    break
                threading.Event().wait(0.05)
            else:
                pytest.fail("the job never waited for the topic lock")
        assert model.calls == []  # nothing read or sent while the lock is held
    job.join(10)
    assert result["outcome"] is Outcome.DONE and stored(api, "ann", topic_id) is not None


def test_a_deletion_marked_during_the_job_stops_the_next_call(api):
    """R-5.1: no call after the mark, even mid-run; nothing is stored."""
    topic_id, _ = make_topic(api, "ann", TITLES)

    def mark(_call):
        with api.pg.connect() as conn:
            conn.execute(
                "UPDATE users SET deletion_requested_at = now() WHERE id = %s",
                (user_id(api, "ann"),),
            )

    model = endpoint.FakeModel(replies=["not json"], during=mark)  # the retry would be call 2
    assert run_job(api, "ann", topic_id, model) is Outcome.DONE
    assert len(model.calls) == 1 and stored(api, "ann", topic_id) is None
