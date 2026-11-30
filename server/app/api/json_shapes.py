"""JSON shapes shared by several routes: `/v1/settings`, `/v1/consent`, browse and search
(`ContentItem`) and the export.

Kept apart from `routes.py` so the export (BAC-44) can use them without importing the
routers, which would make an import cycle through the services.
"""

import struct
from datetime import UTC, datetime
from typing import Any

from ..repo.consent import ConsentRow
from ..repo.users import SettingsRow
from ..services.item_crypto import PlainItem
from ..services.topic_service import TopicView


def real(value: float) -> float:
    """A PostgreSQL `real` (float4) without the noise of its float8 reading: the shortest
    decimal that is the same float4, so 0.1 and not 0.10000000149, 1234.56 and not
    1234.560059."""
    exact = struct.pack("<f", value)
    for digits in range(6, 10):  # 9 significant digits always round-trip a float4
        short = float(f"{value:.{digits}g}")
        if struct.pack("<f", short) == exact:
            return short
    return value


def rfc3339(value: datetime) -> str:
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def settings_json(s: SettingsRow) -> dict[str, Any]:
    return {
        "engagementThreshold": real(s.engagement_threshold),
        "continuationTimeSec": s.continuation_time_sec,
        "excludedSites": s.excluded_sites,
        "trackingPaused": s.tracking_paused,
        "archiveGeneration": s.archive_generation,
        "updatedAt": rfc3339(s.updated_at),
    }


def content_item_json(item: PlainItem, *, with_description: bool) -> dict[str, Any]:
    """`ContentItem`, the one item shape for browse, search (BAC-41 R-7, R-9, R-12) and the
    export (BAC-44 R-2, R-7), so they cannot drift apart. `topicIds` since BAC-57 (R-23,
    R-24)."""
    body: dict[str, Any] = {
        "id": str(item.id),
        "platform": item.platform,
        "platformItemId": item.platform_item_id,
        "sourceUrl": item.source_url,
        "title": item.title,
    }
    if with_description:
        body["description"] = item.description
    body |= {
        "contentType": item.content_type,
        "engagementScore": real(item.engagement_score),
        "capturedAt": rfc3339(item.captured_at),
        "lastCapturedAt": rfc3339(item.last_captured_at),
        "topicIds": [str(topic_id) for topic_id in item.topic_ids],
    }
    return body


def topic_json(t: TopicView) -> dict[str, Any]:
    """`Topic` for `GET /v1/topics` and the export (BAC-57 R-22, R-24)."""
    return {
        "id": str(t.id),
        "name": t.name,
        "itemCount": t.item_count,
        "isStale": t.is_stale,
        "hasSummary": t.has_summary,  # BAC-58 R-13
        "updatedAt": rfc3339(t.updated_at),
    }


def consent_json(c: ConsentRow) -> dict[str, Any]:
    return {
        "id": str(c.id),
        "consentVersion": c.consent_version,
        "allowedTypes": c.allowed_types,
        "givenAt": rfc3339(c.given_at),
        "revokedAt": rfc3339(c.revoked_at) if c.revoked_at else None,
    }
