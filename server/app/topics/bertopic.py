"""BERTopic on our own item vectors (R-9, Decision 2). Pure.

The only module that imports `bertopic`, `umap` and `hdbscan` (R-11), and only inside
`group`, so importing this module stays cheap (R-9a). BERTopic gets the vectors BAC-45
already stored (`embeddings=`) and no embedding model, so it never needs PyTorch. Its
clusters are used; its own topic words are not: names come from `naming` for both
algorithms (R-10). So BERTopic gets placeholder documents (`item0`, `item1`, …) instead of
captured text: it still needs a vocabulary to fit, and its c-TF-IDF fails on one with a
single word (`scipy.sparse.diags` on a scalar, found in step 3).
"""

from uuid import UUID

import numpy as np

from .grouping import Grouping, build
from .version import SEED, UMAP_COMPONENTS, UMAP_NEIGHBOURS, min_cluster_size


def group(ids: list[UUID], matrix: np.ndarray, seed: int = SEED) -> Grouping:
    """UMAP to 5 dimensions, HDBSCAN, fixed seed. HDBSCAN's outliers stay unassigned
    (R-16); a member's score is HDBSCAN's membership probability."""
    from bertopic import BERTopic
    from hdbscan import HDBSCAN
    from sklearn.feature_extraction.text import CountVectorizer
    from umap import UMAP

    n = len(ids)
    if n == 0:
        return Grouping((), ())
    model = BERTopic(
        embedding_model=None,
        umap_model=UMAP(
            n_neighbors=min(UMAP_NEIGHBOURS, n - 1),
            n_components=min(UMAP_COMPONENTS, n - 2),
            metric="cosine",
            min_dist=0.0,
            random_state=seed,
        ),
        hdbscan_model=HDBSCAN(
            min_cluster_size=min_cluster_size(n), metric="euclidean", prediction_data=True
        ),
        # BERTopic needs a vocabulary to fit; its words are discarded (names: `naming`).
        vectorizer_model=CountVectorizer(token_pattern=r"(?u)\b\w+\b"),
        calculate_probabilities=False,
        verbose=False,
    )
    placeholders = [f"item{index}" for index in range(n)]
    labels, probabilities = model.fit_transform(placeholders, embeddings=np.asarray(matrix))
    scores = (
        np.asarray(probabilities, dtype=float).reshape(-1)
        if probabilities is not None
        else np.ones(n)
    )
    return build(ids, [int(label) for label in labels], scores.tolist())
