"""Per-user key-encryption keys (KEKs).

In production each user's KEK is a Cloud KMS key. `KeyEncryptionKeys` lists only the
operations Cloud KMS offers (create, encrypt, decrypt, destroy), so a Cloud KMS
adapter can replace the local stand-in without changing callers (R-12).

`LocalKeyEncryptionKeys` is for development and tests only. It keeps each user's KEK
as an unencrypted Tink keyset file, playing the part of the KMS hardware. Never use it
with real user data.
"""

import os
import re
from pathlib import Path
from typing import Protocol
from uuid import UUID

import tink
from tink import aead, secret_key_access

from .errors import DecryptionError, KeyDestroyedError, UnknownKeyError

aead.register()

_LOCAL_PREFIX = "local/keyRings/topictrail/cryptoKeys/"
_LOCAL_NAME = re.compile(r"^local/keyRings/topictrail/cryptoKeys/(user-[0-9a-f-]{36})$")


class KeyEncryptionKeys(Protocol):
    """The KEK operations the encryption module needs (all available in Cloud KMS)."""

    def create_key(self, user_id: UUID) -> str:
        """Create a new KEK for this user and return its key name."""
        ...

    def wrap(self, key_name: str, plaintext: bytes, associated_data: bytes) -> bytes:
        """Encrypt `plaintext` with the KEK."""
        ...

    def unwrap(self, key_name: str, ciphertext: bytes, associated_data: bytes) -> bytes:
        """Decrypt `ciphertext` with the KEK.

        Raises `KeyDestroyedError` if the key was destroyed, `UnknownKeyError` if it never
        existed and `DecryptionError` if the ciphertext or associated data don't match.
        """
        ...

    def destroy(self, key_name: str) -> None:
        """Make the KEK permanently unusable for unwrapping."""
        ...


class LocalKeyEncryptionKeys:
    """Local stand-in for Cloud KMS: one Tink AES-256-GCM keyset file per user.

    `destroy` deletes the key file and leaves a tombstone without key material, so a
    destroyed key can be told apart from a key that never existed.
    """

    def __init__(self, directory: Path | str) -> None:
        self._dir = Path(directory)
        self._dir.mkdir(parents=True, exist_ok=True)

    def create_key(self, user_id: UUID) -> str:
        stem = f"user-{UUID(str(user_id))}"
        key_file, tombstone = self._paths(stem)
        if key_file.exists() or tombstone.exists():
            raise ValueError("a key for this user already exists or was destroyed")
        handle = tink.new_keyset_handle(aead.aead_key_templates.AES256_GCM)
        data = tink.proto_keyset_format.serialize(handle, secret_key_access.TOKEN)
        tmp = key_file.with_suffix(".tmp")
        tmp.write_bytes(data)
        os.replace(tmp, key_file)
        return _LOCAL_PREFIX + stem

    def wrap(self, key_name: str, plaintext: bytes, associated_data: bytes) -> bytes:
        return self._primitive(key_name).encrypt(plaintext, associated_data)

    def unwrap(self, key_name: str, ciphertext: bytes, associated_data: bytes) -> bytes:
        primitive = self._primitive(key_name)
        try:
            return primitive.decrypt(ciphertext, associated_data)
        except tink.TinkError:
            raise DecryptionError("could not unwrap with this key") from None

    def destroy(self, key_name: str) -> None:
        key_file, tombstone = self._paths(self._stem(key_name))
        if not key_file.exists():
            if tombstone.exists():
                return
            raise UnknownKeyError("no such key")
        tombstone.touch()
        key_file.unlink()

    def _primitive(self, key_name: str) -> aead.Aead:
        key_file, tombstone = self._paths(self._stem(key_name))
        if tombstone.exists():
            raise KeyDestroyedError("this key has been destroyed")
        if not key_file.exists():
            raise UnknownKeyError("no such key")
        handle = tink.proto_keyset_format.parse(key_file.read_bytes(), secret_key_access.TOKEN)
        return handle.primitive(aead.Aead)

    @staticmethod
    def _stem(key_name: str) -> str:
        match = _LOCAL_NAME.match(key_name)
        if match is None:
            raise UnknownKeyError("not a local key name")
        return match.group(1)

    def _paths(self, stem: str) -> tuple[Path, Path]:
        return self._dir / f"{stem}.key", self._dir / f"{stem}.destroyed"
