"""BAC-44 export document without a database (R-1, R-2, R-4 to R-7, R-10)."""

import json
import struct
import uuid
from datetime import UTC, datetime, timedelta, timezone

from test_api_contract import validator

from app.api import export_json
from app.repo.consent import ConsentRow
from app.repo.items import EventRow
from app.repo.users import ProfileRow, SettingsRow
from app.services.item_crypto import PlainItem

PLUS_TWO = timezone(timedelta(hours=2))
AT = datetime(2026, 11, 23, 12, 0, tzinfo=UTC)
NOISY = 0.10000000149011612  # how PostgreSQL `real` 0.1 comes back as a Python float

PROFILE = ProfileRow(uuid.uuid4(), "alice@example.test", datetime(2026, 11, 1, 9, 0, tzinfo=UTC))
SETTINGS = SettingsRow(NOISY, 5, ["mail.google.com"], False, 2, AT)
CONSENTS = [
    ConsentRow(
        uuid.uuid4(), "2026-10-30", ["VIDEO"], AT - timedelta(days=2), AT - timedelta(days=1)
    ),
    ConsentRow(uuid.uuid4(), "2026-10-30", ["VIDEO", "ARTICLE"], AT - timedelta(days=1), None),
]


def item(**changes) -> PlainItem:
    values = {
        "id": uuid.uuid4(),
        "platform": "WEB",
        "platform_item_id": None,
        "source_url": "https://example.org/a",
        "title": "A page",
        "description": None,
        "content_type": "ARTICLE",
        "engagement_score": NOISY,
        "captured_at": AT,
        "last_captured_at": AT,
    }
    return PlainItem(**{**values, **changes})


def event(item_id: uuid.UUID, metric: str = "DWELL", **changes) -> EventRow:
    values = {
        "id": uuid.uuid4(),
        "content_item_id": item_id,
        "occurred_at": AT,
        "metric": metric,
        "observed_value": 30.0,
        "threshold_value": 20.0,
        "rule_version": "dwell-v1",
        "watched_seconds": None,
        "video_duration_seconds": None,
        "active_dwell_seconds": 30.0,
        "scroll_depth_ratio": None,
    }
    return EventRow(**{**values, **changes})


def document(items: list[PlainItem], events: list[EventRow], exported_at: datetime = AT) -> dict:
    by_item: dict = {}
    for e in events:
        by_item.setdefault(e.content_item_id, []).append(e)
    return export_json.export_document(exported_at, PROFILE, SETTINGS, CONSENTS, items, by_item)


def sample() -> dict:
    video = item(
        platform="YOUTUBE",
        platform_item_id="dQw4w9WgXcQ",
        source_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        title="A video",
        description="About vector search",
        content_type="VIDEO",
    )
    page = item()
    events = [
        event(
            video.id,
            "WATCH_RATIO",
            observed_value=0.5,
            threshold_value=NOISY,
            rule_version="watch-ratio-v1",
            watched_seconds=300.0,
            video_duration_seconds=600.0,
            active_dwell_seconds=None,
        ),
        event(page.id),
        event(page.id, "SCROLL_DEPTH", observed_value=0.7, scroll_depth_ratio=NOISY),
    ]
    return document([video, page], events)


def test_top_level_keys_version_and_empty_topics_and_summaries() -> None:
    doc = sample()
    assert list(doc) == [
        "formatVersion",
        "exportedAt",
        "user",
        "settings",
        "consentRecords",
        "items",
        "topics",
        "summaries",
    ]
    assert doc["formatVersion"] == 1
    assert doc["topics"] == [] and doc["summaries"] == []
    assert doc["user"] == {
        "id": str(PROFILE.id),
        "email": "alice@example.test",
        "createdAt": "2026-11-01T09:00:00Z",
    }
    assert [c["id"] for c in doc["consentRecords"]] == [str(c.id) for c in CONSENTS]
    assert doc["consentRecords"][0]["revokedAt"] is not None
    assert doc["settings"]["archiveGeneration"] == 2


def test_item_has_description_and_events_and_nothing_internal() -> None:
    video, page = sample()["items"]
    assert video["description"] == "About vector search"
    assert page["description"] is None
    assert len(video["events"]) == 1 and len(page["events"]) == 2
    for i in (video, page):
        assert not {"urlHash", "clientItemId"} & set(i)
        assert i["topicIds"] == []  # BAC-57 R-24: in no topic


def test_unstored_optional_event_fields_are_left_out() -> None:
    video, page = sample()["items"]
    watch = video["events"][0]
    assert watch["watchedSeconds"] == 300 and watch["videoDurationSeconds"] == 600
    assert "activeDwellSeconds" not in watch and "scrollDepthRatio" not in watch
    dwell = page["events"][0]
    assert "watchedSeconds" not in dwell and "videoDurationSeconds" not in dwell
    assert dwell["activeDwellSeconds"] == 30


def test_real_values_have_no_float4_noise() -> None:
    doc = sample()
    video, page = doc["items"]
    assert doc["settings"]["engagementThreshold"] == 0.1
    assert page["engagementScore"] == 0.1
    assert video["events"][0]["thresholdValue"] == 0.1
    assert page["events"][1]["scrollDepthRatio"] == 0.1
    observed = document([i := item()], [event(i.id, observed_value=NOISY)])["items"][0]["events"]
    assert observed[0]["observedValue"] == 0.1
    for value, shown in ((1234.56, 1234.56), (86399.5, 86399.5), (16777216.0, 16777216.0)):
        noisy = struct.unpack("<f", struct.pack("<f", value))[0]  # how PostgreSQL returns it
        event_ = event(i.id, observed_value=noisy)
        assert document([i], [event_])["items"][0]["events"][0]["observedValue"] == shown


def test_times_are_utc_with_z() -> None:
    local = datetime(2026, 11, 23, 14, 0, tzinfo=PLUS_TWO)
    i = item(captured_at=local, last_captured_at=local)
    doc = document([i], [event(i.id, occurred_at=local)], exported_at=local)
    assert doc["exportedAt"] == "2026-11-23T12:00:00Z"
    exported = doc["items"][0]
    assert exported["capturedAt"] == exported["lastCapturedAt"] == "2026-11-23T12:00:00Z"
    assert exported["events"][0]["occurredAt"] == "2026-11-23T12:00:00Z"


def test_filename_uses_the_utc_date() -> None:
    late = datetime(2026, 11, 23, 23, 30, tzinfo=timezone(timedelta(hours=-2)))
    assert export_json.filename(late) == "topictrail-export-2026-11-24.json"


def test_encode_writes_utf8_indented_and_round_trips() -> None:
    title = "Københavns æbler – 東京"
    doc = document([item(title=title)], [])
    body = export_json.encode(doc)
    assert title.encode("utf-8") in body
    assert b"\\u" not in body
    assert body.startswith(b'{\n  "formatVersion": 1,')
    assert json.loads(body.decode("utf-8")) == doc


def test_document_matches_the_export_schema() -> None:
    validator("Export").validate(sample())
    validator("Export").validate(document([], []))
