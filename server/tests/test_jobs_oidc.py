"""BAC-45 step 7: the Cloud Tasks adapter, the OIDC check and `/internal/jobs/*`
(R-10, R-12, R-17, R-21, R-22). No database, no network: fakes stand in for Google."""

import base64
import json
import uuid

import pytest
from fastapi.testclient import TestClient

from app.jobs import oidc, routes, runtime
from app.jobs.cloud_tasks import CloudTasksError, CloudTasksJobQueue, CloudTasksSettings
from app.jobs.embed_item import Outcome

WORKER = "https://api-test.example.run.app"
ACCOUNT = "tasks@topictrail-test.iam.gserviceaccount.com"
QUEUE = "projects/topictrail-test/locations/europe-west1/queues/embeddings"
USER, ITEM = uuid.uuid4(), uuid.uuid4()


def claims(**changes) -> dict:
    return {
        "iss": "https://accounts.google.com",
        "aud": WORKER,
        "email": ACCOUNT,
        "email_verified": True,
        **changes,
    }


# --- oidc.check ---


def accept(**changes):
    return lambda token: claims(**changes)


def reject(token):
    raise ValueError("bad signature")


@pytest.mark.parametrize(
    ("authorization", "verify", "error"),
    [
        (None, accept(), oidc.Unauthenticated),
        ("Basic abc", accept(), oidc.Unauthenticated),
        ("Bearer ", accept(), oidc.Unauthenticated),
        ("Bearer t", reject, oidc.Unauthenticated),
        ("Bearer t", accept(iss="https://evil.example"), oidc.Unauthenticated),
        ("Bearer t", accept(aud="https://other.run.app"), oidc.Forbidden),
        ("Bearer t", accept(email="someone@example.test"), oidc.Forbidden),
        ("Bearer t", accept(email_verified=False), oidc.Forbidden),
    ],
)
def test_check_refuses(authorization, verify, error):
    with pytest.raises(error):
        oidc.check(authorization, audience=WORKER, service_account=ACCOUNT, verify_signature=verify)


def test_check_accepts_our_tasks_account():
    oidc.check("Bearer t", audience=WORKER, service_account=ACCOUNT, verify_signature=accept())


# --- Settings and the adapter ---


def cloud_env(monkeypatch, **overrides):
    values = {
        "TOPICTRAIL_JOB_QUEUE": "cloudtasks",
        "TOPICTRAIL_TASKS_QUEUE": QUEUE,
        "TOPICTRAIL_WORKER_URL": WORKER + "/",
        "TOPICTRAIL_TASKS_SERVICE_ACCOUNT": ACCOUNT,
        **overrides,
    }
    monkeypatch.delenv("TOPICTRAIL_TASKS_AUDIENCE", raising=False)
    for name, value in values.items():
        if value is None:
            monkeypatch.delenv(name, raising=False)
        else:
            monkeypatch.setenv(name, value)


def test_settings_from_env(monkeypatch):
    cloud_env(monkeypatch)
    s = CloudTasksSettings.from_env()
    assert (s.queue, s.worker_url, s.service_account, s.audience) == (
        QUEUE,
        WORKER,
        ACCOUNT,
        WORKER,
    )


@pytest.mark.parametrize(
    "overrides",
    [
        {"TOPICTRAIL_WORKER_URL": None},
        {"TOPICTRAIL_TASKS_SERVICE_ACCOUNT": ""},
        {"TOPICTRAIL_TASKS_QUEUE": None},
        {"TOPICTRAIL_WORKER_URL": "http://api.example"},
    ],
)
def test_incomplete_settings_stop_start_up(monkeypatch, overrides):
    cloud_env(monkeypatch, **overrides)
    with pytest.raises(ValueError):
        CloudTasksSettings.from_env()
    with pytest.raises(ValueError), TestClient(_app()):
        pass


def test_task_carries_only_the_two_ids(monkeypatch):
    cloud_env(monkeypatch)
    sent = []
    queue = CloudTasksJobQueue(
        CloudTasksSettings.from_env(), lambda url, body: sent.append((url, body)) or 200
    )
    queue.enqueue_embed(USER, ITEM)

    ((url, body),) = sent
    assert url == f"https://cloudtasks.googleapis.com/v2/{QUEUE}/tasks"
    assert set(body) == {"task"} and set(body["task"]) == {"httpRequest"}  # no task name
    request = body["task"]["httpRequest"]
    assert request["url"] == WORKER + "/internal/jobs/embed-item"
    assert request["httpMethod"] == "POST"
    assert request["oidcToken"] == {"serviceAccountEmail": ACCOUNT, "audience": WORKER}
    payload = json.loads(base64.b64decode(request["body"]))
    assert payload == {"userId": str(USER), "contentItemId": str(ITEM)}


def test_refused_task_raises_without_ids(monkeypatch):
    cloud_env(monkeypatch)
    queue = CloudTasksJobQueue(CloudTasksSettings.from_env(), lambda url, body: 403)
    with pytest.raises(CloudTasksError) as err:
        queue.enqueue_embed(USER, ITEM)
    assert str(USER) not in str(err.value) and str(ITEM) not in str(err.value)


# --- The internal routes ---


def _app():
    from app.main import create_app

    return create_app()


@pytest.fixture
def internal(monkeypatch):
    """The app in Cloud Tasks mode; tokens are names: `good`, `other-aud`, `other-email`."""
    cloud_env(monkeypatch)
    monkeypatch.delenv("DATABASE_URL", raising=False)
    tokens = {"good": claims(), "other-aud": claims(aud="x"), "other-email": claims(email="x")}

    def verify(token):
        return tokens[token]

    ran: list[tuple] = []
    outcome = {"value": Outcome.DONE}

    def run_embed(user_id, item_id):
        ran.append((user_id, item_id))
        return outcome["value"]

    def run_regroup(user_id):
        ran.append((user_id,))
        return outcome["value"]

    monkeypatch.setattr(runtime, "run_embed", run_embed)
    monkeypatch.setattr(runtime, "run_regroup", run_regroup)
    monkeypatch.setattr(runtime, "run_sweep", lambda: 7)
    app = _app()
    app.dependency_overrides[routes.get_verifier] = lambda: verify
    with TestClient(app) as client:
        client.ran = ran
        client.outcome = outcome
        yield client


def post(client, path="/internal/jobs/embed-item", token="good", body=None):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    if body is None:
        body = {"userId": str(USER), "contentItemId": str(ITEM)}
    return client.post(path, headers=headers, json=body)


def test_routes_do_not_exist_in_local_mode(monkeypatch):
    monkeypatch.setenv("TOPICTRAIL_JOB_QUEUE", "local")
    monkeypatch.delenv("DATABASE_URL", raising=False)
    with TestClient(_app()) as client:
        assert post(client).status_code == 404
        assert post(client, "/internal/jobs/sweep-embeddings").status_code == 404


def test_done_is_204_and_retry_is_503(internal):
    assert post(internal).status_code == 204
    internal.outcome["value"] = Outcome.RETRY
    assert post(internal).status_code == 503
    assert internal.ran == [(USER, ITEM), (USER, ITEM)]


@pytest.mark.parametrize(
    ("token", "status"), [(None, 401), ("other-aud", 403), ("other-email", 403)]
)
def test_callers_other_than_cloud_tasks_are_refused(internal, token, status):
    for path in (
        "/internal/jobs/embed-item",
        "/internal/jobs/sweep-embeddings",
        "/internal/jobs/regroup-topics",
    ):
        assert post(internal, path, token=token).status_code == status
    assert internal.ran == []


def test_invalid_token_is_401(internal):
    response = post(internal, token="unknown")  # the fake verifier raises KeyError
    assert response.status_code == 401
    assert internal.ran == []


@pytest.mark.parametrize(
    "body",
    [
        {"userId": str(USER), "contentItemId": str(ITEM), "title": "Zanzibar marmalade"},
        {"userId": "Zanzibar-marmalade", "contentItemId": str(ITEM)},
        {"userId": str(USER)},
    ],
)
def test_bad_body_is_422_without_echo(internal, body):
    response = post(internal, body=body)
    assert response.status_code == 422
    assert "Zanzibar" not in response.text
    assert internal.ran == []


def test_sweep_endpoint_reports_how_many_were_queued(internal):
    response = post(internal, "/internal/jobs/sweep-embeddings", body={})
    assert response.status_code == 200 and response.json() == {"queued": 7}


def test_internal_routes_are_not_in_the_public_schema(internal):
    assert not [p for p in internal.app.openapi()["paths"] if p.startswith("/internal")]


# --- BAC-57: regroup tasks (R-13, R-20a) ---


def test_regroup_task_is_named_per_bucket_scheduled_and_carries_the_user_only(monkeypatch):
    cloud_env(monkeypatch)
    sent = []
    queue = CloudTasksJobQueue(
        CloudTasksSettings.from_env(),
        lambda url, body: sent.append((url, body)) or 200,
        regroup_delay=60,
        clock=lambda: 1_800_000_030.0,  # 30 s into bucket 30 000 000
    )
    queue.enqueue_regroup(USER)
    ((url, body),) = sent
    task = body["task"]
    assert task["name"] == f"{QUEUE}/tasks/regroup-{USER}-30000000"
    assert task["scheduleTime"] == "2027-01-15T08:01:30Z"  # now + 60 s
    assert task["dispatchDeadline"] == "300s"  # R-20a
    request = task["httpRequest"]
    assert request["url"] == WORKER + "/internal/jobs/regroup-topics"
    assert json.loads(base64.b64decode(request["body"])) == {"userId": str(USER)}


def test_a_regroup_already_queued_in_this_bucket_counts_as_queued(monkeypatch):
    cloud_env(monkeypatch)
    queue = CloudTasksJobQueue(CloudTasksSettings.from_env(), lambda url, body: 409)
    queue.enqueue_regroup(USER)  # no error
    refused = CloudTasksJobQueue(CloudTasksSettings.from_env(), lambda url, body: 500)
    with pytest.raises(CloudTasksError):
        refused.enqueue_regroup(USER)


def test_regroup_route_done_is_204_and_retry_is_503(internal):
    body = {"userId": str(USER)}
    assert post(internal, "/internal/jobs/regroup-topics", body=body).status_code == 204
    internal.outcome["value"] = Outcome.RETRY
    assert post(internal, "/internal/jobs/regroup-topics", body=body).status_code == 503
    assert internal.ran == [(USER,), (USER,)]
    extra = {"userId": str(USER), "title": "x"}
    assert post(internal, "/internal/jobs/regroup-topics", body=extra).status_code == 422
