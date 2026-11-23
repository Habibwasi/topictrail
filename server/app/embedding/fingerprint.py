"""`content_chunks.content_fingerprint` (BAC-45 R-16). Pure.

A keyed hash: an unkeyed hash of a short title could be reversed by trying candidate
titles. `mac` is the user's HMAC-SHA256 (`UserCipher.mac`), the same key as `urlHash`;
the "chunk|" prefix keeps the two uses apart.
"""

from collections.abc import Callable

from .chunker import CHUNKER_VERSION


def compute(mac: Callable[[bytes], bytes], origin: str, text: str) -> str:
    return mac(f"chunk|{CHUNKER_VERSION}|{origin}|{text}".encode()).hex()
