"""Step 1 of semantic search: rank chunks by Hamming distance to the query bits (R-6). Pure."""

from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

import numpy as np


@dataclass(frozen=True)
class BitRow:
    chunk_id: UUID
    item_id: UUID
    bits: bytes


def distances(query_bits: bytes, rows: Sequence[bytes]) -> np.ndarray:
    """The number of differing bits between `query_bits` and each row (same length)."""
    if not rows:
        return np.zeros(0, dtype=np.int64)
    width = len(query_bits)
    if any(len(bits) != width for bits in rows):
        raise ValueError("every row must have as many bytes as the query")
    matrix = np.frombuffer(b"".join(rows), dtype=np.uint8).reshape(len(rows), width)
    query = np.frombuffer(query_bits, dtype=np.uint8)
    return np.unpackbits(matrix ^ query, axis=1).sum(axis=1, dtype=np.int64)


def top_k(query_bits: bytes, rows: Sequence[BitRow], k: int) -> list[tuple[BitRow, int]]:
    """The `k` rows nearest to `query_bits`, nearest first, equal distances by chunk ID."""
    if k <= 0:
        return []
    found = distances(query_bits, [row.bits for row in rows])
    order = sorted(range(len(rows)), key=lambda i: (int(found[i]), rows[i].chunk_id))
    return [(rows[i], int(found[i])) for i in order[:k]]
