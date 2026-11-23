"""The local job runner and queue configuration, without a database (BAC-45 R-21)."""

import logging
import uuid

import pytest

from app import config
from app.jobs.embed_item import Outcome
from app.jobs.queue import LocalJobQueue, NoJobQueue

USER, ITEM = uuid.uuid4(), uuid.uuid4()


def runner(outcomes: list[Outcome]):
    calls: list[tuple] = []

    def run_embed(user_id, item_id):
        calls.append((user_id, item_id))
        return outcomes.pop(0)

    return run_embed, calls


def test_enqueue_runs_the_job_on_the_worker_thread():
    run_embed, calls = runner([Outcome.DONE])
    local = LocalJobQueue(run_embed, backoff=0)
    local.start()
    try:
        local.enqueue_embed(USER, ITEM)
        local.drain()
    finally:
        local.stop()
    assert calls == [(USER, ITEM)]


def test_retry_is_repeated_at_most_three_times():
    run_embed, calls = runner([Outcome.RETRY] * 5)
    local = LocalJobQueue(run_embed, backoff=0)
    local.start()
    try:
        local.enqueue_embed(USER, ITEM)
        local.drain()
    finally:
        local.stop()
    assert len(calls) == 4  # the first run and 3 retries


def test_retry_stops_once_the_job_is_done():
    run_embed, calls = runner([Outcome.RETRY, Outcome.DONE, Outcome.RETRY])
    local = LocalJobQueue(run_embed, backoff=0)
    local.start()
    try:
        local.enqueue_embed(USER, ITEM)
        local.drain()
    finally:
        local.stop()
    assert len(calls) == 2


def test_a_crashing_task_does_not_stop_the_worker(caplog):
    caplog.set_level(logging.DEBUG)
    run_embed, calls = runner([Outcome.DONE])
    local = LocalJobQueue(run_embed, backoff=0)
    local.start()
    try:
        local.call(lambda: (_ for _ in ()).throw(ValueError("Zanzibar marmalade")))
        local.enqueue_embed(USER, ITEM)
        local.drain()
    finally:
        local.stop()
    assert calls == [(USER, ITEM)]
    assert "reason=ValueError" in caplog.text and "Zanzibar" not in caplog.text


def test_no_job_queue_drops_with_a_warning_and_no_ids(caplog):
    caplog.set_level(logging.DEBUG)
    NoJobQueue().enqueue_embed(USER, ITEM)
    assert "no_job_runner" in caplog.text
    assert str(USER) not in caplog.text and str(ITEM) not in caplog.text


@pytest.mark.parametrize(
    ("value", "kind"), [(None, "local"), ("local", "local"), ("cloudtasks", "cloudtasks")]
)
def test_job_queue_kind(monkeypatch, value, kind):
    if value is None:
        monkeypatch.delenv("TOPICTRAIL_JOB_QUEUE", raising=False)
    else:
        monkeypatch.setenv("TOPICTRAIL_JOB_QUEUE", value)
    assert config.job_queue_kind() == kind


def test_unknown_job_queue_kind_stops_start_up(monkeypatch):
    monkeypatch.setenv("TOPICTRAIL_JOB_QUEUE", "celery")
    with pytest.raises(ValueError):
        config.job_queue_kind()


def test_api_without_database_starts_with_no_runner(monkeypatch):
    """Start-up without a database works and runs no jobs; `/health` never loads the model
    (R-23)."""
    from fastapi.testclient import TestClient

    from app.jobs import runtime
    from app.main import app

    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("TOPICTRAIL_JOB_QUEUE", raising=False)
    loads: list[int] = []
    monkeypatch.setattr(runtime, "_embedder", lambda: loads.append(1))
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        assert isinstance(runtime.get_queue(), NoJobQueue)
    assert loads == []
