"""Recall and latency of the two-step semantic search (BAC-56 R-22, Decision 4), and latency
and memory of keyword and hybrid search (BAC-55 R-16, R-20).

    BAC28_TEST_DATABASE_URL=<url> TOPICTRAIL_MODEL_DIR=<folder> python scripts/bench_search.py
        [--sizes 1000 5000 25000] [--ks 50 100 200 400] [--fake]
    ... python scripts/bench_search.py --mode KEYWORD|HYBRID [--sizes ...] [--ks 400]
        [--limit 25] [--max-candidates 1000000] [--threads 4]

`--mode SEMANTIC` (the default) is BAC-56's bench, below. `--mode KEYWORD` and `HYBRID`
build items with a title and a synthetic description (seeded lengths, median 600, at most
5 000 characters); `HYBRID` also chunks and embeds them. Each size runs in its own process
with its own schema. The keyword cap (`KEYWORD_MAX_CANDIDATES`) is raised to
`--max-candidates` so large sizes are measured, not refused. Reports the median request time
over the eval queries, split into fetch + decrypt + tokenise, rank, and (HYBRID) embed,
Hamming and cosine, then the process memory: RSS just before the searches (model loaded,
corpus built) and the largest increase over it, sampled every 10 ms while `--threads`
concurrent searches run on their own connections.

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
import math
import os
import platform
import random
import statistics
import subprocess
import sys
import tempfile
import threading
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


def descriptions(n: int, rnd: random.Random) -> list[str]:
    """Synthetic descriptions from the labelled set's vocabulary, lengths log-normal around a
    600-character median, at most 5 000 (the contract's limit) (BAC-55 R-16)."""
    texts = [f"{item.title}. {item.description}" for item in eval_search.load_items()]
    words = sorted({w.strip(".,:") for t in texts for w in t.split() if len(w) > 2})
    out = []
    for _ in range(n):
        target = min(5000, max(40, int(rnd.lognormvariate(math.log(600), 0.8))))
        parts, length = [], 0
        while length < target:
            word = rnd.choice(words)
            parts.append(word)
            length += len(word) + 1
        out.append(" ".join(parts)[:target])
    return out


def grow(
    corpus: eval_search.Corpus,
    embedder,
    texts: list[str],
    details: list[str | None] | None = None,
    embed: bool = True,
) -> None:
    """Add one item per text (title, optional description), chunked and sealed as the job
    does it unless `embed` is False."""
    details = details or [None] * len(texts)
    with corpus.connect() as conn, conn.transaction():
        ids = eval_search.insert_items(
            conn,
            corpus.user_id,
            corpus.cipher,
            [("ARTICLE", t, d) for t, d in zip(texts, details, strict=True)],
        )
    if not embed:
        return
    for start in range(0, len(texts), BATCH):
        end = start + BATCH
        batch = list(zip(ids[start:end], texts[start:end], details[start:end], strict=True))
        pieces = [chunk_item(text, detail, embedder.token_spans) for _, text, detail in batch]
        flat = [piece for item_pieces in pieces for piece in item_pieces]
        matrix = embedder.embed_passages([piece.text for piece in flat])
        row = 0
        with corpus.connect() as conn, conn.transaction():
            for (item_id, _, _), item_pieces in zip(batch, pieces, strict=True):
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


def timed(
    corpus,
    embedder,
    query: str,
    candidates: int | None,
    mode: str = "SEMANTIC",
    limit: int = 10,
    conn=None,
) -> tuple[list[uuid.UUID], dict]:
    timings: dict[str, float] = {}
    own = conn is None
    conn = corpus.connect() if own else conn
    try:
        started = time.perf_counter()
        hits, _ = search_service.search(
            conn,
            corpus.user_id,
            lambda: corpus.cipher,
            lambda: embedder,
            q=query,
            mode=mode,
            cursor=None,
            start=None,
            end=None,
            content_type=None,
            limit=limit,
            candidates=candidates,
            timings=timings,
        )
        timings["total_ms"] = (time.perf_counter() - started) * 1000
    finally:
        if own:
            conn.close()
    return [hit.item.row.id for hit in hits], timings


def rss_bytes() -> int:
    """The process's current resident set size (not the high-water mark)."""
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [
                ("cb", wintypes.DWORD),
                ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]

        counters = Counters()
        counters.cb = ctypes.sizeof(Counters)
        psapi = ctypes.WinDLL("psapi")
        kernel = ctypes.WinDLL("kernel32")
        kernel.GetCurrentProcess.restype = wintypes.HANDLE
        psapi.GetProcessMemoryInfo.argtypes = [wintypes.HANDLE, ctypes.c_void_p, wintypes.DWORD]
        psapi.GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(counters), counters.cb)
        return int(counters.WorkingSetSize)
    status = Path("/proc/self/status")
    if status.exists():
        for line in status.read_text().splitlines():
            if line.startswith("VmRSS:"):
                return int(line.split()[1]) * 1024
    out = subprocess.run(  # macOS: `ps` reports kilobytes
        ["ps", "-o", "rss=", "-p", str(os.getpid())], capture_output=True, text=True, check=True
    )
    return int(out.stdout.strip()) * 1024


class Sampler(threading.Thread):
    """Samples current RSS every 10 ms and keeps the largest value seen."""

    def __init__(self) -> None:
        super().__init__(daemon=True)
        self.peak = rss_bytes()
        self._done = threading.Event()

    def run(self) -> None:
        while not self._done.is_set():
            self.peak = max(self.peak, rss_bytes())
            time.sleep(0.01)

    def stop(self) -> int:
        self._done.set()
        self.join()
        return max(self.peak, rss_bytes())


MIB = 1024 * 1024


def bench_keyword(args, url: str, embedder, queries: list[str]) -> None:
    """BAC-55 R-16, R-20: one size, KEYWORD or HYBRID, in this process."""
    (size,) = args.sizes
    search_service.KEYWORD_MAX_CANDIDATES = args.max_candidates
    rnd = random.Random(SEED)
    titles = [" ".join(t.split()[:10]) for t in sentences(size, rnd)]
    details = descriptions(size, rnd)
    hybrid = args.mode == "HYBRID"
    ks = args.ks if hybrid else [None]
    with tempfile.TemporaryDirectory() as keys, eval_search.throwaway_schema(url) as connect:
        kek = LocalKeyEncryptionKeys(keys)
        user_id, cipher = eval_search.create_user(connect, kek)
        corpus = eval_search.Corpus(connect, kek, user_id, cipher, {})
        grow(corpus, embedder, titles, details, embed=hybrid)
        with connect() as conn:
            (items,) = conn.execute("SELECT count(*) FROM content_items").fetchone()
            (chunks,) = conn.execute("SELECT count(*) FROM content_chunks").fetchone()
        for k in ks:
            timed(corpus, embedder, queries[0], k, args.mode, args.limit)  # warm-up
            runs = [timed(corpus, embedder, q, k, args.mode, args.limit)[1] for q in queries]

            def median(key: str, runs=runs) -> str:
                values = [r[key] for r in runs if key in r]
                return f"{statistics.median(values):.1f}" if values else "-"

            baseline = rss_bytes()
            sampler = Sampler()
            sampler.start()
            errors: list[BaseException] = []

            def worker(k=k, errors=errors) -> None:
                try:
                    with connect() as conn:
                        for q in queries:
                            timed(corpus, embedder, q, k, args.mode, args.limit, conn=conn)
                except BaseException as exc:  # noqa: BLE001 - reported below
                    errors.append(exc)

            threads = [threading.Thread(target=worker) for _ in range(args.threads)]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
            peak = sampler.stop()
            if errors:
                raise errors[0]
            print(
                f"{items:>7} {chunks:>7} {args.mode:>8} {k if k else '-':>5} "
                f"{median('fetch_decrypt_ms'):>10} {median('rank_ms'):>7} "
                f"{median('embed_ms'):>7} {median('hamming_ms'):>8} {median('cosine_ms'):>7} "
                f"{median('total_ms'):>8} {baseline / MIB:>9.0f} {(peak - baseline) / MIB:>9.0f}",
                flush=True,
            )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--sizes", type=int, nargs="+", default=[1000, 5000, 25000])
    parser.add_argument("--ks", type=int, nargs="+", default=None)
    parser.add_argument("--fake", action="store_true", help="fake embedder (smoke run)")
    parser.add_argument("--mode", choices=["SEMANTIC", "KEYWORD", "HYBRID"], default="SEMANTIC")
    parser.add_argument("--limit", type=int, default=None, help="10 for SEMANTIC, else 25")
    parser.add_argument("--max-candidates", type=int, default=1_000_000)
    parser.add_argument("--threads", type=int, default=4, help="concurrent searches (memory)")
    parser.add_argument("--child", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if args.ks is None:
        args.ks = [400] if args.mode == "HYBRID" else [50, 100, 200, 400]
    if args.limit is None:
        args.limit = 10 if args.mode == "SEMANTIC" else 25
    url = eval_search.os.environ.get("BAC28_TEST_DATABASE_URL")
    if not url:
        sys.exit("Set BAC28_TEST_DATABASE_URL to a dedicated PostgreSQL test database")
    if args.mode != "SEMANTIC" and not args.child:
        print(
            f"{'items':>7} {'chunks':>7} {'mode':>8} {'K':>5} {'fetch+dec':>10} {'rank':>7} "
            f"{'embed':>7} {'hamming':>8} {'cosine':>7} {'total':>8} {'base MiB':>9} "
            f"{'+MiB x' + str(args.threads):>9}",
            flush=True,
        )
        for size in sorted(args.sizes):  # one process per size (memory must not carry over)
            command = [sys.executable, __file__, "--child", "--sizes", str(size)]
            command += ["--mode", args.mode, "--limit", str(args.limit)]
            command += ["--max-candidates", str(args.max_candidates)]
            command += ["--threads", str(args.threads), "--ks", *map(str, args.ks)]
            command += ["--fake"] if args.fake else []
            subprocess.run(command, check=True)
        return
    embedder = eval_search.get_embedder(args.fake)
    if args.child:
        queries = [q.text for q in eval_search.load_queries()]
        bench_keyword(args, url, embedder, queries)
        return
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
