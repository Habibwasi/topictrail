"""Per-user key-encryption keys (KEKs).

In production each user's KEK is a Cloud KMS key. `KeyEncryptionKeys` lists only the
operations Cloud KMS offers (create, encrypt, decrypt, destroy), so the Cloud KMS backend
(`gcp_kms.CloudKmsKeyEncryptionKeys`, BAC-47) replaces the local stand-in without changing
callers (R-12). `app/config.py` chooses between them.

`LocalKeyEncryptionKeys` is for development and tests only. It keeps each user's KEK
as an unencrypted Tink keyset file, playing the part of the KMS hardware. Never use it
with real user data.
"""

import os
import re
from pathlib import Path
from typing import Protocol
from uuid import UUID, uuid4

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
        self._dir.mkdir(mode=0o700, parents=True, exist_ok=True)
        self._dir.chmod(0o700)

    def create_key(self, user_id: UUID) -> str:
        """Create the user's KEK, or return the name of the one that already exists.

        Idempotent so a retry after a lost result (or two racing creators) ends with one
        key; the KEK only wraps data keys, which are generated fresh by each caller. A
        destroyed key is never recreated. Cloud KMS equivalent: create with a fixed key
        id and treat ALREADY_EXISTS as success.
        """
        stem = f"user-{UUID(str(user_id))}"
        key_file, tombstone = self._paths(stem)
        if tombstone.exists():
            raise KeyDestroyedError("the key for this user was destroyed")
        if not key_file.exists():
            handle = tink.new_keyset_handle(aead.aead_key_templates.AES256_GCM)
            data = tink.proto_keyset_format.serialize(handle, secret_key_access.TOKEN)
            tmp = self._dir / f"{stem}.{os.getpid()}.{uuid4().hex}.tmp"
            try:
                fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                with os.fdopen(fd, "wb") as f:
                    if tombstone.exists():  # destruction may already have swept the directory
                        raise KeyDestroyedError("the key for this user was destroyed")
                    f.write(data)
                try:
                    os.link(tmp, key_file)  # atomic; refuses to overwrite a key that won the race
                except FileExistsError:
                    pass
                except FileNotFoundError:
                    if tombstone.exists():  # destruction may have removed this temporary file
                        raise KeyDestroyedError("the key for this user was destroyed") from None
                    raise
            finally:
                tmp.unlink(missing_ok=True)
            if tombstone.exists():  # destroyed while we were creating
                key_file.unlink(missing_ok=True)
                raise KeyDestroyedError("the key for this user was destroyed")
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
        stem = self._stem(key_name)
        key_file, tombstone = self._paths(stem)
        if key_file.exists():
            tombstone.touch(mode=0o600)
        elif not tombstone.exists():
            raise UnknownKeyError("no such key")
        # An interrupted creator may have left a hard link to the published key.
        for entry in self._dir.iterdir():
            if entry.name.startswith(f"{stem}.") and entry.suffix == ".tmp":
                entry.unlink(missing_ok=True)
        key_file.unlink(missing_ok=True)

    def _primitive(self, key_name: str) -> aead.Aead:
        key_file, tombstone = self._paths(self._stem(key_name))
        if tombstone.exists():
            raise KeyDestroyedError("this key has been destroyed")
        try:
            data = key_file.read_bytes()
        except FileNotFoundError:
            if tombstone.exists():
                raise KeyDestroyedError("this key has been destroyed") from None
            raise UnknownKeyError("no such key") from None
        handle = tink.proto_keyset_format.parse(data, secret_key_access.TOKEN)
        return handle.primitive(aead.Aead)

    @staticmethod
    def _stem(key_name: str) -> str:
        match = _LOCAL_NAME.match(key_name)
        if match is None:
            raise UnknownKeyError("not a local key name")
        return match.group(1)

    def _paths(self, stem: str) -> tuple[Path, Path]:
        return self._dir / f"{stem}.key", self._dir / f"{stem}.destroyed"
