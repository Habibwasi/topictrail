"""Topic grouping parameters (BAC-57). Proposed values; BAC-65 may tune them.

Changing a value that changes the result raises `TOPICS_VERSION`, so every user is regrouped
and the sweep retries users it gave up on (R-15, R-19).
"""

TOPICS_VERSION = "topics-1"

ALGORITHMS = ("bertopic", "kmeans")
MIN_ITEMS = 10  # R-6: fewer input items give no topics
MAX_ITEMS = 3000  # R-20: most recently captured items grouped per run (step 1, 888 MB at 5 000)
K_MAX = 20  # R-8: largest k tried by k-means
SEED = 42  # R-8, R-9, R-15: fixed, so the same input gives the same topics
MATCH_MIN = 0.5  # R-14: Jaccard overlap at which a new cluster keeps an old topic's ID
NAME_TERMS = 3  # R-10
NAME_MAX = 100  # R-10: characters
UMAP_NEIGHBOURS = 15  # R-9
UMAP_COMPONENTS = 5  # R-9


def min_cluster_size(n: int) -> int:
    """R-9: HDBSCAN's smallest cluster for `n` items."""
    return max(3, n // 50)
