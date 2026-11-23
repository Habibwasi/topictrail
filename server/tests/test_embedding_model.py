"""The fake embedder (always) and the real model (marked `model`; needs TOPICTRAIL_MODEL_DIR).

R-6, R-18, R-19, R-24. Reference vectors come from sentence-transformers (BAC-45 step 1) for
synthetic texts; see tests/fixtures/e5_reference.json.
"""

import json
import os
from pathlib import Path

import numpy as np
import pytest

from app.embedding import vectors
from app.embedding.fake import FakeEmbedder

FIXTURE = Path(__file__).parent / "fixtures" / "e5_reference.json"


def test_fake_is_deterministic_normalised_and_shaped_like_the_model():
    fake = FakeEmbedder()
    a = fake.embed_passages(["one", "two", "one"])
    assert a.shape == (3, 384)
    assert np.allclose(np.linalg.norm(a, axis=1), 1, atol=1e-6)
    assert np.array_equal(a[0], a[2]) and not np.array_equal(a[0], a[1])
    assert fake.embed_passages([]).shape == (0, 384)
    assert len(vectors.binarize(a[0], fake.centre)) == 48


@pytest.fixture(scope="module")
def e5():
    directory = os.environ.get("TOPICTRAIL_MODEL_DIR")
    if not directory:
        pytest.skip("Set TOPICTRAIL_MODEL_DIR to run the real-model tests")
    from app.embedding.model import E5Embedder

    return E5Embedder(Path(directory))


@pytest.mark.model
def test_real_model_gives_normalised_384_dim_vectors(e5):
    v = e5.embed_passages(["Rust ownership explained", "Sådan virker vindmøller"])
    assert v.shape == (2, 384) and v.dtype == np.float32
    assert np.allclose(np.linalg.norm(v, axis=1), 1, atol=1e-5)
    assert e5.centre.shape == (384,)


@pytest.mark.model
def test_real_model_matches_the_sentence_transformers_reference(e5):
    ref = json.loads(FIXTURE.read_text(encoding="utf-8"))
    got = e5.embed_passages(ref["texts"])
    cos = (got * np.array(ref["vectors"], dtype=np.float32)).sum(axis=1)
    assert cos.min() >= 0.9999


@pytest.mark.model
def test_query_prefix_finds_the_related_passage(e5):
    q = e5.embed_query("rust ownership")
    rust, bread = e5.embed_passages(["Rust ownership explained", "Banana bread recipe"])
    assert q @ rust > q @ bread


@pytest.mark.model
def test_model_works_without_network(e5, no_network):
    from app.embedding.model import E5Embedder

    loaded = E5Embedder(Path(os.environ["TOPICTRAIL_MODEL_DIR"]))
    assert loaded.embed_passages(["offline"]).shape == (1, 384)


@pytest.mark.model
def test_token_spans_cover_the_text_without_special_tokens(e5):
    text = "Rust ownership explained."
    spans = e5.token_spans(text)
    assert spans[0][0] == 0 and spans[-1][1] == len(text)


@pytest.mark.model
def test_token_spans_are_not_cut_at_the_model_limit(e5):
    """PR #48 review: spans come from an untruncated tokenizer, so a long description is
    chunked to its end; only inference is limited to 512 tokens."""
    from app.embedding.chunker import chunk_item
    from app.embedding.model import MAX_TOKENS

    text = " ".join(f"word{i}." for i in range(1500))
    spans = e5.token_spans(text)
    assert len(spans) > 2 * MAX_TOKENS
    assert spans[-1][1] == len(text)
    chunks = chunk_item("Title", text, e5.token_spans)
    assert chunks[-1].text.endswith("word1499.")
