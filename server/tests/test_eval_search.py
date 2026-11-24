"""BAC-56 R-21: the evaluation script runs end to end (fake embedder, so the numbers are
meaningless) and its metrics are right. PostgreSQL part skipped without
BAC28_TEST_DATABASE_URL."""

import importlib.util
import math
from pathlib import Path

import pytest

from app.embedding.fake import FakeEmbedder

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "eval_search.py"


@pytest.fixture(scope="module")
def script():
    spec = importlib.util.spec_from_file_location("eval_search", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_labelled_set_is_consistent(script) -> None:
    items = script.load_items()
    queries = script.load_queries()
    keys = {item.key for item in items}
    assert len(keys) == len(items) >= 100
    assert len(queries) >= 30
    assert {item.lang for item in items} == {"en", "da"}
    assert {query.lang for query in queries} == {"en", "da"}
    for query in queries:
        assert 1 <= len(query.relevant) <= 5
        assert query.relevant <= keys, query.text


def test_metrics(script) -> None:
    relevant = frozenset({"a", "b"})
    assert script.recall_at(["x", "a", "y"], relevant) == 0.5
    assert script.reciprocal_rank(["x", "y", "b"], relevant) == pytest.approx(1 / 3)
    assert script.reciprocal_rank(["x"], relevant) == 0
    assert script.ndcg_at(["a", "b"], relevant) == pytest.approx(1)
    expected = (1 / math.log2(3)) / (1 + 1 / math.log2(3))
    assert script.ndcg_at(["x", "a"], relevant) == pytest.approx(expected)


def test_every_mode_is_run_or_reported_unavailable(script, pg, kek) -> None:
    fake = FakeEmbedder()
    corpus = script.load_corpus(pg.connect, kek, fake)
    report = script.evaluate(corpus, fake, candidates=200)
    assert report["KEYWORD"] is None and report["HYBRID"] is None  # until BAC-55
    assert set(report["SEMANTIC"]) == {"recall@10", "MRR", "nDCG@10"}
    assert all(0 <= value <= 1 for value in report["SEMANTIC"].values())
