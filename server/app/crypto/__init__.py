"""Per-user envelope encryption (BAC-29).

Each user has a key-encryption key (KEK, a Cloud KMS key in production) that wraps their
data keys. The wrapped data keys are stored in `users.wrappedDataKey`, the KEK's name in
`users.kmsKeyName`. Destroying the KEK blocks future unwrapping of data keys, including
from database backups (crypto-shredding, NFR-6). An open cipher works until its request ends.

Rule for later issues: this module caches nothing. If a cache of `UserCipher` objects is
ever added, `destroy_user_key` must clear that user's entry (R-13).
"""

from uuid import UUID

from .cipher import UserCipher, associated_data
from .errors import (
    CryptoError,
    DecryptionError,
    InvalidWrappedKeyError,
    KeyDestroyedError,
    KeyServiceUnavailableError,
    UnknownKeyError,
)
from .gcp_kms import CloudKmsKeyEncryptionKeys
from .kek import KeyEncryptionKeys, LocalKeyEncryptionKeys
from .keyring import create_keyring, unwrap_keyring, wrap_keyring

__all__ = [
    "CloudKmsKeyEncryptionKeys",
    "CryptoError",
    "DecryptionError",
    "InvalidWrappedKeyError",
    "KeyDestroyedError",
    "KeyEncryptionKeys",
    "KeyServiceUnavailableError",
    "LocalKeyEncryptionKeys",
    "UnknownKeyError",
    "UserCipher",
    "associated_data",
    "destroy_user_key",
    "open_user",
    "provision_user",
]


def provision_user(kek: KeyEncryptionKeys, user_id: UUID) -> tuple[str, bytes]:
    """Create a new user's KEK and data keys (R-4).

    Returns `(kms_key_name, wrapped_data_key)` for the `users` row. Touches no database.

    Safe to retry, but each call generates new data keys under the same KEK. When calls race,
    only the wrapped key that the database stores is valid for the user: persist the row first
    (`ON CONFLICT DO NOTHING`), read back the winning row and encrypt nothing before that.
    """
    key_name = kek.create_key(user_id)
    return key_name, wrap_keyring(kek, key_name, user_id, create_keyring())


def open_user(
    kek: KeyEncryptionKeys, user_id: UUID, kms_key_name: str, wrapped_data_key: bytes
) -> UserCipher:
    """Unwrap a user's data keys and return their cipher (R-5)."""
    return UserCipher(user_id, unwrap_keyring(kek, kms_key_name, user_id, wrapped_data_key))


def destroy_user_key(kek: KeyEncryptionKeys, kms_key_name: str) -> None:
    """Destroy the user's KEK to block future unwraps (R-11). Open ciphers remain usable."""
    kek.destroy(kms_key_name)
