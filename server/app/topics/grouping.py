"""What both algorithms return (R-7). Pure."""

from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class Cluster:
    """Members with their score in [0, 1], best first, ties by item ID."""

    members: tuple[tuple[UUID, float], ...]

    @property
    def item_ids(self) -> frozenset[UUID]:
        return frozenset(item_id for item_id, _ in self.members)


@dataclass(frozen=True)
class Grouping:
    clusters: tuple[Cluster, ...]  # largest first, ties by smallest member ID
    unassigned: tuple[UUID, ...]  # outliers (R-16), sorted


def build(ids: list[UUID], labels: list[int], scores: list[float]) -> Grouping:
    """Grouping from one label per item (`-1` = outlier) and one score per item."""
    groups: dict[int, list[tuple[UUID, float]]] = {}
    outliers = []
    for item_id, label, score in zip(ids, labels, scores, strict=True):
        if label < 0:
            outliers.append(item_id)
        else:
            groups.setdefault(label, []).append((item_id, min(1.0, max(0.0, float(score)))))
    clusters = [
        Cluster(tuple(sorted(members, key=lambda m: (-m[1], m[0])))) for members in groups.values()
    ]
    clusters.sort(key=lambda c: (-len(c.members), min(c.item_ids)))
    return Grouping(tuple(clusters), tuple(sorted(outliers)))
