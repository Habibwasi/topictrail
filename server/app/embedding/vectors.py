"""How embeddings are stored (BAC-45 R-15). Pure.

- `embedding`: the float32 values, little-endian (384 dims → 1536 B).
- `embedding_bin`: 1 bit per dimension, set when the value minus the model's fixed centre
  vector is > 0, packed most significant bit first (384 dims → 48 B). Without centring,
  e5 vectors share one dominant direction and most bits are the same for every text
  (BAC-45 step 1), which makes the Hamming pre-filter much weaker.
"""

from collections.abc import Sequence

import numpy as np

_F32 = np.dtype("<f4")


def to_bytes(vector: Sequence[float] | np.ndarray, dim: int) -> bytes:
    values = np.asarray(vector, dtype=_F32)
    if values.shape != (dim,):
        raise ValueError(f"expected {dim} values, got shape {values.shape}")
    if not np.isfinite(values).all():
        raise ValueError("embedding contains a non-finite value")
    return values.tobytes()


def from_bytes(data: bytes, dim: int) -> np.ndarray:
    if len(data) != dim * _F32.itemsize:
        raise ValueError(f"expected {dim * _F32.itemsize} bytes, got {len(data)}")
    return np.frombuffer(data, dtype=_F32).copy()


def binarize(vector: Sequence[float] | np.ndarray, centre: np.ndarray | None = None) -> bytes:
    values = np.asarray(vector, dtype=np.float32)
    if values.ndim != 1 or values.size % 8:
        raise ValueError("dimension must be a multiple of 8")
    if centre is not None:
        if centre.shape != values.shape:
            raise ValueError("centre has the wrong dimension")
        values = values - centre
    return np.packbits(values > 0).tobytes()
