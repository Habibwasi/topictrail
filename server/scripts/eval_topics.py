"""Compare k-means and BERTopic on the labelled synthetic set (BAC-57 R-27a). No database.

    TOPICTRAIL_MODEL_DIR=<folder> python scripts/eval_topics.py
    python scripts/eval_topics.py --fake      # smoke run: the numbers mean nothing

Embeds `tests/fixtures/topics_eval/items.json` with the real model (chunks as BAC-45 makes
them, item vector = mean of its chunks, R-4), groups with both algorithms and prints
homogeneity, completeness and V-measure against the true labels. Outliers count as one extra
cluster (label -1), so leaving items out is not free. Synthetic data only.
"""

import argparse
import json
import sys
import time
from pathlib import Path
from uuid import UUID

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.embedding.chunker import chunk_item  # noqa: E402
from app.topics import bertopic, kmeans, naming, vectors  # noqa: E402

FIXTURE = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "topics_eval" / "items.json"


def get_embedder(fake: bool):
    if fake:
        from app.embedding.fake import FakeEmbedder

        return FakeEmbedder()
    from app.embedding.model import get_embedder as load

    return load()


def load_items() -> list[dict]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))["items"]


def item_vectors(embedder, items: list[dict]) -> tuple[list[UUID], np.ndarray]:
    rows = []
    for index, item in enumerate(items):
        item_id = UUID(int=index + 1)
        pieces = chunk_item(item["title"], item.get("description"), embedder.token_spans)
        matrix = embedder.embed_passages([p.text for p in pieces])
        rows += [(item_id, vector) for vector in matrix]
    return vectors.item_vectors(rows)


def score(ids: list[UUID], truth: dict[UUID, str], grouping) -> dict:
    from sklearn.metrics import homogeneity_completeness_v_measure

    predicted = {i: -1 for i in grouping.unassigned}
    for number, cluster in enumerate(grouping.clusters):
        for item_id, _ in cluster.members:
            predicted[item_id] = number
    h, c, v = homogeneity_completeness_v_measure(
        [truth[i] for i in ids], [predicted[i] for i in ids]
    )
    return {
        "topics": len(grouping.clusters),
        "outlier_share": round(len(grouping.unassigned) / len(ids), 3),
        "homogeneity": round(h, 3),
        "completeness": round(c, 3),
        "v_measure": round(v, 3),
    }


def names(items: list[dict], ids: list[UUID], grouping) -> list[str]:
    text = {
        UUID(int=n + 1): f"{i['title']}\n{i.get('description') or ''}" for n, i in enumerate(items)
    }
    return naming.name_all([[text[m] for m, _ in c.members] for c in grouping.clusters])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--fake", action="store_true", help="fake embedder (smoke run)")
    args = parser.parse_args()
    items = load_items()
    embedder = get_embedder(args.fake)
    started = time.perf_counter()
    ids, matrix = item_vectors(embedder, items)
    embed_s = time.perf_counter() - started
    truth = {UUID(int=n + 1): item["label"] for n, item in enumerate(items)}
    print(f"items={len(ids)} labels={len(set(truth.values()))} embed_s={embed_s:.1f}")
    for name, run in (
        ("kmeans", lambda: kmeans.group(ids, matrix)),
        ("bertopic", lambda: bertopic.group(ids, matrix)),
    ):
        t = time.perf_counter()
        grouping = run()
        result = score(ids, truth, grouping) | {"seconds": round(time.perf_counter() - t, 1)}
        print(name, json.dumps(result))
        for topic_name, cluster in zip(names(items, ids, grouping), grouping.clusters, strict=True):
            labels = sorted({truth[m] for m, _ in cluster.members})
            print(f"  {len(cluster.members):3d}  {topic_name}  <- {', '.join(labels)}")


if __name__ == "__main__":
    main()
