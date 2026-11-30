"""Segmentation of a topic's items into model calls (BAC-17 R-2 to R-4, R-8). Pure.

Items are whole, never split. If they fit one call's budget, there is one segment. Otherwise
k-means over each item's mean chunk embedding makes `k` = ⌈total ÷ budget⌉ groups (fixed
seed); items without an embedding join the smallest group; a group still over budget is
split in `S` order. Too many segments: the lowest-scored items are left out and counted.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass
from uuid import UUID

import numpy as np

from . import limits


@dataclass(frozen=True)
class Item:
    item_id: UUID
    score: float  # membership score (BAC-57)
    tokens: int  # estimated, including the block overhead
    vector: np.ndarray | None = None  # mean chunk embedding, L2-normalised; None if none


@dataclass(frozen=True)
class Plan:
    segments: tuple[tuple[UUID, ...], ...]  # each in S order; segments ordered by first item
    omitted: tuple[UUID, ...]  # left out by the call cap (BAC-17 R-4)


def estimate_tokens(text: str) -> int:
    """Characters ÷ 3, rounded up: on the safe side until the model's tokenizer is known
    (BAC-17 plan §2 step 3)."""
    return math.ceil(len(text) / 3) + limits.SOURCE_OVERHEAD_TOKENS


def order(items: Sequence[Item]) -> list[Item]:
    """`S` order: membership score, highest first, then item ID (BAC-17 R-2)."""
    return sorted(items, key=lambda i: (-i.score, str(i.item_id)))


def labels(items: Sequence[Item]) -> dict[str, UUID]:
    """`S1`, `S2`, … in `S` order. The map stays on the server."""
    return {f"S{n}": item.item_id for n, item in enumerate(order(items), start=1)}


def section_limits(calls: int, sources: int) -> tuple[int, int]:
    """(min_sections, max_sections) for one segment call (BAC-17 R-8)."""
    most = min(limits.MAX_SECTIONS_PER_CALL, max(1, limits.MAX_SECTIONS_TOTAL // calls))
    least = 2 if sources > 1 and most >= 2 else 1
    return least, most


def plan(
    items: Sequence[Item],
    *,
    budget: int | None = None,
    max_calls: int | None = None,
    seed: int = limits.SEGMENT_SEED,
) -> Plan:
    budget = limits.INPUT_BUDGET_TOKENS if budget is None else budget
    max_calls = limits.MAX_CALLS if max_calls is None else max_calls
    ranked = order(items)
    kept = list(ranked)
    # Start from what can fit at all, then drop the lowest-scored one at a time.
    while sum(i.tokens for i in kept) > budget * max_calls and len(kept) > 1:
        kept.pop()
    while True:
        segments = _segments(kept, budget, seed)
        if len(segments) <= max_calls or len(kept) <= 1:
            break
        kept.pop()
    kept_ids = {i.item_id for i in kept}
    omitted = tuple(i.item_id for i in ranked if i.item_id not in kept_ids)
    return Plan(tuple(segments), omitted)


def _segments(items: list[Item], budget: int, seed: int) -> list[tuple[UUID, ...]]:
    if not items:
        return []
    position = {item.item_id: n for n, item in enumerate(items)}
    total = sum(i.tokens for i in items)
    if total <= budget:
        return [tuple(i.item_id for i in items)]
    groups = _cluster(items, math.ceil(total / budget), seed)
    for loose in (i for i in items if i.vector is None):
        smallest = min(
            groups, key=lambda g: (sum(x.tokens for x in g), position[g[0].item_id] if g else -1)
        )
        smallest.append(loose)
    out: list[tuple[UUID, ...]] = []
    for group in groups:
        group.sort(key=lambda i: position[i.item_id])
        out.extend(_split(group, budget))
    out.sort(key=lambda seg: position[seg[0]])
    return out


def _cluster(items: list[Item], k: int, seed: int) -> list[list[Item]]:
    embedded = [i for i in items if i.vector is not None]
    k = min(k, len(embedded))
    if k <= 1:
        return [embedded] if embedded else [[]]
    from sklearn.cluster import KMeans

    matrix = np.vstack([np.asarray(i.vector, dtype=np.float64) for i in embedded])
    found = KMeans(n_clusters=k, n_init=10, random_state=seed).fit(matrix).labels_
    groups: dict[int, list[Item]] = {}
    for item, label in zip(embedded, found.tolist(), strict=True):
        groups.setdefault(label, []).append(item)
    return list(groups.values())


def _split(group: list[Item], budget: int) -> list[tuple[UUID, ...]]:
    """In `S` order, a new segment whenever the next item would pass the budget. An item
    larger than the budget gets a segment of its own."""
    out: list[tuple[UUID, ...]] = []
    current: list[UUID] = []
    used = 0
    for item in group:
        if current and used + item.tokens > budget:
            out.append(tuple(current))
            current, used = [], 0
        current.append(item.item_id)
        used += item.tokens
    if current:
        out.append(tuple(current))
    return out
