"""BAC-55 keyword and hybrid search against real PostgreSQL (synthetic data only), with the
fake embedder and local keys. Skipped without BAC28_TEST_DATABASE_URL; CI runs them.

R-1, R-2, R-5, R-7 to R-13, R-15, R-20. Items are uploaded through `POST /v1/sync/items`, so
titles and descriptions are encrypted exactly as in production.
"""

import logging
import uuid

import pytest
from test_browse_pg import clip
from test_search_api import SECRET, server_logs
from test_search_pg import SearchFake, store, user_id
from test_sync_pg import auth, conforms, ready, web

from app.api import browse_routes
from app.embedding.errors import ModelUnavailableError
from app.repo import items as items_repo
from app.services import search_service
from app.services.search_service import MODEL_UNAVAILABLE, TOO_MANY_FOR_KEYWORD

LAST_WEEK = ("2026-11-16T00:00:00Z", "2026-11-23T00:00:00Z")
DAYS = ["2026-11-03T10:00:00Z", "2026-11-11T10:00:00Z", "2026-11-19T10:00:00Z"]

# Unrelated subjects for the synthetic archive (English and Danish). None of them holds a
# query word of the tests below.
SUBJECTS = [
    ("Sourdough bread baking", "Feeding the starter and shaping loaves by hand."),
    ("Garden soil basics", "Compost, drainage and why worms matter for vegetables."),
    ("Jazz chord voicings", "Shell voicings and guide tones on the piano."),
    ("Marathon training plan", "Long runs, tapering and pacing for the first race."),
    ("Bird migration routes", "Storks and swallows crossing the Mediterranean each autumn."),
    ("Coffee roasting at home", "First crack, second crack and resting the beans."),
    ("Chess opening principles", "Control the centre, develop pieces, castle early."),
    ("Opskrift på rugbrød", "Surdej, kerner og lang hævning i køleskabet."),
    ("Cykelruter i København", "Grønne ruter langs søerne og havnen."),
    ("Budget spreadsheets", "Tracking monthly costs with simple formulas."),
]


def item(n: int, title: str, description: str | None, at: str = DAYS[1], **changes) -> dict:
    return clip(n, at=at, title=title, description=description, **changes)


def archive(start: int = 100, size: int = 40) -> list[dict]:
    """`size` unrelated items spread over three weeks."""
    return [
        item(
            start + i,
            f"{SUBJECTS[i % len(SUBJECTS)][0]} {i}",
            f"A short piece about this: {SUBJECTS[i % len(SUBJECTS)][1]}",
            at=DAYS[i % 3],
        )
        for i in range(size)
    ]


@pytest.fixture
def fake(api) -> SearchFake:
    model = SearchFake()
    api.app.dependency_overrides[browse_routes.embedder_loader] = lambda: lambda: model
    return model


def search(api, q: str, mode: str | None = "KEYWORD", user: str = "alice", **params):
    query = {"q": q} | ({"mode": mode} if mode else {}) | params
    return api.get("/v1/items", headers=auth(user), params=query)


def found(api, q: str, mode: str | None = "KEYWORD", user: str = "alice", **params) -> dict:
    response = search(api, q, mode, user, **params)
    assert response.status_code == 200, response.text
    conforms("ItemPage", response.json())
    return response.json()


def ids(body: dict) -> list[str]:
    return [entry["id"] for entry in body["items"]]


def scores(body: dict) -> dict[str, float]:
    return {entry["title"]: entry["score"] for entry in body["items"]}


# --- Request and ranking (R-1, R-2, R-7, R-8) ---


def test_keyword_search_ranks_items_without_chunks(api, fake) -> None:
    ready(api)
    rust, _ = store(
        api,
        fake,
        item(1, "Rust ownership explained", "Moves and borrows."),
        item(2, "Bread at home", "Flour and water."),
        embed=False,
    )
    body = found(api, "rust ownership")
    assert ids(body) == [rust]
    assert "matchedChunk" not in body["items"][0]
    assert body["items"][0]["score"] > 0
    assert fake.queries == []  # KEYWORD never touches the model (R-12)


def test_query_without_terms_is_an_empty_page(api, fake) -> None:
    ready(api)
    store(api, fake, item(1, "Anything", None), embed=False)
    assert found(api, "?!") == {"items": [], "nextCursor": None}


def test_users_never_see_or_influence_each_other(api, fake) -> None:
    """R-5, R-13: same title for both; Bob's extra items change nothing for Alice."""
    ready(api, "alice")
    ready(api, "bob")
    (alice_item,) = store(api, fake, item(1, "Rust ownership explained", None), embed=False)
    before = found(api, "rust")["items"][0]["score"]
    bob_items = store(
        api,
        fake,
        item(2, "Rust ownership explained", None),
        *(item(10 + n, f"Rust note {n}", None) for n in range(5)),
        user="bob",
        embed=False,
    )
    body = found(api, "rust")
    assert ids(body) == [alice_item]
    assert body["items"][0]["score"] == before
    assert set(ids(found(api, "rust", user="bob"))) == set(bob_items)


def test_filters_apply_before_ranking_and_statistics(api, fake) -> None:
    """R-2, R-5: Alice's filtered search scores exactly like Bob's archive of only those items."""
    ready(api, "alice")
    ready(api, "bob")
    week = [
        item(1, "Kafka streams intro", "Topics and partitions.", at=DAYS[2]),
        item(2, "Kafka consumer groups", None, at=DAYS[2]),
        item(3, "Sourdough bread", None, at=DAYS[2]),
    ]
    older = [
        item(4, "Kafka streams intro", None, at=DAYS[0]),
        web("https://example.org/kafka", title="Kafka", description="Kafka kafka."),
    ]
    store(api, fake, *week, *older, embed=False)
    store(api, fake, *(dict(i, clientItemId=str(uuid.uuid4())) for i in week), user="bob")
    alice = found(api, "kafka streams", **{"from": LAST_WEEK[0], "to": LAST_WEEK[1]})
    bob = found(api, "kafka streams", user="bob")
    assert scores(alice) == scores(bob)
    assert len(alice["items"]) == 2
    articles = found(api, "kafka", contentType="ARTICLE")
    assert [entry["title"] for entry in articles["items"]] == ["Kafka"]


def test_pages_return_every_hit_once_in_order(api, fake) -> None:
    ready(api)
    store(api, fake, *(item(n, f"Kafka note {n}", "x " * n) for n in range(7)), embed=False)
    store(api, fake, item(50, "Unrelated", None), embed=False)
    everything = ids(found(api, "kafka", limit=100))
    assert len(everything) == 7
    seen, cursor = [], None
    while True:
        body = found(api, "kafka", limit=2, **({"cursor": cursor} if cursor else {}))
        seen += ids(body)
        cursor = body["nextCursor"]
        if cursor is None:
            break
    assert seen == everything


def test_text_batches_cover_every_item_once(api, fake) -> None:
    ready(api)
    stored = store(api, fake, *(item(n, f"Item {n}", None) for n in range(5)), embed=False)
    with api.pg.connect() as conn:
        batches = list(
            items_repo.texts_for_search(
                conn, user_id(api), start=None, end=None, content_type=None, batch=2
            )
        )
    assert [len(b) for b in batches] == [2, 2, 1]
    assert sorted(str(row[0]) for b in batches for row in b) == sorted(stored)


def test_tampered_title_is_500_without_content(api, fake, caplog) -> None:
    ready(api)
    a, b = store(
        api, fake, item(1, "Kafka secret title", None), item(2, "Other", None), embed=False
    )
    with api.pg.connect() as conn:  # another row's ciphertext: its associated data won't match
        conn.execute(
            "UPDATE content_items SET title = (SELECT title FROM content_items WHERE id = %s) "
            "WHERE id = %s",
            (b, a),
        )
    caplog.set_level(logging.DEBUG)
    response = search(api, "kafka")
    assert response.status_code == 500
    assert response.json()["code"] == "INTERNAL"
    text = server_logs(caplog)
    assert "outcome=decrypt_failed operation=searchItems field=title" in text
    assert "secret" not in text.lower()
    assert "secret" not in response.text.lower()


# --- FR-6 scenarios (R-15) ---


def test_fr6_known_item_last_week(api, fake) -> None:
    """ "What article did I read last week?": a title phrase plus last week's dates."""
    ready(api)
    target, older = store(
        api,
        fake,
        item(1, "Kubernetes operator tutorial", "Writing a controller.", at=DAYS[2]),
        item(2, "Kubernetes operator tutorial", "Writing a controller.", at=DAYS[0]),
        embed=False,
    )
    store(api, fake, *archive(), embed=False)
    body = found(api, "kubernetes operator tutorial", **{"from": LAST_WEEK[0], "to": LAST_WEEK[1]})
    assert ids(body)[0] == target
    assert older not in ids(body)


def test_fr6_single_fact(api, fake) -> None:
    """ "What did I read about photosynthesis?": common words, one rare term."""
    ready(api)
    store(api, fake, *archive(size=20), embed=False)
    (target,) = store(
        api,
        fake,
        item(1, "Why leaves are green", "Chlorophyll and photosynthesis in plain words."),
        embed=False,
    )
    store(api, fake, *archive(start=200, size=20), embed=False)
    body = found(api, "what did I read about photosynthesis")
    assert ids(body)[0] == target
    assert len(body["items"]) > 1  # "about" matched the archive too, with less weight


def test_fr6_multi_item_gathering(api, fake) -> None:
    """ "Show me everything I read about LLM": every LLM item, none below a distractor."""
    ready(api)
    llm = store(
        api,
        fake,
        item(1, "LLM evaluation basics", "Benchmarks and their limits."),
        item(2, "Fine-tuning an LLM cheaply", "Adapters on one GPU."),
        item(3, "LLM agents in practice", "Tools, loops and failure cases."),
        item(4, "Prompting an LLM well", "Examples first."),
        item(5, "Running a local LLM", "Quantised weights on a laptop."),
        item(6, "Weekly reading notes", "This week: an LLM paper on retrieval."),
        embed=False,
    )
    distractors = store(
        api,
        fake,
        *(
            item(20 + n, f"Workshop diary {n}", f"Building scale models of ships and trains {n}.")
            for n in range(10)
        ),
        embed=False,
    )
    store(api, fake, *archive(size=24), embed=False)
    ranked = ids(found(api, "llm models", limit=100))
    assert set(llm) <= set(ranked)
    worst_llm = max(ranked.index(i) for i in llm)
    best_distractor = min(ranked.index(i) for i in distractors)
    assert worst_llm < best_distractor
    assert ranked.index(llm[0]) < ranked.index(llm[5])  # title beats description


def test_title_hit_ranks_above_equal_description_hit(api, fake) -> None:
    ready(api)
    in_title, in_description = store(
        api,
        fake,
        item(1, "LLM guide", "short intro text here"),
        item(2, "Guide intro", "llm short text here"),
        embed=False,
    )
    assert ids(found(api, "llm")) == [in_title, in_description]


# --- Hybrid and default mode (R-10, R-11, R-12) ---


@pytest.mark.parametrize("mode", ["HYBRID", None])
def test_hybrid_and_default_fuse_keyword_and_semantic(api, fake, mode) -> None:
    ready(api)
    embedded = store(api, fake, item(1, "Kafka streams", "Topics and partitions."))[0]
    keyword_only = store(api, fake, item(2, "Kafka consumer", None), embed=False)[0]
    store(api, fake, item(3, "Bread", "Flour."))
    body = found(api, "kafka", mode)
    by_id = {entry["id"]: entry for entry in body["items"]}
    assert {embedded, keyword_only} <= set(by_id)
    assert "matchedChunk" in by_id[embedded]
    assert "matchedChunk" not in by_id[keyword_only]
    assert len(body["items"]) <= search_service.MAX_RESULTS
    assert fake.queries == ["kafka"]  # embedded once


@pytest.fixture
def spied(monkeypatch) -> list[str]:
    calls: list[str] = []
    for name in ("count_for_search", "texts_for_search"):
        real = getattr(items_repo, name)

        def spy(*args, _real=real, _name=name, **kwargs):
            calls.append(_name)
            return _real(*args, **kwargs)

        monkeypatch.setattr(items_repo, name, spy)
    return calls


@pytest.mark.parametrize("mode", ["HYBRID", None])
def test_hybrid_without_model_is_503_before_reading_text(api, fake, spied, mode) -> None:
    ready(api)
    store(api, fake, item(1, "Kafka streams", None), embed=False)
    fake.error = ModelUnavailableError("cannot load the embedding model")
    response = search(api, "kafka", mode)
    assert response.status_code == 503
    assert response.json()["code"] == "UNAVAILABLE"
    assert response.json()["detail"] == MODEL_UNAVAILABLE
    assert spied == []


def test_keyword_works_without_model(api, fake) -> None:
    ready(api)
    store(api, fake, item(1, "Kafka streams", None), embed=False)
    fake.error = ModelUnavailableError("cannot load the embedding model")
    assert len(found(api, "kafka")["items"]) == 1


# --- Candidate cap (R-20) ---


@pytest.mark.parametrize("mode", ["KEYWORD", "HYBRID"])
def test_over_the_cap_is_a_fixed_422_before_reading_text(
    api, fake, spied, monkeypatch, mode
) -> None:
    ready(api)
    store(api, fake, *(item(n, f"Kafka {n}", None, at=DAYS[n % 3]) for n in range(5)), embed=False)
    monkeypatch.setattr(search_service, "KEYWORD_MAX_CANDIDATES", 3)
    response = search(api, "kafka", mode)
    assert response.status_code == 422
    body = response.json()
    assert body["errors"] == [{"location": "query.mode", "message": TOO_MANY_FOR_KEYWORD}]
    assert "kafka" not in response.text.lower()
    assert "texts_for_search" not in spied
    narrowed = found(api, "kafka", mode, **{"from": LAST_WEEK[0], "to": LAST_WEEK[1]})
    assert len(narrowed["items"]) >= 1


@pytest.mark.parametrize("mode", ["KEYWORD", "HYBRID"])
def test_the_cap_is_inclusive_and_its_422_is_not_logged(
    api, fake, monkeypatch, caplog, mode
) -> None:
    ready(api)
    store(api, fake, *(item(n, f"Kafka {n}", None) for n in range(5)), embed=False)
    caplog.set_level(logging.DEBUG)
    monkeypatch.setattr(search_service, "KEYWORD_MAX_CANDIDATES", 4)
    assert search(api, "kafka", mode).status_code == 422
    text = server_logs(caplog)
    assert "kafka" not in text.lower()
    monkeypatch.setattr(search_service, "KEYWORD_MAX_CANDIDATES", 5)
    assert len(found(api, "kafka", mode)["items"]) == 5


def test_items_stored_after_the_count_are_not_read_past_the_cap(api, fake, monkeypatch) -> None:
    ready(api)
    store(api, fake, *(item(n, f"Kafka {n}", None) for n in range(5)), embed=False)
    monkeypatch.setattr(search_service, "KEYWORD_MAX_CANDIDATES", 3)
    monkeypatch.setattr(items_repo, "count_for_search", lambda *a, **k: 3)  # 2 arrive later
    assert len(found(api, "kafka")["items"]) == 3


def test_model_failure_wins_over_the_cap(api, fake, monkeypatch) -> None:
    ready(api)
    store(api, fake, *(item(n, f"Kafka {n}", None) for n in range(5)), embed=False)
    monkeypatch.setattr(search_service, "KEYWORD_MAX_CANDIDATES", 3)
    fake.error = ModelUnavailableError("cannot load the embedding model")
    assert search(api, "kafka", "HYBRID").status_code == 503


# --- Privacy (R-13) ---


@pytest.mark.parametrize("mode", ["KEYWORD", "HYBRID"])
def test_search_text_and_titles_are_never_logged(api, fake, caplog, mode) -> None:
    ready(api)
    store(api, fake, item(1, f"Title with {SECRET}", "Description quokka-unique"))
    caplog.set_level(logging.DEBUG)
    assert found(api, SECRET, mode)["items"]
    text = server_logs(caplog)
    for secret in (SECRET, "Title with", "quokka-unique"):
        assert secret not in text


@pytest.mark.parametrize("mode", ["KEYWORD", "SEMANTIC", "HYBRID"])
def test_every_mode_is_not_cached(api, fake, mode) -> None:
    ready(api)
    store(api, fake, item(1, "Kafka", None))
    assert search(api, "kafka", mode).headers["cache-control"] == "private, no-store"


def test_only_own_user_rows_are_read(api, fake, monkeypatch) -> None:
    """R-13: every statement of the keyword path names the caller's `user_id`."""
    ready(api)
    store(api, fake, item(1, "Kafka", None), embed=False)
    owner = user_id(api)
    statements: list[tuple[str, object]] = []
    import psycopg

    real = psycopg.Connection.execute

    def recording(self, query, params=None, **kwargs):
        statements.append((str(query), params))
        return real(self, query, params, **kwargs)

    monkeypatch.setattr(psycopg.Connection, "execute", recording)
    found(api, "kafka")
    reads = [(q, p) for q, p in statements if "content_items" in q]
    assert reads
    for query, params in reads:
        assert "user_id" in query
        values = params.values() if isinstance(params, dict) else params
        assert owner in values, query


def test_search_returns_the_video_id_from_the_address(api, fake) -> None:
    """BAC-88 R-2: search, like browse, takes `platformItemId` from the encrypted address."""
    ready(api)
    rust, _ = store(
        api,
        fake,
        item(1, "Rust ownership explained", "Moves and borrows."),
        item(2, "Bread at home", "Flour and water."),
        embed=False,
    )
    (hit,) = found(api, "rust ownership")["items"]
    assert hit["id"] == rust
    assert hit["platformItemId"] == "vid00000001"
