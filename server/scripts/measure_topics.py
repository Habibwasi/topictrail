"""Peak memory and time of one grouping with the e5 model loaded (BAC-57 R-27b). No database.

    TOPICTRAIL_MODEL_DIR=<folder> python scripts/measure_topics.py 200 1000 3000 5000

Each size runs in a fresh process, so its peak RSS is its own: the process loads the model
and embeds one text (as a worker that has run an embed job), then groups that many synthetic
item vectors with BERTopic and k-means. Synthetic vectors only (8 noisy clusters, as in
`app/topics/warm.py`). Run it in the Docker image with the Cloud Run limits, e.g.
`docker run --cpus=1 --memory=2g …`.
"""

import json
import resource
import subprocess
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def peak_mb() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024  # KiB on Linux


def one(n: int, algorithm: str) -> dict:
    from app.embedding.model import get_embedder
    from app.topics import bertopic, kmeans, warm

    get_embedder().embed_passages(["passage to load the model"])
    with_model = peak_mb()
    ids, matrix = warm.synthetic(n)
    started = time.perf_counter()
    if algorithm == "bertopic":
        grouping = bertopic.group(ids, matrix)
    else:
        grouping = kmeans.group(ids, matrix)
    return {
        "items": n,
        "algorithm": algorithm,
        "seconds": round(time.perf_counter() - started, 1),
        "peak_rss_mb_model_only": round(with_model),
        "peak_rss_mb": round(peak_mb()),
        "topics": len(grouping.clusters),
    }


def main() -> None:
    if len(sys.argv) >= 3 and sys.argv[1] == "--one":
        print(json.dumps(one(int(sys.argv[2]), sys.argv[3])))
        return
    sizes = [int(a) for a in sys.argv[1:]] or [200, 1000, 3000, 5000]
    for algorithm in ("bertopic", "kmeans"):
        for n in sizes:
            out = subprocess.run(
                [sys.executable, "-W", "ignore", __file__, "--one", str(n), algorithm],
                capture_output=True,
                text=True,
            )
            line = out.stdout.strip().splitlines()[-1] if out.stdout.strip() else ""
            print(line or f'{{"items": {n}, "algorithm": "{algorithm}", "exit": {out.returncode}}}')
            sys.stdout.flush()


if __name__ == "__main__":
    main()
