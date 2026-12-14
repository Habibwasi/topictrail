"""BAC-41 against real PostgreSQL (synthetic data only). Skipped without
BAC28_TEST_DATABASE_URL; CI runs them in the `server` job.

Items are created through `POST /v1/sync/items`, so they are encrypted exactly as in
production.
"""

import logging
import uuid
from datetime import datetime

import pytest
from test_sync_pg import auth, conforms, event, ready, upload, web

from app.api import browse_routes

TITLE = "A synthetic title about vector search"
DESCRIPTION = "A synthetic description that must never be logged"


def clip(n: int, at: str = "2026-10-30T14:05:00Z", ratio: float = 0.25, **changes) -> dict:
    """Video `n` (its own URL) captured at `at`, with one event at the same time."""
    video_id = f"vid{n:08d}"
    return {
        "clientItemId": str(uuid.uuid4()),
        "archiveGeneration": 0,
        "platform": "YOUTUBE",
        "platformItemId": video_id,
        "sourceUrl": f"https://www.youtube.com/watch?v={video_id}",
        "title": f"{TITLE} {n}",
        "description": DESCRIPTION,
        "contentType": "VIDEO",
        "capturedAt": at,
        "events": [event(ratio, occurredAt=at)],
        **changes,
    }


def stored(api, *items, user: str = "alice") -> list[str]:
    """Upload, check every item was accepted, return their server IDs."""
    response = upload(api, *items, user=user)
    assert response.status_code == 200, response.text
    assert response.json()["rejected"] == []
    with api.pg.connect() as conn:
        return [
            str(
                conn.execute(
                    "SELECT content_item_id FROM upload_receipts WHERE client_item_id = %s",
                    (item["clientItemId"],),
                ).fetchone()[0]
            )
            for item in items
        ]


def page(api, user: str = "alice", **params):
    response = api.get("/v1/items", headers=auth(user), params=params)
    assert response.status_code == 200, response.text
    conforms("ItemPage", response.json())
    return response.json()


def ids(body: dict) -> list[str]:
    return [item["id"] for item in body["items"]]


def walk(api, user: str = "alice", **params) -> list[list[str]]:
    """Follow `nextCursor` to the end; the IDs of every page."""
    pages, cursor = [], None
    while True:
        body = page(api, user, **params, **({"cursor": cursor} if cursor else {}))
        pages.append(ids(body))
        cursor = body["nextCursor"]
        if cursor is None:
            return pages


@pytest.fixture
def cipher_opens(monkeypatch) -> list[str]:
    """Records every time a route opens a user's key (R-11)."""
    opened: list[str] = []
    real = browse_routes.open_cipher

    def counting(kek, user):
        opened.append(str(user.id))
        return real(kek, user)

    monkeypatch.setattr(browse_routes, "open_cipher", counting)
    return opened


# --- Order and paging (R-1 to R-3, R-6, R-11) ---


def test_newest_first_by_first_capture(api) -> None:
    ready(api)
    a, b, c = stored(
        api,
        clip(1, "2026-10-30T10:00:00Z"),
        clip(2, "2026-10-30T12:00:00Z"),
        clip(3, "2026-10-30T11:00:00Z"),
    )
    assert ids(page(api)) == [b, c, a]


def test_same_capture_time_is_ordered_by_id(api) -> None:
    ready(api)
    same = stored(api, clip(1), clip(2), clip(3))
    expected = sorted(same, key=uuid.UUID, reverse=True)
    assert ids(page(api)) == expected
    assert walk(api, limit=1) == [[i] for i in expected]


def test_pages_cover_every_item_once(api) -> None:
    ready(api)
    stored_ids = stored(api, *(clip(n, f"2026-10-{10 + n:02d}T10:00:00Z") for n in range(7)))
    pages = walk(api, limit=3)
    assert [len(p) for p in pages] == [3, 3, 1]
    assert sum(pages, []) == list(reversed(stored_ids))


def test_exactly_one_full_page_has_no_cursor(api) -> None:
    ready(api)
    stored(api, clip(1), clip(2), clip(3))
    body = page(api, limit=3)
    assert len(body["items"]) == 3
    assert body["nextCursor"] is None


def test_no_items_opens_no_key(api, cipher_opens) -> None:
    ready(api)
    assert page(api) == {"items": [], "nextCursor": None}
    assert cipher_opens == []


def test_one_key_open_per_request(api, cipher_opens) -> None:
    ready(api)
    stored(api, clip(1), clip(2), clip(3))
    page(api)
    assert len(cipher_opens) == 1


def test_new_upload_does_not_shift_an_open_listing(api) -> None:
    ready(api)
    stored(api, *(clip(n, f"2026-10-{10 + n:02d}T10:00:00Z") for n in range(4)))
    first = page(api, limit=2)
    (newest,) = stored(api, clip(9, "2026-11-01T10:00:00Z"))
    second = page(api, limit=2, cursor=first["nextCursor"])
    assert not set(ids(first)) & set(ids(second))
    assert newest not in ids(second)
    assert ids(page(api, limit=1)) == [newest]


# --- Date range and content type (R-4, R-5, Decision 1) ---


def test_range_edges_from_inclusive_to_exclusive(api) -> None:
    ready(api)
    _, at_from, before_to, _ = stored(
        api,
        clip(1, "2026-10-13T23:59:59.999999Z"),
        clip(2, "2026-10-14T00:00:00Z"),
        clip(3, "2026-10-15T23:59:59.999999Z"),
        clip(4, "2026-10-16T00:00:00Z"),
    )
    body = page(api, **{"from": "2026-10-14T00:00:00Z", "to": "2026-10-16T00:00:00Z"})
    assert ids(body) == [before_to, at_from]


def test_range_matches_the_first_capture_only(api) -> None:
    """Decision 1: first watched 1 October, watched again 15 October; it shows 1 October."""
    ready(api)
    (item,) = stored(api, clip(1, "2026-10-01T10:00:00Z"))
    stored(api, clip(1, "2026-10-15T10:00:00Z"))  # merged into the same row
    assert page(api, **{"from": "2026-10-14T00:00:00Z", "to": "2026-10-16T00:00:00Z"}) == {
        "items": [],
        "nextCursor": None,
    }
    body = page(api, **{"from": "2026-10-01T00:00:00Z", "to": "2026-10-02T00:00:00Z"})
    assert ids(body) == [item]
    assert body["items"][0]["capturedAt"] == "2026-10-01T10:00:00Z"
    assert body["items"][0]["lastCapturedAt"] == "2026-10-15T10:00:00Z"


def test_range_ignores_an_event_between_captures(api) -> None:
    ready(api)
    stored(api, clip(1, "2026-10-01T10:00:00Z"))
    middle = clip(1, "2026-10-20T10:00:00Z")
    middle["events"] = [event(0.25, occurredAt="2026-10-15T10:00:00Z")]
    stored(api, middle)
    body = page(api, **{"from": "2026-10-14T00:00:00Z", "to": "2026-10-16T00:00:00Z"})
    assert body["items"] == []


@pytest.mark.parametrize(
    "bounds",
    [
        {"from": "2026-10-05T00:00:00Z"},
        {"to": "2026-10-05T00:00:00Z"},
        {"from": "2026-10-03T00:00:00+02:00", "to": "2026-10-08T00:00:00Z"},
    ],
)
def test_every_listed_item_was_first_captured_in_the_range(api, bounds) -> None:
    ready(api)
    stored(api, *(clip(n, f"2026-10-{n:02d}T12:00:00Z") for n in range(1, 10)))
    stored(api, clip(1, "2026-10-09T12:00:00Z"))  # re-capture of the 1 October item
    start = datetime.fromisoformat(bounds.get("from", "0001-01-01T00:00:00Z"))
    end = datetime.fromisoformat(bounds.get("to", "9999-12-31T00:00:00Z"))
    listed = sum(walk(api, limit=2, **bounds), [])
    every = page(api, limit=100)["items"]
    expected = [i["id"] for i in every if start <= datetime.fromisoformat(i["capturedAt"]) < end]
    assert listed == expected and listed


def test_content_type_with_range_and_paging(api) -> None:
    ready(api)
    videos = stored(api, *(clip(n, f"2026-10-{n:02d}T12:00:00Z") for n in range(1, 6)))
    stored(api, web("https://example.com/a", capturedAt="2026-10-03T13:00:00Z"))
    listed = walk(
        api,
        limit=2,
        contentType="VIDEO",
        **{"from": "2026-10-02T00:00:00Z", "to": "2026-10-05T00:00:00Z"},
    )
    assert listed == [[videos[3], videos[2]], [videos[1]]]
    assert len(sum(walk(api, contentType="ARTICLE"), [])) == 1


# --- Fields (R-7, R-9, R-12) ---


def test_list_fields_are_decrypted_without_description(api) -> None:
    ready(api)
    (item_id,) = stored(api, clip(1, ratio=0.1))
    (item,) = page(api)["items"]
    assert set(item) == {
        "id",
        "platform",
        "platformItemId",
        "sourceUrl",
        "title",
        "contentType",
        "engagementScore",
        "capturedAt",
        "lastCapturedAt",
        "topicIds",  # BAC-57 R-23
    }
    assert item["id"] == item_id
    assert item["title"] == f"{TITLE} 1"
    assert item["sourceUrl"] == "https://www.youtube.com/watch?v=vid00000001"
    assert item["engagementScore"] == 0.1
    assert item["capturedAt"] == "2026-10-30T14:05:00Z"


def test_get_item_adds_the_description(api) -> None:
    ready(api)
    video_id, page_id = stored(api, clip(1), web("https://example.com/no-description"))
    response = api.get(f"/v1/items/{video_id}", headers=auth())
    assert response.status_code == 200
    conforms("ContentItem", response.json())
    assert response.json()["description"] == DESCRIPTION
    assert response.json()["title"] == f"{TITLE} 1"
    other = api.get(f"/v1/items/{page_id}", headers=auth()).json()
    assert other["description"] is None
    assert other["platformItemId"] is None


# --- Isolation (R-10, R-15) ---


def test_unknown_and_other_users_items_look_the_same(api, cipher_opens) -> None:
    ready(api)
    ready(api, user="bob")
    (bobs,) = stored(api, clip(1), user="bob")
    page(api)  # create alice
    cipher_opens.clear()
    unknown = api.get(f"/v1/items/{uuid.uuid4()}", headers=auth())
    foreign = api.get(f"/v1/items/{bobs}", headers=auth())
    assert unknown.status_code == foreign.status_code == 404
    assert unknown.json() == foreign.json()
    assert unknown.json()["code"] == "NOT_FOUND"
    assert cipher_opens == []


def test_lists_and_cursors_stay_with_their_user(api) -> None:
    ready(api)
    ready(api, user="bob")
    mine = stored(api, *(clip(n, f"2026-10-{n:02d}T12:00:00Z") for n in range(1, 4)))
    bobs = stored(api, *(clip(n, f"2026-10-{n:02d}T12:30:00Z") for n in range(1, 4)), user="bob")
    assert set(sum(walk(api), [])) == set(mine)
    bob_cursor = page(api, user="bob", limit=1)["nextCursor"]
    after_bobs_cursor = ids(page(api, cursor=bob_cursor))
    assert after_bobs_cursor and set(after_bobs_cursor) <= set(mine)
    assert not set(after_bobs_cursor) & set(bobs)


# --- Errors and logs (R-14, R-16) ---


def test_row_that_fails_to_decrypt_is_500(api, caplog) -> None:
    ready(api)
    a, b = stored(api, clip(1), clip(2))
    with api.pg.connect() as conn:  # a title bound to another row: associated data mismatch
        conn.execute(
            "UPDATE content_items SET title = (SELECT title FROM content_items WHERE id = %s) "
            "WHERE id = %s",
            (b, a),
        )
    with caplog.at_level(logging.DEBUG):
        listed = api.get("/v1/items", headers=auth())
        one = api.get(f"/v1/items/{a}", headers=auth())
    for response in (listed, one):
        assert response.status_code == 500
        assert response.json()["code"] == "INTERNAL"
        assert TITLE not in response.text
    failures = [r.getMessage() for r in caplog.records if "decrypt_failed" in r.getMessage()]
    assert len(failures) == 2 and all(a in line for line in failures)


def test_no_captured_content_in_logs_or_errors(api, caplog) -> None:
    with caplog.at_level(logging.DEBUG):
        ready(api)
        (item_id,) = stored(api, clip(1))
        bodies = [
            api.get("/v1/items", headers=auth()).text,
            api.get(f"/v1/items/{item_id}", headers=auth()).text,
            api.get(f"/v1/items/{uuid.uuid4()}", headers=auth()).text,
            api.get("/v1/items?cursor=v1.garbage", headers=auth()).text,
            api.get("/v1/items?q=secretword", headers=auth()).text,
        ]
    # The test client (`httpx`, `httpx2`) logs its own request URL; that isn't the server.
    logged = "\n".join(r.getMessage() for r in caplog.records if not r.name.startswith("httpx"))
    for secret in (TITLE, DESCRIPTION, "vid00000001", "secretword"):
        assert secret not in logged
    for body in bodies[2:]:
        assert TITLE not in body and "secretword" not in body


# --- Index (R-17) ---


def test_list_query_uses_the_index(api) -> None:
    ready(api)
    stored(api, clip(1))
    with api.pg.connect() as conn:
        # A near-empty table makes any plan cheap; rule out the others to see that the index
        # returns rows in list order without a sort.
        for setting in ("enable_seqscan", "enable_bitmapscan", "enable_sort"):
            conn.execute(f"SET {setting} = off")
        plan = "\n".join(
            row[0]
            for row in conn.execute(
                "EXPLAIN SELECT id FROM content_items WHERE user_id = %s "
                "AND (captured_at, id) < (now(), %s) "
                "ORDER BY captured_at DESC, id DESC LIMIT 26",
                (uuid.uuid4(), uuid.uuid4()),
            )
        )
    assert "content_items_user_captured" in plan
    assert "Sort" not in plan


# --- Needs BAC-54 / BAC-47 code; skipped on a branch without it (R-13, R-16) ---


def test_both_endpoints_are_not_cached(api) -> None:
    pytest.importorskip("app.no_store", reason="BAC-54 no_store.py not on this branch")
    ready(api)
    (item_id,) = stored(api, clip(1))
    for path in ("/v1/items", f"/v1/items/{item_id}", f"/v1/items/{uuid.uuid4()}"):
        assert api.get(path, headers=auth()).headers["cache-control"] == "private, no-store"


def test_key_service_down_is_503(api, monkeypatch) -> None:
    from app import crypto

    unavailable = getattr(crypto, "KeyServiceUnavailableError", None)
    if unavailable is None:
        pytest.skip("BAC-47 KeyServiceUnavailableError not on this branch")
    ready(api)
    (item_id,) = stored(api, clip(1))

    def down(kek, user):
        raise unavailable("key service unavailable")

    monkeypatch.setattr(browse_routes, "open_cipher", down)
    for path in ("/v1/items", f"/v1/items/{item_id}"):
        response = api.get(path, headers=auth())
        assert response.status_code == 503
        assert response.json()["code"] == "UNAVAILABLE"


# --- BAC-88: the video ID is not stored ---


def test_video_id_is_not_stored_but_still_returned(api) -> None:
    """BAC-88 R-1, R-2, R-5: there is no column for it; the ID comes from the encrypted
    address."""
    ready(api)
    video_id, page_id = stored(
        api, clip(7), web("https://www.youtube.com/watch?v=pageLooksLikeVideo")
    )
    with api.pg.connect() as conn:
        assert conn.execute("SELECT count(*) FROM content_items").fetchone()[0] == 2
        columns = conn.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_name = 'content_items' AND table_schema = current_schema()"
        ).fetchall()
        assert ("platform_item_id",) not in columns
    by_id = {i["id"]: i for i in page(api)["items"]}
    assert by_id[video_id]["platformItemId"] == "vid00000007"
    assert by_id[page_id]["platformItemId"] is None  # a WEB item never has one
    one = api.get(f"/v1/items/{video_id}", headers=auth()).json()
    assert one["platformItemId"] == "vid00000007"


def test_a_video_id_that_differs_from_the_address_stores_nothing(api) -> None:
    """BAC-88 R-3: refused with 422 like the other upload checks, and nothing is stored."""
    ready(api)
    response = upload(api, clip(8, platformItemId="otherVideo1"))
    assert response.status_code == 422, response.text
    with api.pg.connect() as conn:
        assert conn.execute("SELECT count(*) FROM content_items").fetchone()[0] == 0
