"""Runtime configuration from environment variables. Nothing secret is committed."""

import os
from functools import lru_cache

from .crypto import KeyEncryptionKeys, LocalKeyEncryptionKeys


def database_url() -> str | None:
    return os.environ.get("DATABASE_URL") or None


@lru_cache(maxsize=1)
def _local_kek(directory: str) -> LocalKeyEncryptionKeys:
    return LocalKeyEncryptionKeys(directory)


def get_kek() -> KeyEncryptionKeys:
    """FastAPI dependency: the key-encryption keys.

    Only the local stand-in exists (BAC-29), for synthetic data. The Cloud KMS adapter comes
    with deployment; it will be chosen here.
    """
    return _local_kek(os.environ.get("TOPICTRAIL_LOCAL_KEK_DIR", ".keys"))
