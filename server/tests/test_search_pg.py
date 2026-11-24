"""BAC-56 semantic search against real PostgreSQL (synthetic data only), with the fake
embedder and local keys. Skipped without BAC28_TEST_DATABASE_URL; CI runs them.

Items are uploaded through `POST /v1/sync/items` and embedded by the real `embed_item` job,
so chunks are encrypted exactly as in production.
"""

import logging
import uuid

import numpy as np
import psycopg
import pytest
from test_browse_pg import clip, ids
from test_sync_pg import auth, conforms, ready, upload, web

from app.api import browse_routes
from app.embedding.fake import FakeEmbedder
from app.jobs.embed_item import Outcome, run
from app.repo import users as users_repo
from app.services import search_service

ISSUER = "https://securetoken.google.com/topictrail-test"


class SearchFake(FakeEmbedder):
    """The fake model, with a settable query vector and a record of every query."""

    def __init__(self) -> None:
        super().__init__()
        self.queries: list[str] = []
        self.query_vector: np.ndarray | None = None
        self.error: Exception | None = None

    def embed_query(self, text: str) -> np.ndarray:
        self.queries.append(text)
        if self.error is not None:
            raise self.error
        if self.query_vector is not None:
            return self.query_vector
        return super().embed_query(text)


@pytest.fixture
def fake(api) -> SearchFake:
    model = SearchFake()
    api.app.dependency_overrides[browse_routes.embedder_loader] = lambda: lambda: model
    return model


def topic(n: int, text: str, **changes) -> dict:
    """Video `n` with its own description `text`."""
    return clip(n, description=text, **changes)


def user_id(api, user: str = "alice") -> uuid.UUID:
    with api.pg.connect() as conn:
        return users_repo.find_by_identity(conn, ISSUER, user).id


def item_id(api, client_item_id: str) -> str:
    with api.pg.connect() as conn:
        return str(
            conn.execute(
                "SELECT content_item_id FROM upload_receipts WHERE client_item_id = %s",
                (client_item_id,),
            ).fetchone()[0]
        )


def store(api, fake, *items, user: str = "alice", embed: bool = True) -> list[str]:
    """Upload, embed with the fake model, return the server IDs in upload order."""
    response = upload(api, *items, user=user)
    assert response.status_code == 200, response.text
    assert response.json()["rejected"] == []
    server_ids = [item_id(api, item["clientItemId"]) for item in items]
    if embed:
        owner = user_id(api, user)
        for server_id in server_ids:
            outcome = run(api.pg.connect, api.kek, lambda: fake, owner, uuid.UUID(server_id))
            assert outcome == Outcome.DONE
    return server_ids


def search(api, q: str = "rust", user: str = "alice", **params):
    return api.get("/v1/items", headers=auth(user), params={"q": q, "mode": "SEMANTIC", **params})


def found(api, q: str = "rust", user: str = "alice", **params) -> dict:
    response = search(api, q, user, **params)
    assert response.status_code == 200, response.text
    conforms("ItemPage", response.json())
    return response.json()


def description_vector(fake: FakeEmbedder, text: str) -> np.ndarray:
    """The vector the job stored for a one-chunk description `text`."""
    return fake.embed_passages([text])[0]


def five(api, fake) -> list[str]:
    ready(api)
    return store(api, fake, *(topic(n, f"Synthetic description number {n}") for n in range(5)))


# --- Ranking (R-4 to R-7) ---


def test_exact_chunk_vector_ranks_its_item_first(api, fake) -> None:
    ready(api)
    a, x, b = store(
        api,
        fake,
        topic(1, "Bread rises overnight in the fridge"),
        topic(2, "Rust ownership explained with borrowing rules"),
        topic(3, "Mountain bike suspension setup"),
    )
    fake.query_vector = description_vector(fake, "Rust ownership explained with borrowing rules")
    body = found(api)
    assert ids(body)[0] == x
    top = body["items"][0]
    assert top["score"] == 1.0
    assert top["matchedChunk"] == {
        "position": 1,
        "textOrigin": "DESCRIPTION",
        "snippet": "Rust ownership explained with borrowing rules",
    }
    assert "description" not in top
    assert set(ids(body)) == {a, x, b}
    scores = [item["score"] for item in body["items"]]
    assert scores == sorted(scores, reverse=True)


def test_query_is_embedded_once_trimmed_and_binarized_with_the_centre(
    api, fake, monkeypatch
) -> None:
    five(api, fake)
    seen = []
    real = search_service.vectors.binarize

    def recording(vector, centre=None):
        seen.append(centre)
        return real(vector, centre)

    monkeypatch.setattr(search_service.vectors, "binarize", recording)
    found(api, q="  rust ownership  ")
    assert fake.queries == ["rust ownership"]
    assert len(seen) == 1 and seen[0] is fake.centre


def test_long_chunks_get_a_cut_snippet(api, fake) -> None:
    ready(api)
    text = " ".join(f"word{n:03d}" for n in range(60))  # one chunk, 479 characters
    (x,) = store(api, fake, topic(1, text))
    fake.query_vector = description_vector(fake, text)
    chunk = found(api)["items"][0]["matchedChunk"]
    assert len(chunk["snippet"]) <= 300 and chunk["snippet"].endswith("…")
    assert text.startswith(chunk["snippet"][:-1])


# --- Which chunks are searched (R-3, R-5) ---


def test_chunks_of_an_older_model_version_are_not_searched(api, fake) -> None:
    ready(api)
    old, current = store(api, fake, topic(1, "Old chunks"), topic(2, "Current chunks"))
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE content_chunks SET embedding_model_version = 'older|centre-0|chunker-0' "
            "WHERE content_item_id = %s",
            (old,),
        )
    assert ids(found(api)) == [current]
    listed = api.get("/v1/items", headers=auth()).json()
    assert old in ids(listed)


def test_items_without_chunks_or_skipped_are_absent(api, fake) -> None:
    ready(api)
    (plain,) = store(api, fake, topic(1, "Has chunks"))
    (waiting,) = store(api, fake, topic(2, "No chunks yet"), embed=False)
    (skipped,) = store(api, fake, topic(3, "The job gave up on this one"))
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE content_items SET embedding_skipped_version = %s WHERE id = %s",
            (fake.model_version, skipped),
        )
    assert ids(found(api)) == [plain]
    assert {waiting, skipped} <= set(ids(api.get("/v1/items", headers=auth()).json()))


def test_filters_apply_before_the_candidate_cut(api, fake, monkeypatch) -> None:
    """With K = 2, two excluded items that would take both slots must not crowd out the
    allowed ones (R-3, R-6)."""
    monkeypatch.setenv("TOPICTRAIL_SEARCH_CANDIDATES", "2")
    ready(api)
    target = "Exactly the text that is searched for"
    excluded = store(
        api,
        fake,
        topic(1, target, at="2026-10-01T10:00:00Z"),
        topic(2, target, at="2026-10-01T11:00:00Z"),
    )
    allowed = store(
        api,
        fake,
        *(topic(n, f"Other text {n}", at="2026-11-01T10:00:00Z") for n in (3, 4, 5)),
    )
    articles = store(
        api, fake, web("https://example.com/a", title="An article", description=target)
    )
    fake.query_vector = description_vector(fake, target)

    unfiltered = ids(found(api))
    assert len(unfiltered) <= 2 and set(unfiltered) <= set(excluded + articles)

    by_date = ids(found(api, **{"from": "2026-10-15T00:00:00Z"}))
    assert len(by_date) == 2 and set(by_date) <= set(allowed + articles)
    assert not set(by_date) & set(excluded)

    by_type = ids(found(api, contentType="VIDEO", **{"from": "2026-10-15T00:00:00Z"}))
    assert len(by_type) == 2 and set(by_type) <= set(allowed)

    only_articles = ids(found(api, contentType="ARTICLE"))
    assert only_articles == articles


# --- Isolation (R-15) ---


def test_users_never_see_each_others_items(api, fake, monkeypatch) -> None:
    ready(api)
    ready(api, user="bob")
    same = "Rust ownership explained"
    mine = store(api, fake, topic(1, same), topic(2, "Alice's other item"))
    bobs = store(api, fake, topic(1, same), topic(3, "Bob's other item"), user="bob")
    fake.query_vector = description_vector(fake, same)

    statements: list[tuple[str, object]] = []
    real = psycopg.Connection.execute

    def recording(self, query, params=None, **kwargs):
        statements.append((str(query), params))
        return real(self, query, params, **kwargs)

    monkeypatch.setattr(psycopg.Connection, "execute", recording)
    alice = found(api)
    search_statements = [
        (sql, params) for sql, params in statements if "content_chunks" in sql or "= ANY" in sql
    ]
    monkeypatch.setattr(psycopg.Connection, "execute", real)

    assert set(ids(alice)) == set(mine)
    assert set(ids(found(api, user="bob"))) == set(bobs)
    assert not set(ids(alice)) & set(bobs)
    alice_id = user_id(api)
    assert len(search_statements) >= 3  # chunk scan, embeddings, items, texts
    for sql, params in search_statements:
        assert "user_id = " in sql
        values = params.values() if isinstance(params, dict) else params
        assert alice_id in values


def test_cursor_from_another_users_search_stays_within_your_own(api, fake) -> None:
    ready(api)
    ready(api, user="bob")
    mine = store(api, fake, *(topic(n, f"Alice {n}") for n in range(3)))
    store(api, fake, *(topic(n, f"Bob {n}") for n in range(3)), user="bob")
    bobs_cursor = found(api, user="bob", limit=1)["nextCursor"]
    assert set(ids(found(api, cursor=bobs_cursor))) <= set(mine)


# --- Keys and decryption (R-7, R-17, R-19) ---


@pytest.fixture
def decryptions(monkeypatch) -> dict:
    """Counts key opens and chunk-field decryptions made by the search route."""
    counts: dict = {"opens": 0, "text": 0, "embedding": 0, "embedding_bin": 0}
    real = browse_routes.open_cipher

    class Counting:
        def __init__(self, cipher) -> None:
            self._cipher = cipher

        def decrypt_bytes(self, value, *, table, row_id, field):
            if table == "content_chunks":
                counts[field] += 1
            return self._cipher.decrypt_bytes(value, table=table, row_id=row_id, field=field)

        def __getattr__(self, name):
            return getattr(self._cipher, name)

    def counting(kek, user):
        counts["opens"] += 1
        return Counting(real(kek, user))

    monkeypatch.setattr(browse_routes, "open_cipher", counting)
    return counts


def test_chunk_text_is_decrypted_only_for_the_page(api, fake, decryptions) -> None:
    five(api, fake)
    body = found(api, limit=2)
    assert len(body["items"]) == 2
    assert decryptions["text"] == 2
    assert decryptions["embedding_bin"] == 10  # title and description chunk of five items


def test_the_key_is_opened_once_per_search(api, fake, decryptions) -> None:
    five(api, fake)
    found(api)
    assert decryptions["opens"] == 1


def test_no_chunks_opens_no_key(api, fake, decryptions) -> None:
    ready(api)
    assert found(api) == {"items": [], "nextCursor": None}
    assert decryptions["opens"] == 0


def test_tampered_chunk_is_500_without_content(api, fake, caplog) -> None:
    ready(api)
    a, b = store(api, fake, topic(1, "First text"), topic(2, "Second text"))
    with api.pg.connect() as conn:  # a 1-bit copy bound to another chunk: AD mismatch
        conn.execute(
            "UPDATE content_chunks SET embedding_bin = (SELECT embedding_bin FROM content_chunks "
            "WHERE content_item_id = %s AND position = 0) "
            "WHERE content_item_id = %s AND position = 0",
            (b, a),
        )
    with caplog.at_level(logging.DEBUG):
        response = search(api)
    assert response.status_code == 500
    assert response.json()["code"] == "INTERNAL"
    assert "First text" not in response.text
    failures = [r.getMessage() for r in caplog.records if "decrypt_failed" in r.getMessage()]
    assert failures == ["outcome=decrypt_failed operation=searchItems field=embedding_bin"]


# --- Paging (R-9) ---


def test_result_set_is_capped(api, fake, monkeypatch) -> None:
    monkeypatch.setattr(search_service, "MAX_RESULTS", 5)
    ready(api)
    store(api, fake, *(topic(n, f"Synthetic description number {n}") for n in range(8)))
    first = found(api, limit=3)
    assert len(first["items"]) == 3 and first["nextCursor"]
    second = found(api, limit=3, cursor=first["nextCursor"])
    assert len(second["items"]) == 2
    assert second["nextCursor"] is None


def test_k_chunks_can_reach_fewer_items_than_k(api, fake, monkeypatch) -> None:
    """K counts chunks, not items: with K = 4 and the two chunks of A and B nearest, the
    search returns A and B only and stops (R-6, R-9)."""
    monkeypatch.setenv("TOPICTRAIL_SEARCH_CANDIDATES", "4")
    ready(api)
    target = "Exactly the text that is searched for"
    near = store(api, fake, *(topic(n, target, title=target) for n in (1, 2)))
    store(api, fake, *(topic(n, f"Other text {n}") for n in (3, 4, 5)))
    fake.query_vector = description_vector(fake, target)
    body = found(api, limit=10)
    assert sorted(ids(body)) == sorted(near)
    assert body["nextCursor"] is None


def test_pages_return_every_result_once_in_order(api, fake) -> None:
    five(api, fake)
    whole = ids(found(api, limit=100))
    assert len(whole) == 5
    pages, cursor = [], None
    while True:
        body = found(api, limit=2, **({"cursor": cursor} if cursor else {}))
        pages.append(ids(body))
        cursor = body["nextCursor"]
        if cursor is None:
            break
    assert [len(p) for p in pages] == [2, 2, 1]
    assert sum(pages, []) == whole
