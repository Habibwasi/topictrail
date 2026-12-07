"""Check composed response schemas, beyond the OpenAPI structural lint."""

from pathlib import Path

import pytest
import yaml
from jsonschema import Draft202012Validator

API = yaml.safe_load(
    (Path(__file__).resolve().parents[2] / "docs/design/api/openapi.yaml").read_text()
)
EVENT = {
    "occurredAt": "2026-10-30T14:05:00Z",
    "metric": "DWELL",
    "observedValue": 30,
    "thresholdValue": 20,
    "ruleVersion": "dwell-v1",
}
EVENT_ID = "7b0e5a8c-3f0d-4c2a-9f61-0f4b8f3e2c10"


def validator(name: str) -> Draft202012Validator:
    return Draft202012Validator(
        {"$ref": f"#/components/schemas/{name}", "components": API["components"]}
    )


def test_event_input_accepts_capture_fields_but_rejects_server_id() -> None:
    validator("EngagementEventInput").validate(EVENT)
    assert not validator("EngagementEventInput").is_valid({**EVENT, "id": EVENT_ID})


def test_response_event_requires_id_and_rejects_unknown_fields() -> None:
    response = {**EVENT, "id": EVENT_ID}
    validator("EngagementEvent").validate(response)
    assert not validator("EngagementEvent").is_valid(EVENT)
    assert not validator("EngagementEvent").is_valid({**response, "unknown": True})


@pytest.mark.parametrize("name", ["EngagementEventInput", "EngagementEvent"])
def test_watch_ratio_still_requires_duration_fields(name: str) -> None:
    event = {**EVENT, "metric": "WATCH_RATIO"}
    if name == "EngagementEvent":
        event["id"] = EVENT_ID
    assert not validator(name).is_valid(event)
    validator(name).validate({**event, "watchedSeconds": 30, "videoDurationSeconds": 120})


def test_export_accepts_stored_events_with_ids() -> None:
    now = EVENT["occurredAt"]
    item = {
        "id": EVENT_ID,
        "platform": "WEB",
        "sourceUrl": "https://example.com/article",
        "title": "Article",
        "contentType": "ARTICLE",
        "engagementScore": 0.5,
        "capturedAt": now,
        "lastCapturedAt": now,
        "events": [{**EVENT, "id": EVENT_ID}],
    }
    export = {
        "formatVersion": 1,
        "exportedAt": now,
        "user": {"id": EVENT_ID, "email": "test@example.com", "createdAt": now},
        "settings": {
            "engagementThreshold": 0.1,
            "continuationTimeSec": 0,
            "excludedSites": [],
            "trackingPaused": True,
            "archiveGeneration": 0,
            "updatedAt": now,
        },
        "consentRecords": [],
        "items": [item],
        "topics": [],
        "summaries": [],
    }
    validator("Export").validate(export)
    validator("Export").validate({**export, "items": [{**item, "description": None}]})
    for version in (None, 2):
        changed = {k: v for k, v in export.items() if k != "formatVersion"}
        if version is not None:
            changed["formatVersion"] = version
        assert not validator("Export").is_valid(changed)


def test_export_operation_lists_its_responses_and_download_headers() -> None:
    """BAC-44 R-10, R-13."""
    operation = API["paths"]["/v1/export"]["get"]
    assert operation["operationId"] == "exportData"
    assert set(operation["responses"]) == {"200", "401", "429", "500", "503"}
    assert {"Content-Disposition", "Cache-Control"} <= set(operation["responses"]["200"]["headers"])


@pytest.mark.parametrize(
    ("path", "method"), [("/v1/sync/items", "post"), ("/v1/items", "get"), ("/v1/export", "get")]
)
def test_rate_limited_routes_document_429_with_retry_after(path: str, method: str) -> None:
    """BAC-81 R-4, R-7."""
    response = API["paths"][path][method]["responses"]["429"]
    assert response == {"$ref": "#/components/responses/RateLimited"}
    assert "Retry-After" in API["components"]["responses"]["RateLimited"]["headers"]


@pytest.mark.parametrize(("title", "ok"), [("   ", False), ("\t\n", False), (" Rust ", True)])
def test_upload_title_needs_a_non_space_character(title: str, ok: bool) -> None:
    """PR #48 review: a blank title would make the embedding job fail on every attempt."""
    from pydantic import ValidationError

    from app.api.schemas import UploadItem

    item = {
        "clientItemId": "0b6c1f2e-8a4d-4f7e-9c3b-2d5e6f7a8b9c",
        "archiveGeneration": 0,
        "platform": "WEB",
        "sourceUrl": "https://example.org/a",
        "title": title,
        "contentType": "ARTICLE",
        "capturedAt": "2026-10-30T14:05:00Z",
        "events": [EVENT],
    }
    assert validator("UploadItem").is_valid(item) is ok
    if ok:
        UploadItem.model_validate(item)
    else:
        with pytest.raises(ValidationError):
            UploadItem.model_validate(item)


@pytest.mark.parametrize(
    ("operation_id", "method", "path"),
    [("searchItems", "get", "/v1/items"), ("getItem", "get", "/v1/items/{itemId}")],
)
def test_browse_operations_match_the_contract(operation_id: str, method: str, path: str) -> None:
    """BAC-41 R-19: the server registers each operation under the contract's method and path."""
    from app.main import app

    assert API["paths"][path][method]["operationId"] == operation_id
    served = app.openapi()["paths"]
    assert served[path][method]["operationId"] == operation_id
