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
