"""The k-means baseline (R-8). Pure; scikit-learn is imported on first use (R-9a)."""

from uuid import UUID

import numpy as np

from .grouping import Grouping, build
from .version import K_MAX, SEED


def k_range(n: int) -> range:
    return range(2, min(K_MAX, n // 5) + 1)


def group(ids: list[UUID], matrix: np.ndarray, seed: int = SEED) -> Grouping:
    """Cosine k-means: k-means on the normalised vectors, `k` by the best silhouette.

    Every item is assigned; its score is its cosine to its cluster's centroid, clipped to
    [0, 1]. With too few items for two clusters of five, everything is one cluster.
    """
    from sklearn.cluster import KMeans
    from sklearn.metrics import silhouette_score

    n = len(ids)
    if n == 0:
        return Grouping((), ())
    best: tuple[float, np.ndarray, np.ndarray] | None = None
    for k in k_range(n):
        model = KMeans(n_clusters=k, n_init=10, random_state=seed).fit(matrix)
        if len(set(model.labels_.tolist())) < 2:
            continue
        score = float(silhouette_score(matrix, model.labels_, metric="cosine"))
        if best is None or score > best[0]:
            best = (score, model.labels_, model.cluster_centers_)
    if best is None:
        labels = np.zeros(n, dtype=int)
        centres = matrix.mean(axis=0, keepdims=True)
    else:
        _, labels, centres = best
    centres = centres / np.maximum(np.linalg.norm(centres, axis=1, keepdims=True), 1e-12)
    scores = np.einsum("ij,ij->i", matrix, centres[labels])
    return build(ids, labels.tolist(), scores.tolist())
