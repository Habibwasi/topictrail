"""Runtime configuration from environment variables. Nothing secret is committed."""

import os
from functools import lru_cache

from .crypto import KeyEncryptionKeys, LocalKeyEncryptionKeys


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
