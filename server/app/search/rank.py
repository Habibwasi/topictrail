"""Scores, the best chunk per item and rank fusion (R-7, R-12, R-13). Pure.

Every ranker, whatever its mode, returns `RankedItem`s best first with ties broken by item
ID, so the modes can be paged, compared and fused the same way (R-11, R-12).
"""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from uuid import UUID

import numpy as np

RRF_K = 60  # Decision 5


@dataclass(frozen=True)
class MatchedChunk:
    """The chunk behind an item's score; its text is decrypted only for the page (R-7)."""

    chunk_id: UUID
    position: int
    text_origin: str  # TITLE or DESCRIPTION


@dataclass(frozen=True)
class ScoredChunk:
    item_id: UUID
    score: float
    chunk: MatchedChunk


@dataclass(frozen=True)
class RankedItem:
    item_id: UUID
    score: float
    matched_chunk: MatchedChunk | None


def cosine(query: np.ndarray, matrix: np.ndarray) -> np.ndarray:
    """Cosine of `query` with each row of `matrix` (a zero vector scores 0)."""
    if matrix.size == 0:
        return np.zeros(0, dtype=np.float64)
    q = np.asarray(query, dtype=np.float64)
    m = np.asarray(matrix, dtype=np.float64)
    norms = np.linalg.norm(m, axis=1) * np.linalg.norm(q)
    dots = m @ q
    return np.divide(dots, norms, out=np.zeros_like(dots), where=norms > 0)


def best_per_item(scored: Iterable[ScoredChunk]) -> list[RankedItem]:
    """One entry per item: its best chunk's score and that chunk (R-7).

    Equal chunk scores within an item keep the chunk with the lower ID. Items are ordered by
    score, highest first, then by item ID.
    """
    best: dict[UUID, ScoredChunk] = {}
    for entry in scored:
        current = best.get(entry.item_id)
        if (
            current is None
            or entry.score > current.score
            or (entry.score == current.score and entry.chunk.chunk_id < current.chunk.chunk_id)
        ):
            best[entry.item_id] = entry
    return ordered(RankedItem(e.item_id, e.score, e.chunk) for e in best.values())


def ordered(items: Iterable[RankedItem]) -> list[RankedItem]:
    """Highest score first, ties by item ID (R-7, R-12)."""
    return sorted(items, key=lambda r: (-r.score, r.item_id))


def fuse_rrf(rankings: Sequence[Sequence[RankedItem]], k: int = RRF_K) -> list[RankedItem]:
    """Reciprocal Rank Fusion (R-13): an item scores the sum of `1 / (k + rank)` over the
    lists it is in, rank counted from 1. Only ranks are used, so the lists' own scores never
    need to share a scale (Decision 5). `matched_chunk` comes from the first list that has
    one for the item; keyword rankings carry None, so it is the semantic list's chunk.
    """
    scores: dict[UUID, float] = {}
    chunks: dict[UUID, MatchedChunk] = {}
    for ranking in rankings:
        for rank, entry in enumerate(ranking, start=1):
            scores[entry.item_id] = scores.get(entry.item_id, 0.0) + 1.0 / (k + rank)
            if entry.matched_chunk is not None and entry.item_id not in chunks:
                chunks[entry.item_id] = entry.matched_chunk
    return ordered(RankedItem(item_id, s, chunks.get(item_id)) for item_id, s in scores.items())
