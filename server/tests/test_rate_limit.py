"""BAC-81: per-user rate limits (R-1 to R-5)."""

import uuid

import pytest
from test_sync_pg import auth, count, ready, upload, video

from app import rate_limit
from app.rate_limit import SlidingWindow


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_the_window_allows_the_limit_then_says_how_long_to_wait() -> None:
    clock = Clock()
    window = SlidingWindow(2, 60.0, clock)
    alice, bob = uuid.uuid4(), uuid.uuid4()
    assert window.hit(alice) is None
    clock.now += 10
    assert window.hit(alice) is None
    assert window.hit(alice) == 50  # the first hit leaves the window in 50 s
    assert window.hit(bob) is None  # per user
    clock.now += 50
    assert window.hit(alice) is None
    clock.now += 0.2
    assert window.hit(alice) == 10  # rounded up, never 0


def test_idle_users_are_forgotten(monkeypatch) -> None:
    clock = Clock()
    window = SlidingWindow(1, 60.0, clock)
    first = uuid.uuid4()
    window.hit(first)
    clock.now += 61
    for _ in range(10_001):
        window.hit(uuid.uuid4())
    assert first not in window._hits


@pytest.fixture
def small_limits(monkeypatch):
    for name in ("UPLOADS", "SEARCHES", "EXPORTS"):
        monkeypatch.setattr(rate_limit, name, SlidingWindow(2, 60.0))


def assert_limited(response) -> None:
    assert response.status_code == 429
    assert response.json()["code"] == "RATE_LIMITED"
    assert int(response.headers["Retry-After"]) >= 1


def test_uploads_are_limited_per_user_before_anything_is_stored(api, small_limits) -> None:
    for user in ("alice", "bob"):
        ready(api, user)
    for _ in range(2):
        assert upload(api, video()).status_code == 200
    before = count(api, "content_items")
    assert_limited(upload(api, video()))
    assert count(api, "content_items") == before
    assert upload(api, video(), user="bob").status_code == 200  # another user is unaffected


def test_searches_are_limited_but_listing_is_not(api, small_limits) -> None:
    for _ in range(2):
        response = api.get("/v1/items", params={"q": "x", "mode": "KEYWORD"}, headers=auth())
        assert response.status_code == 200
    assert_limited(api.get("/v1/items", params={"q": "x", "mode": "KEYWORD"}, headers=auth()))
    for _ in range(3):
        assert api.get("/v1/items", headers=auth()).status_code == 200


def test_a_rejected_search_is_not_counted(api, small_limits) -> None:
    for _ in range(3):
        assert api.get("/v1/items", params={"q": " "}, headers=auth()).status_code == 422
    assert (
        api.get("/v1/items", params={"q": "x", "mode": "KEYWORD"}, headers=auth()).status_code
        == 200
    )


def test_exports_are_limited(api, small_limits) -> None:
    for _ in range(2):
        assert api.get("/v1/export", headers=auth()).status_code == 200
    assert_limited(api.get("/v1/export", headers=auth()))
