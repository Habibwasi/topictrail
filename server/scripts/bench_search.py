"""Recall and latency of the two-step semantic search (BAC-56 R-22, Decision 4).

    BAC28_TEST_DATABASE_URL=<url> TOPICTRAIL_MODEL_DIR=<folder> python scripts/bench_search.py
        [--sizes 1000 5000 25000] [--ks 50 100 200 400] [--fake]

Builds synthetic corpora of one-chunk items for one throw-away user (throw-away local keys,
a fresh schema of the test database, dropped at the end), growing to each size in turn.
Chunks are embedded in batches and sealed exactly as `embed_item` stores them. For every
size and `K`, each query of `tests/fixtures/search_eval/queries.tsv` runs through
`SearchService.search` (limit 10), and is compared with the full float search (`K` = None:
no Hamming step, cosine over every chunk), which is also timed as "all floats".

Reports, per size and `K`: the share of the full-float top-10 items the two-step search
found (mean, and the worst query), and the median request time split into the Hamming step
(scan + decrypt bits + rank), the cosine step (fetch + decrypt floats + cosine) and the
total. Corpus seed 56.
"""

import argparse
import platform
import random
import statistics
import sys
import tempfile
import time
import uuid
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import eval_search  # noqa: E402

from app.crypto import LocalKeyEncryptionKeys  # noqa: E402
from app.embedding import fingerprint  # noqa: E402
from app.embedding.chunker import chunk_item  # noqa: E402
from app.jobs.embed_item import _seal  # noqa: E402
from app.repo import chunks as chunks_repo  # noqa: E402
from app.repo.chunks import StoredChunk  # noqa: E402
from app.services import search_service  # noqa: E402

SEED = 56
BATCH = 64


def sentences(n: int, rnd: random.Random) -> list[str]:
    """Synthetic one-chunk texts built from the labelled set's vocabulary: many near-topics,
    English and Danish, so the nearest neighbours are not trivially separated."""
    texts = [f"{item.title}. {item.description}" for item in eval_search.load_items()]
    words = sorted({w.strip(".,:") for t in texts for w in t.split() if len(w) > 3})
    out = []
    for _ in range(n):
        base = rnd.choice(texts).split()
        rnd.shuffle(base)
        extra = [rnd.choice(words) for _ in range(rnd.randint(2, 10))]
        out.append(" ".join(base[: rnd.randint(5, len(base))] + extra).capitalize())
    return out


def grow(corpus: eval_search.Corpus, embedder, texts: list[str]) -> None:
    """Add one item per text with its single chunk, sealed as the job seals it."""
    with corpus.connect() as conn, conn.transaction():
        ids = eval_search.insert_items(
            conn, corpus.user_id, corpus.cipher, [("ARTICLE", t, None) for t in texts]
        )
    for start in range(0, len(texts), BATCH):
        batch = list(zip(ids[start : start + BATCH], texts[start : start + BATCH], strict=True))
        pieces = [chunk_item(text, None, embedder.token_spans) for _, text in batch]
        flat = [piece for item_pieces in pieces for piece in item_pieces]
        matrix = embedder.embed_passages([piece.text for piece in flat])
        row = 0
        with corpus.connect() as conn, conn.transaction():
            for (item_id, _), item_pieces in zip(batch, pieces, strict=True):
                wanted = [
                    StoredChunk(
                        p.position,
                        fingerprint.compute(corpus.cipher.mac, p.origin, p.text),
                        embedder.model_version,
                    )
                    for p in item_pieces
                ]
                vectors = matrix[row : row + len(item_pieces)]
                row += len(item_pieces)
                rows = _seal(corpus.cipher, embedder, item_pieces, wanted, vectors)
                chunks_repo.replace(conn, corpus.user_id, item_id, rows)


def timed(corpus, embedder, query: str, candidates: int | None) -> tuple[list[uuid.UUID], dict]:
    timings: dict[str, float] = {}
    with corpus.connect() as conn:
        started = time.perf_counter()
        hits, _ = search_service.search(
            conn,
            corpus.user_id,
            lambda: corpus.cipher,
            lambda: embedder,
            q=query,
            mode="SEMANTIC",
            cursor=None,
            start=None,
            end=None,
            content_type=None,
            limit=10,
            candidates=candidates,
            timings=timings,
        )
        timings["total_ms"] = (time.perf_counter() - started) * 1000
    return [hit.item.row.id for hit in hits], timings


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--sizes", type=int, nargs="+", default=[1000, 5000, 25000])
    parser.add_argument("--ks", type=int, nargs="+", default=[50, 100, 200, 400])
    parser.add_argument("--fake", action="store_true", help="fake embedder (smoke run)")
    args = parser.parse_args()
    url = eval_search.os.environ.get("BAC28_TEST_DATABASE_URL")
    if not url:
        sys.exit("Set BAC28_TEST_DATABASE_URL to a dedicated PostgreSQL test database")
    embedder = eval_search.get_embedder(args.fake)
    queries = [q.text for q in eval_search.load_queries()]
    rnd = random.Random(SEED)
    texts = sentences(max(args.sizes), rnd)

    import numpy
    import onnxruntime

    print(f"machine: {platform.platform()}, {platform.processor() or platform.machine()}")
    print(
        f"python {platform.python_version()}, onnxruntime {onnxruntime.__version__}, "
        f"numpy {numpy.__version__}; model {embedder.model_version}; seed {SEED}; "
        f"{len(queries)} queries; medians over queries"
    )
    print(f"{'chunks':>7} {'K':>5} {'top-10 found':>13} {'worst':>6} {'hamming ms':>11} "
          f"{'cosine ms':>10} {'total ms':>9}")  # fmt: skip
    with tempfile.TemporaryDirectory() as keys, eval_search.throwaway_schema(url) as connect:
        kek = LocalKeyEncryptionKeys(keys)
        user_id, cipher = eval_search.create_user(connect, kek)
        corpus = eval_search.Corpus(connect, kek, user_id, cipher, {})
        done = 0
        for size in sorted(args.sizes):
            grow(corpus, embedder, texts[done:size])
            done = size
            with connect() as conn:
                (count,) = conn.execute("SELECT count(*) FROM content_chunks").fetchone()
            if count != size:
                sys.exit(f"expected {size} chunks, found {count}")
            timed(corpus, embedder, queries[0], None)  # warm-up
            reference = {}
            full = []
            for query in queries:
                reference[query], timings = timed(corpus, embedder, query, None)
                full.append(timings)
            for k in args.ks:
                share, runs = [], []
                for query in queries:
                    found, timings = timed(corpus, embedder, query, k)
                    expected = set(reference[query])
                    share.append(len(set(found) & expected) / len(expected) if expected else 1)
                    runs.append(timings)
                print(
                    f"{size:>7} {k:>5} {statistics.mean(share):>13.3f} {min(share):>6.2f} "
                    f"{statistics.median(r['hamming_ms'] for r in runs):>11.1f} "
                    f"{statistics.median(r['cosine_ms'] for r in runs):>10.1f} "
                    f"{statistics.median(r['total_ms'] for r in runs):>9.1f}"
                )
            print(
                f"{size:>7} {'all':>5} {1:>13.3f} {1:>6.2f} {'-':>11} "
                f"{statistics.median(r['cosine_ms'] for r in full):>10.1f} "
                f"{statistics.median(r['total_ms'] for r in full):>9.1f}"
            )


if __name__ == "__main__":
    main()
