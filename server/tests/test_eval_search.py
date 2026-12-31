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


def test_word_form_queries_are_consistent(script) -> None:
    """BAC-99 R-8."""
    keys = {item.key for item in script.load_items()}
    queries = script.load_queries("queries_wordforms.tsv")
    assert len(queries) >= 30
    assert {query.lang for query in queries} == {"en", "da"}
    for query in queries:
        assert 1 <= len(query.relevant) <= 5
        assert query.relevant <= keys, query.text


def test_part_word_queries_are_consistent(script) -> None:
    """BAC-100 R-6: each query word occurs in its targets only inside a longer word."""
    from app.search.keyword import terms

    items = {item.key: item for item in script.load_items()}
    queries = script.load_queries("queries_partwords.tsv")
    assert len(queries) >= 10
    assert {query.lang for query in queries} == {"en", "da"}
    for query in queries:
        assert 1 <= len(query.relevant) <= 5
        assert query.relevant <= set(items), query.text
        for key in query.relevant:
            item = items[key]
            words = terms(item.title) + terms(item.description)
            assert any(q in w and q != w for q in terms(query.text) for w in words), query.text


def test_metrics(script) -> None:
    relevant = frozenset({"a", "b"})
    assert script.recall_at(["x", "a", "y"], relevant) == 0.5
    assert script.reciprocal_rank(["x", "y", "b"], relevant) == pytest.approx(1 / 3)
    assert script.reciprocal_rank(["x"], relevant) == 0
    assert script.ndcg_at(["a", "b"], relevant) == pytest.approx(1)
    expected = (1 / math.log2(3)) / (1 + 1 / math.log2(3))
    assert script.ndcg_at(["x", "a"], relevant) == pytest.approx(expected)


def test_every_mode_is_run(script, pg, kek) -> None:
    """BAC-55 R-14: KEYWORD and HYBRID run next to SEMANTIC."""
    fake = FakeEmbedder()
    corpus = script.load_corpus(pg.connect, kek, fake)
    report = script.evaluate(corpus, fake, candidates=400)
    for mode in ("KEYWORD", "SEMANTIC", "HYBRID"):
        assert set(report[mode]) == {"recall@10", "MRR", "nDCG@10"}, mode
        assert all(0 <= value <= 1 for value in report[mode].values())
    # Keyword ranking doesn't depend on the fake model, so its numbers mean something.
    assert report["KEYWORD"]["recall@10"] > 0.3
