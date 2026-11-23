"""Cloud KMS backend for per-user key-encryption keys (BAC-47).

The only module in `app/` that talks to Cloud KMS (R-14). Each user's KEK is the key
`<keyRing>/cryptoKeys/user-<uuid>` in one EU key ring. Key names last forever in Cloud KMS
and appear in audit logs, so they hold the internal user UUID and nothing else (R-3).
"""

import logging
import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import timedelta
from typing import Any
from uuid import UUID

import google_crc32c
from google.api_core import exceptions as gexc
from google.auth import exceptions as auth_exc
from google.cloud import kms

from .errors import DecryptionError, KeyDestroyedError, KeyServiceUnavailableError, UnknownKeyError

log = logging.getLogger("topictrail.crypto.kms")

# Decision 2 (agreed 2026-11-15). Fixed per key at creation; KMS allows 24 h to 120 days.
DESTROY_SCHEDULED_DURATION = timedelta(hours=24)

_State = kms.CryptoKeyVersion.CryptoKeyVersionState
# Retried within the deadline; after that the service counts as unavailable (R-8).
_TRANSIENT = (
    gexc.ServiceUnavailable,
    gexc.DeadlineExceeded,
    gexc.ResourceExhausted,
    gexc.InternalServerError,
)
# Configuration faults: retrying won't help, and they must never look like a deleted key.
# `GoogleAuthError` (e.g. a failed token refresh) is raised by the client before any RPC.
_DENIED = (gexc.PermissionDenied, gexc.Unauthenticated, auth_exc.GoogleAuthError)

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
    """Return the user UUID of a key under `ring`; anything else is `KeyServiceUnavailableError`.

    Runs before every KMS call, so a `kmsKeyName` from the database can never point the
    server at a key outside our ring (R-4). A name that doesn't fit means the configuration
    and the data disagree (a renamed ring, another project, keys from the local stand-in),
    not that the key never existed. So it must not be `UnknownKeyError`, which account
    deletion may skip: that would leave the real key alive.
    """
    prefix = f"{ring.name}/cryptoKeys/"
    if not key_name.startswith(prefix):
        log.warning("Cloud KMS key name check failed: not in the configured key ring")
        raise KeyServiceUnavailableError("the key name does not match the key configuration")
    match = _USER_KEY.fullmatch(key_name[len(prefix) :])
    if match is None:
        log.warning("Cloud KMS key name check failed: not a user key name")
        raise KeyServiceUnavailableError("the key name does not match the key configuration")
    return UUID(match.group(1))


def new_client() -> Any:
    """A Cloud KMS client using Application Default Credentials (R-2). Replaced in tests."""
    return kms.KeyManagementServiceClient()


class _IntegrityError(Exception):
    """A KMS response failed its checksum or name check; retried like a transient error."""


def _crc32c(data: bytes) -> int:
    return google_crc32c.value(data)


class CloudKmsKeyEncryptionKeys:
    """`KeyEncryptionKeys` backed by Cloud KMS: one software key per user in one EU key ring.

    `client` is a `kms.KeyManagementServiceClient` (or a fake with the same methods). The
    client's own retries are switched off; this class retries transient errors within
    `deadline` seconds so that the outcome is always one of the module's errors (R-8).
    """

    def __init__(
        self,
        client: Any,
        ring: KeyRing,
        *,
        deadline: float = 10.0,
        clock: Callable[[], float] = time.monotonic,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._client = client
        self._ring = ring
        self._deadline = deadline
        self._clock = clock
        self._sleep = sleep

    # --- KeyEncryptionKeys ---

    def create_key(self, user_id: UUID) -> str:
        """Create the user's key, or return the existing one; refuse a destroyed user (R-3, R-5)."""
        name = user_key_name(self._ring, user_id)
        request = {
            "parent": self._ring.name,
            "crypto_key_id": name.rpartition("/")[2],
            "crypto_key": {
                "purpose": kms.CryptoKey.CryptoKeyPurpose.ENCRYPT_DECRYPT,
                "version_template": {
                    "algorithm": (
                        kms.CryptoKeyVersion.CryptoKeyVersionAlgorithm.GOOGLE_SYMMETRIC_ENCRYPTION
                    ),
                    "protection_level": kms.ProtectionLevel.SOFTWARE,
                },
                "destroy_scheduled_duration": DESTROY_SCHEDULED_DURATION,
            },
        }
        try:
            self._call("create_crypto_key", request)
            return name
        except gexc.AlreadyExists:
            pass
        except gexc.NotFound:
            # The key ring itself is missing: a setup fault, not an unknown user key.
            raise self._unavailable("create_crypto_key", "key ring not found") from None
        except gexc.GoogleAPICallError as exc:
            raise self._unavailable("create_crypto_key", type(exc).__name__) from None

        # The key exists. Decide from its versions, not from `primary`, so the answer doesn't
        # depend on whether KMS still reports a primary once it is scheduled for destruction.
        states = {v.state for v in self._versions(name, "create_crypto_key")}
        if _State.ENABLED in states:
            return name
        if states and states <= {_State.DESTROY_SCHEDULED, _State.DESTROYED}:
            raise KeyDestroyedError("the key for this user was destroyed")
        raise self._unavailable("list_crypto_key_versions", "key exists but is not usable")

    def wrap(self, key_name: str, plaintext: bytes, associated_data: bytes) -> bytes:
        check_user_key_name(self._ring, key_name)
        request = {
            "name": key_name,
            "plaintext": plaintext,
            "plaintext_crc32c": _crc32c(plaintext),
            "additional_authenticated_data": associated_data,
            "additional_authenticated_data_crc32c": _crc32c(associated_data),
        }

        def verify(resp: Any) -> None:
            if not (
                resp.verified_plaintext_crc32c
                and resp.verified_additional_authenticated_data_crc32c
                and resp.name.startswith(f"{key_name}/cryptoKeyVersions/")
                and resp.ciphertext_crc32c == _crc32c(resp.ciphertext)
            ):
                raise _IntegrityError

        try:
            return self._call("encrypt", request, verify).ciphertext
        except gexc.GoogleAPICallError as exc:
            raise self._map_use_error("encrypt", exc) from None

    def unwrap(self, key_name: str, ciphertext: bytes, associated_data: bytes) -> bytes:
        check_user_key_name(self._ring, key_name)
        request = {
            "name": key_name,
            "ciphertext": ciphertext,
            "ciphertext_crc32c": _crc32c(ciphertext),
            "additional_authenticated_data": associated_data,
            "additional_authenticated_data_crc32c": _crc32c(associated_data),
        }

        def verify(resp: Any) -> None:
            if resp.plaintext_crc32c != _crc32c(resp.plaintext):
                raise _IntegrityError

        try:
            return self._call("decrypt", request, verify).plaintext
        except gexc.GoogleAPICallError as exc:
            raise self._map_use_error("decrypt", exc) from None

    def destroy(self, key_name: str) -> None:
        """Schedule destruction of every usable version, then verify it; repeats succeed (R-9).

        Returns only once a fresh listing shows no enabled or disabled version. A
        `FailedPrecondition` usually means a concurrent call scheduled the version first, but
        KMS also answers it for other states and policy blocks, so it is never taken as done
        on its own word.
        """
        check_user_key_name(self._ring, key_name)
        usable = (_State.ENABLED, _State.DISABLED)
        for version in self._versions(key_name, "destroy"):
            if version.state not in usable:
                continue
            try:
                self._call("destroy_crypto_key_version", {"name": version.name})
            except gexc.FailedPrecondition:
                pass  # checked by the listing below
            except gexc.GoogleAPICallError as exc:
                raise self._unavailable("destroy_crypto_key_version", type(exc).__name__) from None
        if any(v.state in usable for v in self._versions(key_name, "destroy")):
            raise self._unavailable("destroy", "a key version is still usable")

    # --- internals ---

    def _versions(self, key_name: str, purpose: str) -> list:
        """All versions of a key; `UnknownKeyError` if it doesn't exist."""
        try:
            return list(self._call("list_crypto_key_versions", {"parent": key_name}))
        except gexc.NotFound:
            if purpose == "create_crypto_key":  # it existed a moment ago: treat as a fault
                raise self._unavailable("list_crypto_key_versions", "NotFound") from None
            raise UnknownKeyError("no such key") from None
        except gexc.GoogleAPICallError as exc:
            raise self._unavailable("list_crypto_key_versions", type(exc).__name__) from None

    def _call(self, method: str, request: dict, verify: Callable[[Any], None] | None = None):
        """Call KMS, retrying transient errors and bad checksums until the deadline."""
        end = self._clock() + self._deadline
        delay = 0.1
        while True:
            try:
                resp = getattr(self._client, method)(
                    request=request, retry=None, timeout=max(end - self._clock(), 1.0)
                )
                if verify is not None:
                    verify(resp)
                return resp
            except _DENIED as exc:
                raise self._unavailable(method, type(exc).__name__) from None
            except (*_TRANSIENT, _IntegrityError) as exc:
                if self._clock() + delay > end:
                    raise self._unavailable(method, type(exc).__name__) from None
                self._sleep(delay)
                delay = min(delay * 2, 2.0)

    def _map_use_error(self, method: str, exc: gexc.GoogleAPICallError) -> Exception:
        """Map encrypt/decrypt errors to the `KeyEncryptionKeys` contract (R-7)."""
        if isinstance(exc, gexc.FailedPrecondition):
            return KeyDestroyedError("this key has been destroyed")
        if isinstance(exc, gexc.NotFound):
            return UnknownKeyError("no such key")
        if isinstance(exc, gexc.InvalidArgument) and method == "decrypt":
            # Wrong ciphertext or associated data. On encrypt it can only mean our request
            # checksums didn't match in transit, which falls through to "unavailable".
            return DecryptionError("could not unwrap with this key")
        return self._unavailable(method, type(exc).__name__)

    @staticmethod
    def _unavailable(method: str, reason: str) -> KeyServiceUnavailableError:
        # Method and error type only: no key name, data or KMS message (R-15).
        log.warning("Cloud KMS %s failed: %s", method, reason)
        return KeyServiceUnavailableError("the key service is unavailable")
