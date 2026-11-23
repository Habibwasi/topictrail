"""JSON shapes shared by several routes: `/v1/settings`, `/v1/consent` and the export.

Kept apart from `routes.py` so the export (BAC-44) can use them without importing the
routers, which would make an import cycle through the services.
"""

from datetime import UTC, datetime
from typing import Any

from ..repo.consent import ConsentRow
from ..repo.users import SettingsRow


def rfc3339(value: datetime) -> str:
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def settings_json(s: SettingsRow) -> dict[str, Any]:
    return {
        # `real` column: round off float4 noise (0.1 is read back as 0.10000000149).
        "engagementThreshold": round(s.engagement_threshold, 6),
        "continuationTimeSec": s.continuation_time_sec,
        "excludedSites": s.excluded_sites,
        "trackingPaused": s.tracking_paused,
        "archiveGeneration": s.archive_generation,
        "updatedAt": rfc3339(s.updated_at),
    }


def consent_json(c: ConsentRow) -> dict[str, Any]:
    return {
        "id": str(c.id),
        "consentVersion": c.consent_version,
        "allowedTypes": c.allowed_types,
        "givenAt": rfc3339(c.given_at),
        "revokedAt": rfc3339(c.revoked_at) if c.revoked_at else None,
    }
