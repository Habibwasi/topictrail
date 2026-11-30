"""Item vectors (R-4). Pure."""

from collections.abc import Iterable
from uuid import UUID

import numpy as np


def item_vectors(chunks: Iterable[tuple[UUID, np.ndarray]]) -> tuple[list[UUID], np.ndarray]:
    """The mean of each item's chunk vectors, L2-normalised; items sorted by ID, so the order
    never depends on how the rows arrived (R-15)."""
    sums: dict[UUID, np.ndarray] = {}
    for item_id, vector in chunks:
        vector = np.asarray(vector, dtype=np.float64)
        sums[item_id] = sums[item_id] + vector if item_id in sums else vector.copy()
    ids = sorted(sums)
    if not ids:
        return [], np.zeros((0, 0), dtype=np.float32)
    matrix = np.vstack([sums[i] for i in ids])
    norms = np.linalg.norm(matrix, axis=1, keepdims=True)
    norms[norms == 0] = 1.0
    return ids, (matrix / norms).astype(np.float32)
