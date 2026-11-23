"""In-memory fake of the Cloud KMS client calls the BAC-47 backend uses.

Behaves like Cloud KMS where our code depends on it (checked by the opt-in live test):
- raises the real `google.api_core.exceptions` types: `AlreadyExists` on a second create,
  `NotFound` for an unknown key or version, `FailedPrecondition` when a version is not
  enabled (scheduled for destruction, destroyed, disabled), `InvalidArgument` for a wrong
  ciphertext, wrong associated data or a request checksum mismatch;
- encrypt uses the primary version; the ciphertext records which version made it;
- encryption is real Tink AES-GCM, so wrong associated data really fails;
- fills and verifies CRC32C fields the way the service does.

Test hooks: `fail(method, exc)` queues an exception for the next call of that method;
`tamper(method, **fields)` overrides fields of that method's next responses; `requests`
records every call as `(method, request)`.
"""

import struct
import threading
from collections import defaultdict
from dataclasses import dataclass, field

import google_crc32c
import tink
from google.api_core import exceptions as gexc
from google.cloud import kms
from tink import aead

aead.register()

State = kms.CryptoKeyVersion.CryptoKeyVersionState
_VERSION = struct.Struct(">I")


def crc32c(data: bytes) -> int:
    return google_crc32c.value(data)


@dataclass
class _Version:
    state: State
    primitive: aead.Aead


@dataclass
class _Key:
    crypto_key: kms.CryptoKey
    versions: dict[int, _Version] = field(default_factory=dict)
    primary: int = 1


class FakeKms:
    def __init__(self) -> None:
        self._keys: dict[str, _Key] = {}
        self._lock = threading.Lock()
        self._failures: dict[str, list[Exception]] = defaultdict(list)
        self._tamper: dict[str, dict] = {}
        self.requests: list[tuple[str, object]] = []

    # --- test hooks ---

    def fail(self, method: str, *excs: Exception) -> None:
        self._failures[method].extend(excs)

    def tamper(self, method: str, **fields) -> None:
        self._tamper[method] = fields

    def add_version(self, key_name: str, *, primary: bool = True) -> int:
        with self._lock:
            key = self._keys[key_name]
            vid = max(key.versions) + 1
            key.versions[vid] = _new_version()
            if primary:
                key.primary = vid
            return vid

    def set_state(self, key_name: str, version: int, state: State) -> None:
        with self._lock:
            self._keys[key_name].versions[version].state = state

    def key_names(self) -> list[str]:
        return list(self._keys)

    def calls(self, method: str) -> list:
        return [req for m, req in self.requests if m == method]

    # --- the client surface ---

    def create_crypto_key(self, request=None, **_):
        req = kms.CreateCryptoKeyRequest(request)
        self._enter("create_crypto_key", req)
        name = f"{req.parent}/cryptoKeys/{req.crypto_key_id}"
        with self._lock:
            if name in self._keys:
                raise gexc.AlreadyExists(f"CryptoKey {name} already exists.")
            ck = kms.CryptoKey(req.crypto_key)
            ck.name = name
            if not ck.destroy_scheduled_duration:
                ck.destroy_scheduled_duration = {"seconds": 30 * 86400}
            self._keys[name] = _Key(crypto_key=ck, versions={1: _new_version()})
            return self._crypto_key(name)

    def get_crypto_key(self, request=None, **_):
        req = kms.GetCryptoKeyRequest(request)
        self._enter("get_crypto_key", req)
        with self._lock:
            self._key(req.name)
            return self._crypto_key(req.name)

    def list_crypto_key_versions(self, request=None, **_):
        req = kms.ListCryptoKeyVersionsRequest(request)
        self._enter("list_crypto_key_versions", req)
        with self._lock:
            key = self._key(req.parent)
            return [self._version_proto(req.parent, vid, v) for vid, v in key.versions.items()]

    def destroy_crypto_key_version(self, request=None, **_):
        req = kms.DestroyCryptoKeyVersionRequest(request)
        self._enter("destroy_crypto_key_version", req)
        key_name, _, vid = req.name.rpartition("/cryptoKeyVersions/")
        with self._lock:
            version = self._key(key_name).versions.get(int(vid)) if vid.isdigit() else None
            if version is None:
                raise gexc.NotFound(f"CryptoKeyVersion {req.name} not found.")
            if version.state not in (State.ENABLED, State.DISABLED):
                raise gexc.FailedPrecondition(f"{req.name} is not in state ENABLED or DISABLED.")
            version.state = State.DESTROY_SCHEDULED
            return self._version_proto(key_name, int(vid), version)

    def encrypt(self, request=None, **_):
        req = kms.EncryptRequest(request)
        self._enter("encrypt", req)
        _check_crc(req.plaintext, req.plaintext_crc32c, "plaintext")
        aad = req.additional_authenticated_data
        _check_crc(aad, req.additional_authenticated_data_crc32c, "additional_authenticated_data")
        with self._lock:
            key = self._key(req.name)
            version = key.versions[key.primary]
            _require_enabled(req.name, version)
            ct = _VERSION.pack(key.primary) + version.primitive.encrypt(req.plaintext, aad)
        resp = kms.EncryptResponse(
            name=f"{req.name}/cryptoKeyVersions/{key.primary}",
            ciphertext=ct,
            ciphertext_crc32c=crc32c(ct),
            verified_plaintext_crc32c=req.plaintext_crc32c is not None,
            verified_additional_authenticated_data_crc32c=(
                req.additional_authenticated_data_crc32c is not None
            ),
        )
        return self._tampered("encrypt", resp)

    def decrypt(self, request=None, **_):
        req = kms.DecryptRequest(request)
        self._enter("decrypt", req)
        _check_crc(req.ciphertext, req.ciphertext_crc32c, "ciphertext")
        aad = req.additional_authenticated_data
        _check_crc(aad, req.additional_authenticated_data_crc32c, "additional_authenticated_data")
        with self._lock:
            key = self._key(req.name)
            if len(req.ciphertext) < _VERSION.size:
                raise gexc.InvalidArgument("Decryption failed: the ciphertext is invalid.")
            (vid,) = _VERSION.unpack_from(req.ciphertext)
            version = key.versions.get(vid)
            if version is None:
                raise gexc.InvalidArgument("Decryption failed: the ciphertext is invalid.")
            _require_enabled(f"{req.name}/cryptoKeyVersions/{vid}", version)
            try:
                pt = version.primitive.decrypt(req.ciphertext[_VERSION.size :], aad)
            except tink.TinkError:
                raise gexc.InvalidArgument(
                    "Decryption failed: the ciphertext is invalid."
                ) from None
        resp = kms.DecryptResponse(plaintext=pt, plaintext_crc32c=crc32c(pt))
        return self._tampered("decrypt", resp)

    # --- internals ---

    def _enter(self, method: str, req) -> None:
        self.requests.append((method, req))
        if self._failures[method]:
            raise self._failures[method].pop(0)

    def _key(self, name: str) -> _Key:
        key = self._keys.get(name)
        if key is None:
            raise gexc.NotFound(f"CryptoKey {name} not found.")
        return key

    def _crypto_key(self, name: str) -> kms.CryptoKey:
        key = self._keys[name]
        ck = kms.CryptoKey(key.crypto_key)
        ck.primary = self._version_proto(name, key.primary, key.versions[key.primary])
        return ck

    @staticmethod
    def _version_proto(key_name: str, vid: int, version: _Version) -> kms.CryptoKeyVersion:
        return kms.CryptoKeyVersion(name=f"{key_name}/cryptoKeyVersions/{vid}", state=version.state)

    def _tampered(self, method: str, resp):
        for name, value in self._tamper.get(method, {}).items():
            setattr(resp, name, value)
        return resp


def _new_version() -> _Version:
    handle = tink.new_keyset_handle(aead.aead_key_templates.AES256_GCM)
    return _Version(state=State.ENABLED, primitive=handle.primitive(aead.Aead))


def _check_crc(data: bytes, given: int | None, field_name: str) -> None:
    if given is not None and given != crc32c(data):
        raise gexc.InvalidArgument(f"The checksum in field {field_name}_crc32c did not match.")


def _require_enabled(name: str, version: _Version) -> None:
    if version.state != State.ENABLED:
        raise gexc.FailedPrecondition(
            f"{name} is not enabled, current state is: {version.state.name}."
        )
