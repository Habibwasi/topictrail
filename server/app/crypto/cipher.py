"""Field encryption and `urlHash` for one user."""

from uuid import UUID

import tink
from tink import aead, mac

from .errors import DecryptionError
from .keyring import Keyring

AD_PREFIX = "topictrail/v1"


def associated_data(user_id: UUID, table: str, row_id: UUID, field: str) -> bytes:
    """Context every ciphertext is bound to (R-8, decision 2)."""
    for name, value in (("table", table), ("field", field)):
        if not value or "|" in value:
            raise ValueError(f"{name} must be non-empty and must not contain '|'")
    return f"{AD_PREFIX}|{UUID(str(user_id))}|{table}|{UUID(str(row_id))}|{field}".encode()


class UserCipher:
    """Encrypts and decrypts one user's fields and computes their `urlHash`.

    Created by `open_user`. The module does not keep instances; the caller drops it when
    the request is done (R-13).
    """

    def __init__(self, user_id: UUID, keyring: Keyring) -> None:
        self.user_id = UUID(str(user_id))
        self._aead = keyring.aead_keyset.primitive(aead.Aead)
        self._mac = keyring.mac_keyset.primitive(mac.Mac)

    def encrypt_bytes(
        self, value: bytes | None, *, table: str, row_id: UUID, field: str
    ) -> bytes | None:
        if value is None:
            return None
        return self._aead.encrypt(value, associated_data(self.user_id, table, row_id, field))

    def decrypt_bytes(
        self, value: bytes | None, *, table: str, row_id: UUID, field: str
    ) -> bytes | None:
        if value is None:
            return None
        ad = associated_data(self.user_id, table, row_id, field)
        try:
            return self._aead.decrypt(value, ad)
        except tink.TinkError:
            raise DecryptionError("could not decrypt value") from None

    def encrypt_str(
        self, value: str | None, *, table: str, row_id: UUID, field: str
    ) -> bytes | None:
        if value is None:
            return None
        return self.encrypt_bytes(value.encode(), table=table, row_id=row_id, field=field)

    def decrypt_str(
        self, value: bytes | None, *, table: str, row_id: UUID, field: str
    ) -> str | None:
        plain = self.decrypt_bytes(value, table=table, row_id=row_id, field=field)
        return None if plain is None else plain.decode()

    def url_hash(self, normalized_url: str) -> bytes:
        """HMAC-SHA256 of the already-normalized URL under this user's key (R-10)."""
        return self._mac.compute_mac(normalized_url.encode())

    def mac(self, data: bytes) -> bytes:
        """HMAC-SHA256 under this user's key, for other keyed hashes (BAC-45 fingerprint).

        Callers prefix `data` with their purpose so it can never equal a `url_hash` input.
        """
        return self._mac.compute_mac(data)
