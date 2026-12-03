"""Runtime configuration from environment variables. Nothing secret is committed."""

import logging
import os
from functools import lru_cache

from .crypto import CloudKmsKeyEncryptionKeys, KeyEncryptionKeys, LocalKeyEncryptionKeys, gcp_kms
from .firebase_accounts import AdminSdkFirebaseAccounts, FirebaseAccounts

log = logging.getLogger("topictrail.config")

# Development only: without a real pepper the tombstone hash is a plain hash of the identity.
_DEV_PEPPER = b"topictrail-dev-identity-pepper"

_BACKEND = "TOPICTRAIL_KEK_BACKEND"
_KEY_RING = "TOPICTRAIL_KMS_KEY_RING"


class ConfigError(RuntimeError):
    """The environment configures something that can't work; the server refuses to start."""


def database_url() -> str | None:
    return os.environ.get("DATABASE_URL") or None


JOB_QUEUES = ("local", "cloudtasks")


def job_queue_kind() -> str:
    """`TOPICTRAIL_JOB_QUEUE`: `local` (default; a worker thread in this process) or
    `cloudtasks` (production). Anything else stops start-up (BAC-45 R-21)."""
    kind = os.environ.get("TOPICTRAIL_JOB_QUEUE", "local")
    if kind not in JOB_QUEUES:
        raise ValueError(f"TOPICTRAIL_JOB_QUEUE must be one of {', '.join(JOB_QUEUES)}")
    return kind


@lru_cache(maxsize=1)
def _local_kek(directory: str) -> LocalKeyEncryptionKeys:
    return LocalKeyEncryptionKeys(directory)


@lru_cache(maxsize=1)
def _kms_kek(key_ring: str) -> CloudKmsKeyEncryptionKeys:
    if not key_ring:
        raise ConfigError(f"{_KEY_RING} must be set when {_BACKEND}=gcp-kms")
    try:
        ring = gcp_kms.parse_key_ring(key_ring)
    except ValueError as exc:
        raise ConfigError(str(exc)) from None
    return CloudKmsKeyEncryptionKeys(gcp_kms.new_client(), ring)


def get_kek() -> KeyEncryptionKeys:
    """FastAPI dependency: the key-encryption keys (BAC-47 R-1).

    `TOPICTRAIL_KEK_BACKEND=local` (the default) is the BAC-29 stand-in for synthetic data
    in Docker, CI and tests. `gcp-kms` is Cloud KMS, with the key ring from
    `TOPICTRAIL_KMS_KEY_RING`; one client per process. Any other value is refused, never
    silently replaced by the local stand-in.
    """
    backend = os.environ.get(_BACKEND, "local")
    if backend == "local":
        return _local_kek(os.environ.get("TOPICTRAIL_LOCAL_KEK_DIR", ".keys"))
    if backend == "gcp-kms":
        return _kms_kek(os.environ.get(_KEY_RING, ""))
    raise ConfigError(f"{_BACKEND} must be 'local' or 'gcp-kms'")


def clear_kek_cache() -> None:
    """Forget the cached backends (tests)."""
    _local_kek.cache_clear()
    _kms_kek.cache_clear()


def get_firebase_accounts() -> FirebaseAccounts:
    """FastAPI dependency: Firebase account deletion (BAC-42 R-15); tests override it."""
    return AdminSdkFirebaseAccounts()


SIGNUP_ALLOWLIST = "TOPICTRAIL_SIGNUP_ALLOWLIST"


def signup_allowed(email: str) -> bool:
    """Whether a verified email may create an account (BAC-42 R-19, BAC-63 S-5).

    `TOPICTRAIL_SIGNUP_ALLOWLIST` holds comma-separated emails, compared without case, or
    `*` for anyone. Unset or empty, sign-up is open only with the local KEK backend (Docker,
    CI, tests); with Cloud KMS nobody can sign up, so production fails closed. Read on each
    call: it is checked only when an account would be created.
    """
    raw = os.environ.get(SIGNUP_ALLOWLIST, "")
    entries = {entry.strip().casefold() for entry in raw.split(",") if entry.strip()}
    if not entries:
        return os.environ.get(_BACKEND, "local") == "local"
    return "*" in entries or email.strip().casefold() in entries


@lru_cache(maxsize=1)
def identity_pepper() -> bytes:
    """Key for the deleted-identity tombstones (BAC-42 R-9). Set `TOPICTRAIL_IDENTITY_PEPPER`
    in every deployment; losing or changing it only reopens the 24 h race window once."""
    value = os.environ.get("TOPICTRAIL_IDENTITY_PEPPER", "")
    if not value:
        log.warning("TOPICTRAIL_IDENTITY_PEPPER is not set; using the development pepper")
        return _DEV_PEPPER
    return value.encode()


SEARCH_CANDIDATES = 400  # BAC-56 Decision 4, settled by R-22's measurement


def search_candidates() -> int:
    """`TOPICTRAIL_SEARCH_CANDIDATES`: how many chunks the Hamming step of semantic search
    keeps for the exact cosine step (BAC-56 R-6). A positive integer; default 400."""
    value = int(os.environ.get("TOPICTRAIL_SEARCH_CANDIDATES", SEARCH_CANDIDATES))
    if value <= 0:
        raise ValueError("TOPICTRAIL_SEARCH_CANDIDATES must be a positive integer")
    return value


def topic_algorithm() -> str:
    """`TOPICTRAIL_TOPIC_ALGORITHM`: `bertopic` (default) or `kmeans` (BAC-57 R-7)."""
    from .topics.version import ALGORITHMS

    value = os.environ.get("TOPICTRAIL_TOPIC_ALGORITHM", "bertopic")
    if value not in ALGORITHMS:
        raise ValueError(f"TOPICTRAIL_TOPIC_ALGORITHM must be one of {', '.join(ALGORITHMS)}")
    return value


REGROUP_DELAY = 60.0  # BAC-57 R-13, Decision 6 (proposed)


def regroup_delay() -> float:
    """`TOPICTRAIL_REGROUP_DELAY`: seconds a regroup waits after its first trigger, so a burst
    of uploads runs one regroup (BAC-57 R-13). Non-negative; default 60."""
    value = float(os.environ.get("TOPICTRAIL_REGROUP_DELAY", REGROUP_DELAY))
    if value < 0:
        raise ValueError("TOPICTRAIL_REGROUP_DELAY must not be negative")
    return value


# --- Summaries (BAC-58 R-8, R-17, R-18) ---


def summaries_enabled() -> bool:
    """`TOPICTRAIL_SUMMARIES_ENABLED`: `true` switches summaries on; anything else is off
    (BAC-17 R-18: off by default while there is no DPA)."""
    return os.environ.get("TOPICTRAIL_SUMMARIES_ENABLED", "").strip().lower() == "true"


def summary_allowlist() -> frozenset[str]:
    """`TOPICTRAIL_SUMMARY_ALLOWLIST`: comma-separated Firebase UIDs of the team's
    self-testing accounts (default empty)."""
    raw = os.environ.get("TOPICTRAIL_SUMMARY_ALLOWLIST", "")
    return frozenset(uid.strip() for uid in raw.split(",") if uid.strip())


def summaries_allowed(firebase_uid: str | None) -> bool:
    return summaries_enabled() and firebase_uid is not None and firebase_uid in summary_allowlist()


def summary_model():
    """The model client, or None while summaries are off. With summaries on, a missing or
    insecure endpoint setting stops start-up (R-18); there is no fallback (BAC-17 R-15)."""
    if not summaries_enabled():
        return None
    from .summary.endpoint import HuggingFaceEndpoint

    url = os.environ.get("TOPICTRAIL_SUMMARY_ENDPOINT_URL", "")
    token = os.environ.get("TOPICTRAIL_SUMMARY_TOKEN", "")
    model = os.environ.get("TOPICTRAIL_SUMMARY_MODEL", "")
    insecure = os.environ.get("TOPICTRAIL_SUMMARY_ALLOW_INSECURE", "").lower() == "true"
    if not url or not token or not model:
        raise ConfigError(
            "TOPICTRAIL_SUMMARY_ENDPOINT_URL, TOPICTRAIL_SUMMARY_TOKEN and "
            "TOPICTRAIL_SUMMARY_MODEL must be set when TOPICTRAIL_SUMMARIES_ENABLED=true"
        )
    try:
        return HuggingFaceEndpoint(url, token, model, allow_insecure=insecure)
    except ValueError as exc:
        raise ConfigError(str(exc)) from None
