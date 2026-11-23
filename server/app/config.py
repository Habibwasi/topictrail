"""Runtime configuration from environment variables. Nothing secret is committed."""

import logging
import os
from functools import lru_cache

from .crypto import KeyEncryptionKeys, LocalKeyEncryptionKeys
from .firebase_accounts import AdminSdkFirebaseAccounts, FirebaseAccounts

log = logging.getLogger("topictrail.config")

# Development only: without a real pepper the tombstone hash is a plain hash of the identity.
_DEV_PEPPER = b"topictrail-dev-identity-pepper"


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


def get_kek() -> KeyEncryptionKeys:
    """FastAPI dependency: the key-encryption keys.

    Only the local stand-in exists (BAC-29), for synthetic data. The Cloud KMS adapter comes
    with deployment; it will be chosen here.
    """
    return _local_kek(os.environ.get("TOPICTRAIL_LOCAL_KEK_DIR", ".keys"))


def get_firebase_accounts() -> FirebaseAccounts:
    """FastAPI dependency: Firebase account deletion (BAC-42 R-15); tests override it."""
    return AdminSdkFirebaseAccounts()


@lru_cache(maxsize=1)
def identity_pepper() -> bytes:
    """Key for the deleted-identity tombstones (BAC-42 R-9). Set `TOPICTRAIL_IDENTITY_PEPPER`
    in every deployment; losing or changing it only reopens the 24 h race window once."""
    value = os.environ.get("TOPICTRAIL_IDENTITY_PEPPER", "")
    if not value:
        log.warning("TOPICTRAIL_IDENTITY_PEPPER is not set; using the development pepper")
        return _DEV_PEPPER
    return value.encode()
