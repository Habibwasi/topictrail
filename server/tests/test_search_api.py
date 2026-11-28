"""BAC-56 API rules and privacy for `GET /v1/items?q=…` (R-1, R-9, R-10, R-16, R-19, R-20;
R-2 withdrawn by BAC-55 R-11).

The first block needs no database: the request is refused before any query. The rest runs
against PostgreSQL with the fake embedder (skipped without BAC28_TEST_DATABASE_URL).
"""

import base64
import logging
import uuid

import pytest
from fastapi.testclient import TestClient
from psycopg import sql
from test_search_pg import SearchFake, description_vector, five, found, search, store, topic
from test_sync_pg import auth, ready

from app import browse_cursor, config, db
from app.access_log import AccessFormatter
from app.accounts import current_user
from app.embedding import model
from app.embedding.errors import ModelUnavailableError
from app.main import app
from app.repo.users import UserRow
from app.services import search_service
from app.services.search_service import MODEL_UNAVAILABLE

USER = UserRow(uuid.uuid4(), "test-key", b"wrapped")
SECRET = "zebra-quokka-7731"


@pytest.fixture
def offline():
    """The app with no database or keys: only requests refused before any query work."""
    app.dependency_overrides[current_user] = lambda: USER
    app.dependency_overrides[db.get_conn] = lambda: None
    app.dependency_overrides[config.get_kek] = lambda: None
    yield TestClient(app)
    app.dependency_overrides.clear()


def refused(response, location: str) -> dict:
    assert response.status_code == 422, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    body = response.json()
    assert body["code"] == "VALIDATION_FAILED"
    assert [e["location"] for e in body["errors"]] == [location]
    return body


# --- Request rules (R-1, R-2, R-9) ---


@pytest.mark.parametrize("q", ["%20%20", "%20", "%09"])
def test_blank_search_text_is_refused(offline, q: str) -> None:
    refused(offline.get(f"/v1/items?q={q}&mode=SEMANTIC"), "query.q")


def test_search_text_over_500_characters_is_refused(offline) -> None:
    response = offline.get("/v1/items", params={"q": "x" * 501, "mode": "SEMANTIC"})
    refused(response, "query.q")
    assert "x" * 501 not in response.text


def test_every_mode_has_a_ranker() -> None:
    """BAC-55 R-11 withdrew R-2: KEYWORD, HYBRID and the default answer (tested with a
    database in test_search_keyword_pg.py), and the fixed refusal is gone."""
    assert set(search_service.RANKERS) == {"KEYWORD", "SEMANTIC", "HYBRID"}
    assert not hasattr(search_service, "MODE_UNAVAILABLE")


def test_hybrid_of_disjoint_full_lists_holds_max_results(monkeypatch) -> None:
    """BAC-56 R-13 (its "after BAC-55" row): the fused list is cut to `depth`."""
    from types import SimpleNamespace

    from app.search.rank import RankedItem

    full = search_service.MAX_RESULTS
    by_keyword = [RankedItem(uuid.UUID(int=n), 1 / n, None) for n in range(1, full + 1)]
    by_meaning = [RankedItem(uuid.UUID(int=10_000 + n), 1 / n, None) for n in range(1, full + 1)]
    monkeypatch.setattr(search_service, "_embed", lambda ctx: (None, None))
    monkeypatch.setattr(search_service, "keyword_rank", lambda ctx: by_keyword)
    monkeypatch.setattr(search_service, "_semantic_from", lambda ctx, e, q: by_meaning)
    fused = search_service.hybrid_rank(SimpleNamespace(depth=full, timings=None))
    assert len(fused) == full


def test_list_cursor_with_q_is_refused(offline) -> None:
    from datetime import UTC, datetime

    cursor = browse_cursor.encode(datetime(2026, 11, 1, tzinfo=UTC), uuid.uuid4())
    refused(
        offline.get("/v1/items", params={"q": "x", "mode": "SEMANTIC", "cursor": cursor}),
        "query.cursor",
    )


def test_search_cursor_without_q_is_refused(offline) -> None:
    refused(
        offline.get("/v1/items", params={"cursor": browse_cursor.encode_search(2)}), "query.cursor"
    )


def test_garbage_search_cursor_is_refused(offline) -> None:
    params = {"q": "x", "mode": "SEMANTIC", "cursor": "s1.garbage"}
    refused(offline.get("/v1/items", params=params), "query.cursor")


# --- With a database ---


@pytest.fixture
def fake(api) -> SearchFake:
    from app.api import browse_routes

    model_ = SearchFake()
    api.app.dependency_overrides[browse_routes.embedder_loader] = lambda: lambda: model_
    return model_


def test_search_answers_an_item_page_with_scores_and_chunks(api, fake) -> None:
    five(api, fake)
    body = found(api)
    assert len(body["items"]) == 5
    for item in body["items"]:
        assert set(item) >= {"score", "matchedChunk"}
        assert "description" not in item
        assert set(item["matchedChunk"]) == {"position", "textOrigin", "snippet"}


def test_search_cursor_holds_only_the_prefix_and_an_integer(api, fake) -> None:
    five(api, fake)
    cursor = found(api, limit=2)["nextCursor"]
    assert cursor.startswith("s1.")
    body = cursor.removeprefix("s1.")
    assert base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)) == b"2"


def test_search_response_is_not_cached(api, fake) -> None:
    five(api, fake)
    assert search(api).headers["cache-control"] == "private, no-store"


def test_model_unavailable_is_503_and_listing_still_works(api, fake) -> None:
    five(api, fake)
    fake.error = ModelUnavailableError("cannot load the embedding model")
    response = search(api)
    assert response.status_code == 503
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "UNAVAILABLE"
    assert response.json()["detail"] == MODEL_UNAVAILABLE
    assert response.headers["cache-control"] == "private, no-store"
    assert api.get("/v1/items", headers=auth()).status_code == 200


def test_model_loads_on_the_first_search_only(api, monkeypatch, tmp_path) -> None:
    """R-20: `/health` and list requests never load the model; the first search does, once."""
    loads: list[str] = []

    def loading(directory, threads=None, **kwargs):
        loads.append(str(directory))
        return SearchFake()

    monkeypatch.setenv("TOPICTRAIL_MODEL_DIR", str(tmp_path))
    monkeypatch.setattr(model, "E5Embedder", loading)
    monkeypatch.setattr(model, "_embedder", None)
    ready(api)
    assert api.get("/health").status_code == 200
    assert api.get("/v1/items", headers=auth()).status_code == 200
    assert loads == []
    assert search(api).status_code == 200
    assert search(api).status_code == 200
    assert loads == [str(tmp_path)]


# --- Privacy (R-16) ---


@pytest.fixture
def logs(caplog):
    caplog.set_level(logging.DEBUG)
    return caplog


def server_logs(caplog) -> str:
    # The test client (`httpx`) logs its own request URL; that isn't the server.
    return "\n".join(r.getMessage() for r in caplog.records if not r.name.startswith("httpx"))


def test_search_text_and_titles_are_never_logged(api, fake, logs) -> None:
    ready(api)
    store(api, fake, topic(1, "Stored description quokka"))
    response = search(api, SECRET)
    assert response.status_code == 200
    text = server_logs(logs)
    for secret in (SECRET, "A synthetic title", "Stored description quokka"):
        assert secret not in text
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        0,
        '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1:5000", "GET", f"/v1/items?q={SECRET}&mode=SEMANTIC", "1.1", 200),
        None,
    )
    line = AccessFormatter(use_colors=False).format(record)
    assert line.endswith("GET /v1/items 200")
    assert SECRET not in line


def test_embedder_failure_reveals_neither_query_nor_user(api, fake, logs) -> None:
    five(api, fake)
    fake.error = RuntimeError(f"tokenizer choked on {SECRET}")
    response = search(api, SECRET)
    assert response.status_code == 500
    assert response.json()["code"] == "INTERNAL"
    with api.pg.connect() as conn:
        (owner,) = conn.execute("SELECT id FROM users").fetchone()
    text = server_logs(logs)
    for value in (SECRET, str(owner)):
        assert value not in response.text
        assert value not in text
    assert "outcome=embed_failed operation=searchItems error=RuntimeError" in text


def stored_rows_containing(conn, schema: str, needle: bytes) -> list[tuple[str, str]]:
    """Every (table, column) of `schema` with a value containing `needle`: bytea columns as
    they are, every other column as its text form (arrays, JSON and enums included)."""
    columns = conn.execute(
        "SELECT c.table_name, c.column_name, c.data_type FROM information_schema.columns c "
        "JOIN information_schema.tables t USING (table_schema, table_name) "
        "WHERE c.table_schema = %s AND t.table_type = 'BASE TABLE'",
        (schema,),
    ).fetchall()
    assert columns
    hits = []
    for table, column, data_type in columns:
        value = sql.SQL("{}").format(sql.Identifier(column))
        if data_type != "bytea":
            value = sql.SQL("convert_to({}::text, 'UTF8')").format(sql.Identifier(column))
        query = sql.SQL("SELECT count(*) FROM {} WHERE position(%s IN {}) > 0").format(
            sql.Identifier(table), value
        )
        if conn.execute(query, (needle,)).fetchone()[0]:
            hits.append((table, column))
    return hits


def test_search_text_is_not_stored_anywhere(api, fake) -> None:
    five(api, fake)
    fake.query_vector = description_vector(fake, "Synthetic description number 1")
    assert found(api, SECRET)["items"]
    with api.pg.connect() as conn:
        assert stored_rows_containing(conn, api.pg.schema, SECRET.encode()) == []
        # The scan does find a value that is stored, in a text array here.
        conn.execute(
            "UPDATE user_settings SET excluded_sites = array_append(excluded_sites, %s)",
            (SECRET,),
        )
        assert stored_rows_containing(conn, api.pg.schema, SECRET.encode()) == [
            ("user_settings", "excluded_sites")
        ]
