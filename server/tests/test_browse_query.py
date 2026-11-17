"""BAC-41 query rules without a database: R-2, R-4, R-5, R-8, R-10, R-16."""

import uuid

import pytest
from fastapi.testclient import TestClient

from app import config, db
from app.accounts import current_user
from app.main import app
from app.repo.users import UserRow
from app.services import search_service

USER = UserRow(uuid.uuid4(), "test-key", b"wrapped")


@pytest.fixture
def client(monkeypatch):
    calls: list[dict] = []

    def fake_list(conn, user_id, open_cipher, **kwargs):
        calls.append(kwargs)
        return [], None

    monkeypatch.setattr(search_service, "list_items", fake_list)
    app.dependency_overrides[current_user] = lambda: USER
    app.dependency_overrides[db.get_conn] = lambda: None
    app.dependency_overrides[config.get_kek] = lambda: None
    test_client = TestClient(app)
    test_client.calls = calls
    yield test_client
    app.dependency_overrides.clear()


def problem(response, status: int, location: str) -> dict:
    assert response.status_code == status, response.text
    assert response.headers["content-type"].startswith("application/problem+json")
    body = response.json()
    assert body["code"] == "VALIDATION_FAILED"
    assert [e["location"] for e in body["errors"]] == [location]
    return body


def test_defaults(client) -> None:
    response = client.get("/v1/items")
    assert response.status_code == 200
    assert response.json() == {"items": [], "nextCursor": None}
    assert client.calls == [
        {"cursor": None, "start": None, "end": None, "content_type": None, "limit": 25}
    ]


@pytest.mark.parametrize("value", ["0", "101", "x"])
def test_limit_out_of_range(client, value: str) -> None:
    problem(client.get(f"/v1/items?limit={value}"), 422, "query.limit")
    assert client.calls == []


def test_naive_date_time_is_refused(client) -> None:
    problem(client.get("/v1/items?from=2026-11-01T00:00:00"), 422, "query.from")


@pytest.mark.parametrize(
    ("start", "end"),
    [
        ("2026-11-01T00:00:00Z", "2026-11-01T00:00:00Z"),
        ("2026-11-02T00:00:00Z", "2026-11-01T00:00:00Z"),
    ],
)
def test_from_must_be_before_to(client, start: str, end: str) -> None:
    problem(client.get("/v1/items", params={"from": start, "to": end}), 422, "query.from")
    assert client.calls == []


def test_one_bound_alone_is_fine(client) -> None:
    assert client.get("/v1/items", params={"from": "2026-11-01T00:00:00+01:00"}).status_code == 200
    assert client.get("/v1/items", params={"to": "2026-11-01T00:00:00Z"}).status_code == 200
    assert client.calls[0]["start"].utcoffset().total_seconds() == 3600
    assert client.calls[1]["end"] is not None


def test_content_type_must_be_known(client) -> None:
    problem(client.get("/v1/items?contentType=PODCAST"), 422, "query.contentType")
    assert client.get("/v1/items?contentType=VIDEO").status_code == 200
    assert client.calls[-1]["content_type"] == "VIDEO"


def test_search_text_is_refused_without_echo(client) -> None:
    response = client.get("/v1/items?q=secretword")
    body = problem(response, 422, "query.q")
    assert body["errors"][0]["message"] == "Search is not available yet"
    assert "secretword" not in response.text
    assert client.calls == []


def test_topic_filter_is_refused(client) -> None:
    body = problem(client.get(f"/v1/items?topicId={uuid.uuid4()}"), 422, "query.topicId")
    assert body["errors"][0]["message"] == "Topics are not available yet"


def test_mode_is_validated_and_otherwise_ignored(client) -> None:
    problem(client.get("/v1/items?mode=FUZZY"), 422, "query.mode")
    assert client.get("/v1/items?mode=KEYWORD").status_code == 200
    assert client.calls == [
        {"cursor": None, "start": None, "end": None, "content_type": None, "limit": 25}
    ]


@pytest.mark.parametrize("path", ["/v1/items/not-a-uuid", "/v1/items/delete"])
def test_item_id_must_be_a_uuid(client, path: str) -> None:
    problem(client.get(path), 422, "path.itemId")
