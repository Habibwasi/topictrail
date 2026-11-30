"""Keep topic IDs stable across rebuilds (R-14, Decision 4). Pure."""

from collections.abc import Mapping, Sequence
from uuid import UUID

from .version import MATCH_MIN


def jaccard(a: frozenset[UUID], b: frozenset[UUID]) -> float:
    union = len(a | b)
    return len(a & b) / union if union else 0.0


def match(
    old: Mapping[UUID, frozenset[UUID]], new: Sequence[frozenset[UUID]], minimum: float = MATCH_MIN
) -> list[UUID | None]:
    """For each new cluster, the old topic whose members overlap it most with Jaccard >=
    `minimum`, or None. Best pairs first; each old topic is used at most once. Ties by old
    topic ID, then by cluster position, so the result is deterministic."""
    pairs = sorted(
        (
            (-score, old_id, index)
            for index, members in enumerate(new)
            for old_id, old_members in old.items()
            if (score := jaccard(members, old_members)) >= minimum
        ),
    )
    result: list[UUID | None] = [None] * len(new)
    used: set[UUID] = set()
    for _, old_id, index in pairs:
        if result[index] is None and old_id not in used:
            result[index] = old_id
            used.add(old_id)
    return result
