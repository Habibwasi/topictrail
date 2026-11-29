"""BAC-41 query rules without a database: R-2, R-4, R-5, R-8, R-10, R-16."""

import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from app import config, db
from app.accounts import current_user
from app.main import app
from app.repo.users import UserRow
from app.services import search_service

API = yaml.safe_load(
    (Path(__file__).resolve().parents[2] / "docs/design/api/openapi.yaml").read_text()
)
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
        {
            "cursor": None,
            "start": None,
            "end": None,
            "content_type": None,
            "limit": 25,
            "topic_id": None,
        }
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
    # Passed on in UTC (R-4): the same instant, offset zero.
    assert client.calls[0]["start"] == datetime(2026, 10, 31, 23, tzinfo=UTC)
    assert client.calls[0]["start"].utcoffset().total_seconds() == 0
    assert client.calls[1]["end"] == datetime(2026, 11, 1, tzinfo=UTC)


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("to", "9999-12-31T23:00:00-12:00"),  # overflows on conversion to UTC
        ("from", "0001-01-01T00:00:00+14:00"),  # underflows on conversion to UTC
        ("from", "1969-12-31T23:59:59Z"),
        ("to", "9999-01-01T00:00:01Z"),
        ("from", "1970-01-01T00:59:59+01:00"),  # 1969 in UTC
    ],
)
def test_date_out_of_range_is_refused_without_echo(client, name: str, value: str) -> None:
    response = client.get("/v1/items", params={name: value})
    body = problem(response, 422, f"query.{name}")
    assert body["errors"][0]["message"] == "Date out of range"
    assert value not in response.text
    assert value.split("T")[0] not in response.text
    assert client.calls == []


def test_overflowing_bounds_are_refused_before_comparing(client) -> None:
    """Comparing two extreme aware values could overflow too; the bounds check comes first."""
    params = {"from": "0001-01-01T00:00:00+14:00", "to": "9999-12-31T23:00:00-12:00"}
    problem(client.get("/v1/items", params=params), 422, "query.from")


def test_range_edges_are_accepted(client) -> None:
    params = {"from": "1970-01-01T00:00:00Z", "to": "9999-01-01T00:00:00Z"}
    assert client.get("/v1/items", params=params).status_code == 200
    assert client.calls == [
        {
            "cursor": None,
            "start": datetime(1970, 1, 1, tzinfo=UTC),
            "end": datetime(9999, 1, 1, tzinfo=UTC),
            "content_type": None,
            "limit": 25,
            "topic_id": None,
        }
    ]


def test_content_type_must_be_known(client) -> None:
    problem(client.get("/v1/items?contentType=PODCAST"), 422, "query.contentType")
    assert client.get("/v1/items?contentType=VIDEO").status_code == 200
    assert client.calls[-1]["content_type"] == "VIDEO"


def test_search_without_mode_searches_hybrid(client, monkeypatch) -> None:
    """BAC-55 R-11: a missing `mode` with `q` means the contract's default, `HYBRID`."""
    modes: list[str] = []

    def fake_search(*args, mode, **kwargs):
        modes.append(mode)
        return [], None

    monkeypatch.setattr(search_service, "search", fake_search)
    response = client.get("/v1/items?q=secretword")
    assert response.status_code == 200
    assert modes == ["HYBRID"]
    assert client.calls == []


def test_topic_filter_is_passed_on(client) -> None:
    """BAC-57 R-23 (replaces BAC-41 R-8's `422` for `topicId`)."""
    topic = uuid.uuid4()
    assert client.get(f"/v1/items?topicId={topic}").status_code == 200
    assert client.calls[-1]["topic_id"] == topic
    problem(client.get("/v1/items?topicId=not-a-uuid"), 422, "query.topicId")


def test_mode_is_validated_and_otherwise_ignored(client) -> None:
    problem(client.get("/v1/items?mode=FUZZY"), 422, "query.mode")
    assert client.get("/v1/items?mode=KEYWORD").status_code == 200
    assert client.calls == [
        {
            "cursor": None,
            "start": None,
            "end": None,
            "content_type": None,
            "limit": 25,
            "topic_id": None,
        }
    ]


@pytest.mark.parametrize("path", ["/v1/items/not-a-uuid", "/v1/items/delete"])
def test_item_id_must_be_a_uuid(client, path: str) -> None:
    body = problem(client.get(path), 422, "path.itemId")
    # R-19: the contract lists this `422` for getItem, and the body matches it.
    response = API["paths"]["/v1/items/{itemId}"]["get"]["responses"]["422"]
    name = response["$ref"].rsplit("/", 1)[-1]
    schema = API["components"]["responses"][name]["content"]["application/problem+json"]["schema"]
    Draft202012Validator({**schema, "components": API["components"]}).validate(body)
