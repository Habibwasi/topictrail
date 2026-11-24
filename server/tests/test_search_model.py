"""BAC-56 with the real model (R-4, R-18). Marked `model`: needs TOPICTRAIL_MODEL_DIR and,
for the search itself, BAC28_TEST_DATABASE_URL."""

import os
import socket
import uuid
from pathlib import Path

import numpy as np
import pytest
from test_search_pg import found, store, topic
from test_sync_pg import ready

from app.api import browse_routes
from app.services import search_service

pytestmark = pytest.mark.model


@pytest.fixture(scope="module")
def e5():
    directory = os.environ.get("TOPICTRAIL_MODEL_DIR")
    if not directory:
        pytest.skip("Set TOPICTRAIL_MODEL_DIR to run the real-model tests")
    from app.embedding.model import E5Embedder

    return E5Embedder(Path(directory))


@pytest.fixture
def no_internet(monkeypatch):
    """R-18: fail if anything opens an internet socket. Unlike `no_network` it allows the
    local socket pair the test client's event loop needs; PostgreSQL goes through libpq."""
    real = socket.socket

    class Guarded(real):
        def __init__(self, family=-1, type=-1, proto=-1, fileno=None):
            if fileno is None and family in (-1, socket.AF_INET, socket.AF_INET6):
                raise AssertionError("network access attempted")
            super().__init__(family, type, proto, fileno)

    def refuse(*args, **kwargs):
        raise AssertionError("network access attempted")

    monkeypatch.setattr(socket, "socket", Guarded)
    monkeypatch.setattr(socket, "create_connection", refuse)
    monkeypatch.setattr(socket, "getaddrinfo", refuse)


def test_search_ranks_by_meaning_without_network(api, e5, no_internet) -> None:
    api.app.dependency_overrides[browse_routes.embedder_loader] = lambda: lambda: e5
    ready(api)
    rust, bread = store(
        api,
        e5,
        topic(1, "Ownership and borrowing in Rust", title="Rust ownership explained"),
        topic(2, "Flour, yeast and ripe bananas", title="Banana bread recipe"),
    )
    ranked = [item["id"] for item in found(api, "rust ownership")["items"]]
    assert ranked.index(rust) < ranked.index(bread)


def test_query_bits_are_the_binarized_query_vector(api, e5, monkeypatch) -> None:
    api.app.dependency_overrides[browse_routes.embedder_loader] = lambda: lambda: e5
    seen: list[bytes] = []
    real = search_service.vectors.binarize

    def recording(vector, centre=None):
        seen.append(real(vector, centre))
        return seen[-1]

    ready(api)
    store(api, e5, topic(1, "Some synthetic text", title=f"Title {uuid.uuid4()}"))
    monkeypatch.setattr(search_service.vectors, "binarize", recording)  # the search's only
    found(api, "rust ownership")
    assert seen == [real(e5.embed_query("rust ownership"), e5.centre)]
    assert e5.centre is not None and np.any(e5.centre)
