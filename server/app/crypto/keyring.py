"""A user's data keys and how they are wrapped for storage in `users.wrappedDataKey`.

Each user has two Tink keysets (R-2): AES-256-GCM for fields and HMAC-SHA256 for
`urlHash`. Both are encrypted with the user's KEK and stored as one value (decision 1):

    0x01 | len(aead keyset) (4 bytes, big-endian) | aead keyset
         | len(mac keyset)  (4 bytes, big-endian) | mac keyset
"""

import struct
from dataclasses import dataclass
from uuid import UUID

import tink
from tink import aead, mac
from tink.proto import tink_pb2

from .errors import InvalidWrappedKeyError
from .kek import KeyEncryptionKeys

aead.register()
mac.register()

VERSION = 1
_LEN = struct.Struct(">I")


def _raw_hmac_template() -> tink_pb2.KeyTemplate:
    # RAW output prefix: the tag is exactly HMAC-SHA256 (32 bytes) with no Tink key-id
    # prefix, so urlHash stays a plain, stable HMAC (R-10).
    template = tink_pb2.KeyTemplate()
    template.CopyFrom(mac.mac_key_templates.HMAC_SHA256_256BITTAG)
    template.output_prefix_type = tink_pb2.RAW
    return template


@dataclass(frozen=True)
class Keyring:
    """A user's unwrapped data keysets. Kept in memory only."""

    aead_keyset: tink.KeysetHandle
    mac_keyset: tink.KeysetHandle


class _KekAead(aead.Aead):
    """Lets Tink's encrypted-keyset functions use a user's KEK."""

    def __init__(self, kek: KeyEncryptionKeys, key_name: str) -> None:
        self._kek = kek
        self._key_name = key_name

    def encrypt(self, plaintext: bytes, associated_data: bytes) -> bytes:
        return self._kek.wrap(self._key_name, plaintext, associated_data)

    def decrypt(self, ciphertext: bytes, associated_data: bytes) -> bytes:
        return self._kek.unwrap(self._key_name, ciphertext, associated_data)


def _keyset_ad(user_id: UUID, purpose: str) -> bytes:
    return f"topictrail/v1|{user_id}|keyset|{purpose}".encode()


def create_keyring() -> Keyring:
    return Keyring(
        aead_keyset=tink.new_keyset_handle(aead.aead_key_templates.AES256_GCM),
        mac_keyset=tink.new_keyset_handle(_raw_hmac_template()),
    )


def wrap_keyring(kek: KeyEncryptionKeys, key_name: str, user_id: UUID, keyring: Keyring) -> bytes:
    kek_aead = _KekAead(kek, key_name)
    parts = [
        tink.proto_keyset_format.serialize_encrypted(
            keyring.aead_keyset, kek_aead, _keyset_ad(user_id, "aead")
        ),
        tink.proto_keyset_format.serialize_encrypted(
            keyring.mac_keyset, kek_aead, _keyset_ad(user_id, "mac")
        ),
    ]
    out = bytearray([VERSION])
    for part in parts:
        out += _LEN.pack(len(part)) + part
    return bytes(out)


def unwrap_keyring(kek: KeyEncryptionKeys, key_name: str, user_id: UUID, wrapped: bytes) -> Keyring:
    aead_part, mac_part = _split(wrapped)
    kek_aead = _KekAead(kek, key_name)
    try:
        aead_keyset = tink.proto_keyset_format.parse_encrypted(
            aead_part, kek_aead, _keyset_ad(user_id, "aead")
        )
        mac_keyset = tink.proto_keyset_format.parse_encrypted(
            mac_part, kek_aead, _keyset_ad(user_id, "mac")
        )
    except tink.TinkError:
        raise InvalidWrappedKeyError("wrapped data key is not valid") from None
    return Keyring(aead_keyset=aead_keyset, mac_keyset=mac_keyset)


def _split(wrapped: bytes) -> tuple[bytes, bytes]:
    if not wrapped or wrapped[0] != VERSION:
        raise InvalidWrappedKeyError("unknown wrapped data key version")
    parts: list[bytes] = []
    pos = 1
    for _ in range(2):
        if pos + _LEN.size > len(wrapped):
            raise InvalidWrappedKeyError("wrapped data key is truncated")
        (length,) = _LEN.unpack_from(wrapped, pos)
        pos += _LEN.size
        if pos + length > len(wrapped):
            raise InvalidWrappedKeyError("wrapped data key is truncated")
        parts.append(wrapped[pos : pos + length])
        pos += length
    if pos != len(wrapped):
        raise InvalidWrappedKeyError("wrapped data key has trailing bytes")
    return parts[0], parts[1]
