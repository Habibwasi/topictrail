"""A deterministic stand-in for the model in tests (BAC-45 R-24). Pure.

Same interface as `model.E5Embedder`: whitespace tokens, and a normalised 384-dim vector
seeded by a hash of the text, so equal texts get equal vectors.
"""

import hashlib
import re

import numpy as np

from .chunker import CHUNKER_VERSION


class FakeEmbedder:
    model_id = "fake-embedder"
    dim = 384
    model_version = f"fake-1|{CHUNKER_VERSION}"

    def __init__(self) -> None:
        self.centre = np.zeros(self.dim, dtype=np.float32)
        self.calls: list[list[str]] = []

    def token_spans(self, text: str) -> list[tuple[int, int]]:
        return [m.span() for m in re.finditer(r"\S+", text)]

    def embed_passages(self, texts: list[str]) -> np.ndarray:
        self.calls.append(list(texts))
        rows = [self._vector("passage", t) for t in texts]
        return np.vstack(rows) if rows else np.zeros((0, self.dim), dtype=np.float32)

    def embed_query(self, text: str) -> np.ndarray:
        return self._vector("query", text)

    def _vector(self, kind: str, text: str) -> np.ndarray:
        seed = int.from_bytes(hashlib.sha256(f"{kind}|{text}".encode()).digest()[:8], "big")
        v = np.random.default_rng(seed).standard_normal(self.dim).astype(np.float32)
        return v / np.linalg.norm(v)
