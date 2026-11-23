"""The export document (BAC-44 R-2, R-4 to R-7, R-10). Pure functions: no FastAPI, no database.

Topics and summaries are added here by BAC-57 and BAC-58. Raise `FORMAT_VERSION` only if
an existing field changes meaning (R-5).
"""

import json
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from ..repo.consent import ConsentRow
from ..repo.items import EventRow
from ..repo.users import ProfileRow, SettingsRow
from ..services.item_crypto import PlainItem
from .json_shapes import consent_json, rfc3339, settings_json

FORMAT_VERSION = 1

_OPTIONAL_EVENT_FIELDS = (
    ("watchedSeconds", "watched_seconds"),
    ("videoDurationSeconds", "video_duration_seconds"),
    ("activeDwellSeconds", "active_dwell_seconds"),
    ("scrollDepthRatio", "scroll_depth_ratio"),
)


def _real(value: float) -> float:
    """A `real` column without float4 noise: 0.1 is read back as 0.10000000149 (R-7)."""
    return round(value, 6)


def event_json(e: EventRow) -> dict[str, Any]:
    body: dict[str, Any] = {
        "id": str(e.id),
        "occurredAt": rfc3339(e.occurred_at),
        "metric": e.metric,
        "observedValue": _real(e.observed_value),
        "thresholdValue": _real(e.threshold_value),
        "ruleVersion": e.rule_version,
    }
    # Unstored optional fields are left out, not null: the contract has
    # `unevaluatedProperties: false` on EngagementEvent (R-4).
    for key, attribute in _OPTIONAL_EVENT_FIELDS:
        value = getattr(e, attribute)
        if value is not None:
            body[key] = _real(value)
    return body


def item_json(item: PlainItem, events: Iterable[EventRow]) -> dict[str, Any]:
    """An item with its description and events; no `topicIds` until BAC-57 (R-2, R-5)."""
    return {
        "id": str(item.id),
        "platform": item.platform,
        "platformItemId": item.platform_item_id,
        "sourceUrl": item.source_url,
        "title": item.title,
        "description": item.description,
        "contentType": item.content_type,
        "engagementScore": _real(item.engagement_score),
        "capturedAt": rfc3339(item.captured_at),
        "lastCapturedAt": rfc3339(item.last_captured_at),
        "events": [event_json(e) for e in events],
    }


def user_json(profile: ProfileRow) -> dict[str, Any]:
    return {
        "id": str(profile.id),
        "email": profile.email,
        "createdAt": rfc3339(profile.created_at),
    }


def export_document(
    exported_at: datetime,
    profile: ProfileRow,
    settings: SettingsRow,
    consents: Iterable[ConsentRow],
    items: Iterable[PlainItem],
    events_by_item: Mapping[UUID, list[EventRow]],
) -> dict[str, Any]:
    return {
        "formatVersion": FORMAT_VERSION,
        "exportedAt": rfc3339(exported_at),
        "user": user_json(profile),
        "settings": settings_json(settings),
        "consentRecords": [consent_json(c) for c in consents],
        "items": [item_json(i, events_by_item.get(i.id, [])) for i in items],
        "topics": [],
        "summaries": [],
    }


def filename(exported_at: datetime) -> str:
    """`topictrail-export-YYYY-MM-DD.json` with the UTC date (R-10). ASCII only."""
    return f"topictrail-export-{exported_at.astimezone(UTC):%Y-%m-%d}.json"


def encode(document: dict[str, Any]) -> bytes:
    """UTF-8 JSON, non-ASCII written as is, indented by 2 spaces for people (R-10)."""
    return json.dumps(document, ensure_ascii=False, indent=2).encode("utf-8")
