"""Warm numba's cache at image build time: `python -m app.topics.warm` (BAC-57 R-9a). Pure.

UMAP and pynndescent are compiled by numba on first use, about 34 s on one CPU. Running one
small grouping of synthetic vectors (no captured data) during the Docker build writes the
compiled code to `NUMBA_CACHE_DIR`, so the first regroup after a cold start doesn't pay it.
"""

import time

import numpy as np

from . import bertopic, kmeans

ITEMS = 200


def synthetic(n: int = ITEMS, seed: int = 0) -> tuple[list, np.ndarray]:
    from uuid import UUID

    rng = np.random.default_rng(seed)
    centres = rng.normal(size=(8, 384))
    rows = centres[rng.integers(0, 8, size=n)] + rng.normal(scale=1.6, size=(n, 384))
    rows /= np.linalg.norm(rows, axis=1, keepdims=True)
    return [UUID(int=i + 1) for i in range(n)], rows.astype(np.float32)


def run() -> float:
    started = time.monotonic()
    ids, matrix = synthetic()
    bertopic.group(ids, matrix)
    kmeans.group(ids, matrix)
    return time.monotonic() - started


if __name__ == "__main__":
    print(f"warmed topic grouping in {run():.1f} s")
