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


class InvalidWrappedKeyError(CryptoError):
    """A wrapped data-key value is malformed (unknown version or bad framing)."""
