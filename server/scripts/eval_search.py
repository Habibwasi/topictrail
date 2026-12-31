"""FR-5: compare the search modes on the same labelled queries (BAC-56 R-21).

    BAC28_TEST_DATABASE_URL=<url> TOPICTRAIL_MODEL_DIR=<folder> python scripts/eval_search.py
    BAC28_TEST_DATABASE_URL=<url> python scripts/eval_search.py --fake   # smoke run, no model
    ... python scripts/eval_search.py --queries queries_wordforms.tsv  # word forms (BAC-99 R-8)
    ... python scripts/eval_search.py --queries queries_partwords.tsv  # part words (BAC-100 R-6)

Loads the synthetic labelled set in `tests/fixtures/search_eval/` (English and Danish items
and queries, written by hand, no captured data) for one throw-away user with throw-away local
keys, in a fresh schema of the test database that is dropped at the end. Items are embedded
by the real `embed_item` job, and every query runs through `SearchService.search`, the same
path as the API. Prints recall@10, MRR and nDCG@10 per mode; a mode that isn't built yet is
reported as "not available". With `--fake` the numbers are meaningless: it checks the
pipeline only.
"""

import argparse
import math
import os
import sys
import tempfile
import uuid
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

SERVER = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVER))

import psycopg  # noqa: E402
from psycopg import sql  # noqa: E402

from app import config  # noqa: E402
from app.crypto import (  # noqa: E402
    KeyEncryptionKeys,
    LocalKeyEncryptionKeys,
    UserCipher,
    open_user,
    provision_user,
)
from app.jobs import embed_item  # noqa: E402
from app.repo import items as items_repo  # noqa: E402
from app.repo import users as users_repo  # noqa: E402
from app.services import search_service  # noqa: E402

FIXTURES = SERVER / "tests" / "fixtures" / "search_eval"
MODES = ("KEYWORD", "SEMANTIC", "HYBRID")
TOP = 10
Connect = Callable[[], psycopg.Connection]


@dataclass(frozen=True)
class EvalItem:
    key: str
    lang: str
    content_type: str
    title: str
    description: str


@dataclass(frozen=True)
class EvalQuery:
    text: str
    lang: str
    relevant: frozenset[str]


def _rows(path: Path) -> Iterator[list[str]]:
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip() and not line.startswith("#"):
            yield line.split("\t")


def load_items() -> list[EvalItem]:
    return [EvalItem(*row) for row in _rows(FIXTURES / "items.tsv")]


QUERIES = "queries.tsv"


def load_queries(name: str = QUERIES) -> list[EvalQuery]:
    """A query file of the labelled set: `queries.tsv` (BAC-56 R-21) or
    `queries_wordforms.tsv` (BAC-99 R-8)."""
    return [
        EvalQuery(text, lang, frozenset(keys.split(",")))
        for text, lang, keys in _rows(FIXTURES / name)
    ]


# --- Metrics (binary relevance) ---


def recall_at(ranked: list[str], relevant: frozenset[str], k: int = TOP) -> float:
    return len(set(ranked[:k]) & relevant) / len(relevant)


def reciprocal_rank(ranked: list[str], relevant: frozenset[str]) -> float:
    for rank, key in enumerate(ranked, start=1):
        if key in relevant:
            return 1 / rank
    return 0.0


def ndcg_at(ranked: list[str], relevant: frozenset[str], k: int = TOP) -> float:
    dcg = sum(1 / math.log2(rank + 1) for rank, key in enumerate(ranked[:k], 1) if key in relevant)
    ideal = sum(1 / math.log2(rank + 1) for rank in range(1, min(len(relevant), k) + 1))
    return dcg / ideal


# --- A throw-away user with synthetic items ---


@dataclass
class Corpus:
    connect: Connect
    kek: KeyEncryptionKeys
    user_id: uuid.UUID
    cipher: UserCipher
    key_of: dict[uuid.UUID, str]


def create_user(connect: Connect, kek: KeyEncryptionKeys) -> tuple[uuid.UUID, UserCipher]:
    user_id = uuid.uuid4()
    key_name, wrapped = provision_user(kek, user_id)
    with connect() as conn, conn.transaction():
        users_repo.insert_user(
            conn, user_id, f"eval-{user_id}@example.test", "eval://topictrail", str(user_id),
            wrapped, key_name,
        )  # fmt: skip
    return user_id, open_user(kek, user_id, key_name, wrapped)


def insert_items(
    conn: psycopg.Connection,
    user_id: uuid.UUID,
    cipher: UserCipher,
    entries: list[tuple[str, str, str | None]],
) -> list[uuid.UUID]:
    """`(content_type, title, description)` per item, encrypted as the upload does."""
    start = datetime(2026, 10, 1, tzinfo=UTC)
    ids = []
    for n, (content_type, title, description) in enumerate(entries):
        item_id = uuid.uuid4()

        def seal(value: str | None, field: str, item_id: uuid.UUID = item_id) -> bytes | None:
            return cipher.encrypt_str(value, table="content_items", row_id=item_id, field=field)

        url = f"https://example.test/eval/{item_id}"
        items_repo.insert_item(
            conn,
            user_id,
            items_repo.NewItem(
                id=item_id,
                client_item_id=uuid.uuid4(),
                platform="WEB",
                url_hash=cipher.url_hash(url),
                source_url=seal(url, "source_url"),  # type: ignore[arg-type]
                title=seal(title, "title"),  # type: ignore[arg-type]
                description=seal(description, "description"),
                content_type=content_type,
                engagement_score=0.5,
                captured_at=start + timedelta(minutes=n),
            ),
        )
        ids.append(item_id)
    return ids


def load_corpus(connect: Connect, kek: KeyEncryptionKeys, embedder) -> Corpus:
    """The labelled items for a new user, embedded by the real job."""
    user_id, cipher = create_user(connect, kek)
    entries = load_items()
    with connect() as conn, conn.transaction():
        ids = insert_items(
            conn, user_id, cipher, [(e.content_type, e.title, e.description) for e in entries]
        )
    for item_id in ids:
        outcome = embed_item.run(connect, kek, lambda: embedder, user_id, item_id)
        if outcome is not embed_item.Outcome.DONE:
            raise RuntimeError("an eval item could not be embedded")
    return Corpus(
        connect, kek, user_id, cipher, {i: e.key for i, e in zip(ids, entries, strict=True)}
    )


def ranked_keys(
    corpus: Corpus, embedder, query: str, mode: str, candidates: int | None
) -> list[str]:
    with corpus.connect() as conn:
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
            limit=TOP,
            candidates=candidates,
        )
    return [corpus.key_of[hit.item.id] for hit in hits]


def evaluate(
    corpus: Corpus, embedder, candidates: int | None, queries_file: str = QUERIES
) -> dict[str, dict[str, float] | None]:
    """Mean recall@10, MRR and nDCG@10 per mode; None for a mode that isn't built yet."""
    queries = load_queries(queries_file)
    report: dict[str, dict[str, float] | None] = {}
    for mode in MODES:
        if mode not in search_service.RANKERS:
            report[mode] = None
            continue
        totals = {"recall@10": 0.0, "MRR": 0.0, "nDCG@10": 0.0}
        for query in queries:
            ranked = ranked_keys(corpus, embedder, query.text, mode, candidates)
            totals["recall@10"] += recall_at(ranked, query.relevant)
            totals["MRR"] += reciprocal_rank(ranked, query.relevant)
            totals["nDCG@10"] += ndcg_at(ranked, query.relevant)
        report[mode] = {name: value / len(queries) for name, value in totals.items()}
    return report


# --- Running it ---


@contextmanager
def throwaway_schema(url: str) -> Iterator[Connect]:
    """A fresh, migrated schema in the test database, dropped afterwards."""
    from app.migrate import migrate

    schema = "eval_" + uuid.uuid4().hex
    with psycopg.connect(url, autocommit=True) as admin:
        if not admin.info.dbname.startswith("bac28_test"):
            sys.exit("Use a dedicated test database (its name must start with bac28_test)")
        admin.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))

    def connect() -> psycopg.Connection:
        conn = psycopg.connect(url, autocommit=True)
        conn.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(schema)))
        return conn

    try:
        with connect() as conn:
            migrate(conn, "up")
        yield connect
    finally:
        with psycopg.connect(url, autocommit=True) as admin:
            admin.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))


def get_embedder(fake: bool):
    if fake:
        from app.embedding.fake import FakeEmbedder

        return FakeEmbedder()
    from app.embedding.model import get_embedder as load

    return load()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--fake", action="store_true", help="fake embedder (smoke run)")
    parser.add_argument("--queries", default=QUERIES, help=f"query file (default {QUERIES})")
    args = parser.parse_args()
    url = os.environ.get("BAC28_TEST_DATABASE_URL")
    if not url:
        sys.exit("Set BAC28_TEST_DATABASE_URL to a dedicated PostgreSQL test database")
    embedder = get_embedder(args.fake)
    candidates = config.search_candidates()
    with tempfile.TemporaryDirectory() as keys, throwaway_schema(url) as connect:
        corpus = load_corpus(connect, LocalKeyEncryptionKeys(keys), embedder)
        report = evaluate(corpus, embedder, candidates, args.queries)
    print(f"model version: {embedder.model_version}; K = {candidates}")
    count = len(load_queries(args.queries))
    print(f"items: {len(corpus.key_of)}, queries: {count} ({args.queries})")
    print(f"{'mode':<10} {'recall@10':>10} {'MRR':>7} {'nDCG@10':>8}")
    for mode, scores in report.items():
        if scores is None:
            print(f"{mode:<10} not available")
        else:
            print(
                f"{mode:<10} {scores['recall@10']:>10.3f} {scores['MRR']:>7.3f} "
                f"{scores['nDCG@10']:>8.3f}"
            )


if __name__ == "__main__":
    main()
