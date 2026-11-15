"""Cloud KMS backend for per-user key-encryption keys (BAC-47).

The only module in `app/` that talks to Cloud KMS (R-14). Each user's KEK is the key
`<keyRing>/cryptoKeys/user-<uuid>` in one EU key ring. Key names last forever in Cloud KMS
and appear in audit logs, so they hold the internal user UUID and nothing else (R-3).
"""

import re
from dataclasses import dataclass
from uuid import UUID

from .errors import UnknownKeyError

_ENV = "TOPICTRAIL_KMS_KEY_RING"
_KEY_RING = re.compile(
    r"projects/(?P<project>[a-z0-9][a-z0-9.:-]*)"
    r"/locations/(?P<location>[a-z0-9-]*)"
    r"/keyRings/(?P<key_ring>[A-Za-z0-9_-]{1,63})"
)
# Cloud KMS locations inside the EU: the `europe` multi-region, `europe-<region>` regions
# and the `eur<n>` dual-regions.
_EU_LOCATION = re.compile(r"europe|europe-[a-z]+[0-9]+|eur[0-9]+")
_USER_KEY = re.compile(r"user-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})")


@dataclass(frozen=True)
class KeyRing:
    project: str
    location: str
    key_ring: str

    @property
    def name(self) -> str:
        return f"projects/{self.project}/locations/{self.location}/keyRings/{self.key_ring}"


def parse_key_ring(value: str) -> KeyRing:
    """Parse `projects/<p>/locations/<l>/keyRings/<r>`; refuse locations outside the EU (R-2)."""
    match = _KEY_RING.fullmatch(value)
    if match is None:
        raise ValueError(f"{_ENV} must look like projects/<p>/locations/<l>/keyRings/<r>")
    ring = KeyRing(**match.groupdict())
    if _EU_LOCATION.fullmatch(ring.location) is None:
        raise ValueError(f"{_ENV} must be in an EU location, not {ring.location!r}")
    return ring


def user_key_name(ring: KeyRing, user_id: UUID) -> str:
    """The full resource name of this user's KEK (stored as `users.kmsKeyName`)."""
    return f"{ring.name}/cryptoKeys/user-{UUID(str(user_id))}"


def check_user_key_name(ring: KeyRing, key_name: str) -> UUID:
    """Return the user UUID of a key under `ring`; anything else is `UnknownKeyError` (R-4).

    Runs before every KMS call, so a `kmsKeyName` from the database can never point the
    server at a key outside our ring.
    """
    prefix = f"{ring.name}/cryptoKeys/"
    if not key_name.startswith(prefix):
        raise UnknownKeyError("not a key in the configured key ring")
    match = _USER_KEY.fullmatch(key_name[len(prefix) :])
    if match is None:
        raise UnknownKeyError("not a user key name")
    return UUID(match.group(1))
