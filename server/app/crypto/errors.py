"""Errors raised by the encryption module.

Messages never contain plaintext, ciphertext or key material (R-9).
"""


class CryptoError(Exception):
    """Base class for all encryption-module errors."""


class DecryptionError(CryptoError):
    """A value could not be decrypted: wrong key, wrong context or changed ciphertext."""


class KeyDestroyedError(CryptoError):
    """The user's key-encryption key has been destroyed, so their data can't be unwrapped."""


class UnknownKeyError(CryptoError):
    """No key-encryption key exists under this name."""


class KeyServiceUnavailableError(CryptoError):
    """The key service could not be used right now (outage, quota, permissions, integrity,
    or a key name that doesn't match the key configuration).

    Never means the key is destroyed or unknown: the API answers 503 and the caller may
    retry later (BAC-47 R-8).
    """


class InvalidWrappedKeyError(CryptoError):
    """A wrapped data-key value is malformed (unknown version or bad framing)."""
