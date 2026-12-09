"""BAC-33 error responses (R-24, R-25, R-26) and request validation (R-11, R-12, R-5, R-9).

No database: the user and connection dependencies are replaced, and every request here is
refused before a service runs.
"""

import logging
import uuid

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import accounts, db, problems
from app.main import app
from app.repo.users import UserRow

MARKER = "MARKER-7f3a"
PROBLEM = "application/problem+json"


@pytest.fixture
def client():
    app.dependency_overrides[accounts.current_user] = lambda: UserRow(uuid.uuid4(), "k", b"w")
    app.dependency_overrides[db.get_conn] = lambda: None
    yield TestClient(app)
    app.dependency_overrides.clear()


def event(**changes):
    return {
        "occurredAt": "2026-10-30T14:05:00Z",
        "metric": "WATCH_RATIO",
        "observedValue": 0.25,
        "thresholdValue": 0.1,
        "ruleVersion": "watch-ratio-v1",
        "watchedSeconds": 150,
        "videoDurationSeconds": 600,
        **changes,
    }


def item(**changes):
    return {
        "clientItemId": str(uuid.uuid4()),
        "archiveGeneration": 0,
        "platform": "YOUTUBE",
        "platformItemId": "dQw4w9WgXcQ",
        "sourceUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "title": "A title",
        "contentType": "VIDEO",
        "capturedAt": "2026-10-30T14:05:00Z",
        "events": [event()],
        **changes,
    }


def assert_problem(response, status: int, code: str) -> dict:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith(PROBLEM)
    body = response.json()
    assert body["code"] == code and body["status"] == status
    return body


def test_missing_token_is_unauthenticated_problem() -> None:
    response = TestClient(app).get("/v1/settings")
    assert_problem(response, 401, "UNAUTHENTICATED")


def test_validation_error_has_location_but_never_the_value(client, caplog) -> None:
    caplog.set_level(logging.DEBUG)
    bad = item(
        title=MARKER * 200,
        sourceUrl=f"https://{MARKER}.example/{MARKER}",
        capturedAt=f"not a time {MARKER}",
    )
    response = client.post("/v1/sync/items", json={"items": [bad]})
    body = assert_problem(response, 422, "VALIDATION_FAILED")
    locations = {e["location"] for e in body["errors"]}
    assert {"body.items[0].title", "body.items[0].capturedAt"} <= locations
    assert MARKER not in response.text
    assert MARKER not in caplog.text


def test_unexpected_error_is_internal_and_logs_no_content(caplog) -> None:
    caplog.set_level(logging.DEBUG)
    broken = FastAPI()
    problems.install(broken)

    @broken.get("/boom")
    def boom():
        raise RuntimeError(f"title was {MARKER}")

    response = TestClient(broken).get("/boom")
    assert_problem(response, 500, "INTERNAL")
    assert MARKER not in response.text
    assert MARKER not in caplog.text
    assert "RuntimeError" in caplog.text


def test_body_over_5_mb_is_refused(client) -> None:
    body = b"x" * (problems.MAX_BODY_BYTES + 1)
    response = client.post(
        "/v1/sync/items", content=body, headers={"content-type": "application/json"}
    )
    assert_problem(response, 413, "PAYLOAD_TOO_LARGE")


def test_chunked_body_over_5_mb_is_refused(client) -> None:
    def chunks():
        for _ in range(6):
            yield b"x" * (1024 * 1024)

    response = client.post(
        "/v1/sync/items", content=chunks(), headers={"content-type": "application/json"}
    )
    assert_problem(response, 413, "PAYLOAD_TOO_LARGE")


@pytest.mark.parametrize(
    ("body", "location"),
    [
        ({"items": []}, "body.items"),
        ({"items": [item()] * 101}, "body.items"),
        ({"items": [item(events=[event()] * 51)]}, "body.items[0].events"),
        ({"items": [item(events=[])]}, "body.items[0].events"),
        ({"items": [item(platformItemId=None)]}, "body.items[0]"),
        ({"items": [item(platformItemId="bad id")]}, "body.items[0].platformItemId"),
        ({"items": [{k: v for k, v in item().items() if k != "platformItemId"}]}, "body.items[0]"),
        ({"items": [item(events=[event(videoDurationSeconds=None)])]}, "body.items[0].events[0]"),
        ({"items": [item(events=[event(observedValue=0.3)])]}, "body.items[0].events[0]"),
        ({"items": [item(sourceUrl="ftp://example.com/x")]}, "body.items[0].sourceUrl"),
        # BAC-88 R-3: the ID must be the address's `v`
        ({"items": [item(platformItemId="otherVideo1")]}, "body.items[0]"),
        (
            {"items": [item(sourceUrl="https://www.youtube.com/shorts/dQw4w9WgXcQ")]},
            "body.items[0]",
        ),
        ({"items": [item(unknown=1)]}, "body.items[0].unknown"),
        ({"items": [item(contentType="PODCAST")]}, "body.items[0].contentType"),
        ({"items": [item(capturedAt="2026-10-30T14:05:00")]}, "body.items[0].capturedAt"),
        ({"items": [item(events=[event(ruleVersion="bad\u0000")])]}, "body.items[0].events[0]"),
    ],
)
def test_invalid_uploads_are_422(client, body: dict, location: str) -> None:
    response = client.post("/v1/sync/items", json=body)
    errors = assert_problem(response, 422, "VALIDATION_FAILED")["errors"]
    assert any(e["location"].startswith(location) for e in errors), errors


def test_watch_ratio_that_matches_is_valid() -> None:
    from app.api.schemas import EngagementEventInput

    EngagementEventInput.model_validate(event(observedValue=150 / 600))
    with pytest.raises(ValueError):
        EngagementEventInput.model_validate(event(observedValue=0.3))


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"archiveGeneration": 9},
        {"engagementThreshold": 1.5},
        {"continuationTimeSec": 3601},
        {"trackingPaused": None},
        {"trackingPaused": "yes"},
        {"excludedSites": ["https://mybank.com/x"]},
        {"foo": 1},
    ],
)
def test_invalid_settings_updates_are_422(client, body: dict) -> None:
    assert_problem(client.patch("/v1/settings", json=body), 422, "VALIDATION_FAILED")


@pytest.mark.parametrize(
    "body",
    [
        {"consentVersion": "2026-10-30", "allowedTypes": []},
        {"consentVersion": "2026-10-30", "allowedTypes": ["VIDEO", "VIDEO"]},
        {"consentVersion": "x" * 51, "allowedTypes": ["VIDEO"]},
        {"allowedTypes": ["VIDEO"]},
    ],
)
def test_invalid_consent_is_422(client, body: dict) -> None:
    assert_problem(client.post("/v1/consent", json=body), 422, "VALIDATION_FAILED")


def test_mismatched_video_id_names_no_value(client, caplog) -> None:
    """BAC-88 R-3, R-7: refused, and neither ID appears in the answer or the log."""
    caplog.set_level(logging.DEBUG)
    bad = item(
        platformItemId="secretVid12", sourceUrl="https://www.youtube.com/watch?v=otherVid345"
    )
    response = client.post("/v1/sync/items", json={"items": [bad]})
    assert_problem(response, 422, "VALIDATION_FAILED")
    for value in ("secretVid12", "otherVid345"):
        assert value not in response.text
        assert value not in caplog.text
