"""`/v1` responses are never cached by the Hosting CDN or the browser (BAC-54 R-14a).

No database: the user and connection dependencies are replaced where a route needs them.
"""

import uuid

import pytest
from fastapi.testclient import TestClient

from app import accounts, db
from app.main import app
from app.repo.users import UserRow

NO_STORE = "private, no-store"


@pytest.fixture
def client():
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_refused_request_is_not_stored(client):
    response = client.get("/v1/settings")  # no token
    assert response.status_code in (401, 503)
    assert response.headers["cache-control"] == NO_STORE


def test_validation_error_is_not_stored(client):
    app.dependency_overrides[accounts.current_user] = lambda: UserRow(uuid.uuid4(), "k", b"w")
    app.dependency_overrides[db.get_conn] = lambda: None
    response = client.post("/v1/sync/items", json={"items": "not a list"})
    assert response.status_code == 422
    assert response.headers["cache-control"] == NO_STORE


def test_unknown_api_path_is_not_stored(client):
    response = client.get("/v1/does-not-exist")
    assert response.status_code == 404
    assert response.headers["cache-control"] == NO_STORE


def test_health_and_lookalike_paths_are_left_alone(client):
    assert "cache-control" not in client.get("/health").headers
    assert "cache-control" not in client.get("/v1x").headers
