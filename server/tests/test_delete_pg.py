"""BAC-43 against real PostgreSQL (synthetic data only). Skipped without
BAC28_TEST_DATABASE_URL; CI runs them in the `server` job.

Items are created through `POST /v1/sync/items`, so the tests use the real upload path.
"""

import logging
import threading
import time
import uuid
from datetime import datetime

from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator
from test_sync_pg import API, auth, conforms, count, ready, upload, user_row

from app.repo import users as users_repo
from app.services import derived

DELETE_200 = API["paths"]["/v1/items/delete"]["post"]["responses"]["200"]["content"][
    "application/json"
]["schema"]
TITLE = "A synthetic title about vector search"
DESCRIPTION = "A synthetic description that must never be logged"


def clip(n: int, at: str = "2026-10-30T14:05:00Z", **changes) -> dict:
    """Video `n` (its own URL) captured at `at`, with one event at the same time."""
    video_id = f"vid{n:08d}"
    return {
        "clientItemId": str(uuid.uuid4()),
        "archiveGeneration": 0,
        "platform": "YOUTUBE",
        "platformItemId": video_id,
        "sourceUrl": f"https://www.youtube.com/watch?v={video_id}",
        "title": TITLE,
        "description": DESCRIPTION,
        "contentType": "VIDEO",
        "capturedAt": at,
        "events": [
            {
                "occurredAt": at,
                "metric": "WATCH_RATIO",
                "observedValue": 0.5,
                "thresholdValue": 0.1,
                "ruleVersion": "watch-ratio-v1",
                "watchedSeconds": 300,
                "videoDurationSeconds": 600,
            }
        ],
        **changes,
    }


def stored(api, *items, user: str = "alice") -> list[str]:
    """Upload, check every item was accepted, return their server IDs (not clientItemIds)."""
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


def remaining(api) -> set[str]:
    with api.pg.connect() as conn:
        return {str(row[0]) for row in conn.execute("SELECT id FROM content_items")}


def delete(api, body: dict, user: str = "alice"):
    return api.post("/v1/items/delete", headers=auth(user), json=body)


def generation(api, user: str = "alice") -> int:
    return api.get("/v1/settings", headers=auth(user)).json()["archiveGeneration"]


# --- What gets deleted (R-3 to R-7) ---


def test_delete_by_ids_takes_events_and_receipts(api) -> None:
    ready(api)
    a, b, c = stored(api, clip(1), clip(2), clip(3))
    before = generation(api)
    response = delete(api, {"ids": [a, b]})
    assert response.status_code == 200
    assert response.json() == {"deletedCount": 2, "archiveGeneration": before + 1}
    Draft202012Validator(DELETE_200).validate(response.json())
    assert remaining(api) == {c}
    assert count(api, "engagement_events") == 1
    assert count(api, "upload_receipts") == 1


def test_unknown_and_other_users_ids_are_skipped(api) -> None:
    ready(api)
    ready(api, user="bob")
    (bobs,) = stored(api, clip(1), user="bob")
    before = generation(api)
    response = delete(api, {"ids": [str(uuid.uuid4()), bobs]})
    assert response.json() == {"deletedCount": 0, "archiveGeneration": before + 1}
    assert remaining(api) == {bobs}
    assert generation(api, "bob") == 0  # only the caller's generation moves


def test_range_edges_from_inclusive_to_exclusive(api) -> None:
    ready(api)
    _, at_from, before_to, _ = stored(
        api,
        clip(1, "2026-10-13T23:59:59.999999Z"),
        clip(2, "2026-10-14T00:00:00Z"),
        clip(3, "2026-10-15T23:59:59.999999Z"),
        clip(4, "2026-10-16T00:00:00Z"),
    )
    response = delete(api, {"from": "2026-10-14T00:00:00Z", "to": "2026-10-16T00:00:00Z"})
    assert response.json()["deletedCount"] == 2
    assert not remaining(api) & {at_from, before_to}
    assert len(remaining(api)) == 2


def test_range_matches_the_first_capture_only(api) -> None:
    """Decision 1 (changed 2026-11-17): first watched 1 October, watched again 15 October.

    The dashboard shows 1 October, so "14 to 16 October" keeps it; "1 October" deletes it
    whole, with the 15 October event too.
    """
    ready(api)
    (first,) = stored(api, clip(1, "2026-10-01T10:00:00Z"))
    stored(api, clip(1, "2026-10-15T10:00:00Z"))  # merged into the same row
    assert remaining(api) == {first}
    response = delete(api, {"from": "2026-10-14T00:00:00Z", "to": "2026-10-16T00:00:00Z"})
    assert response.json()["deletedCount"] == 0
    assert remaining(api) == {first}
    assert count(api, "engagement_events") == 2
    response = delete(api, {"from": "2026-10-01T00:00:00Z", "to": "2026-10-02T00:00:00Z"})
    assert response.json()["deletedCount"] == 1
    assert remaining(api) == set()
    assert count(api, "engagement_events") == 0


def test_range_ignores_an_event_between_first_and_last_capture(api) -> None:
    ready(api)
    (item,) = stored(api, clip(1, "2026-10-01T10:00:00Z"))
    stored(api, clip(1, "2026-10-20T10:00:00Z"))
    middle = clip(1, "2026-10-20T10:00:00Z")
    middle["events"][0]["occurredAt"] = "2026-10-15T10:00:00Z"
    stored(api, middle)
    response = delete(api, {"from": "2026-10-14T00:00:00Z", "to": "2026-10-16T00:00:00Z"})
    assert response.json()["deletedCount"] == 0
    assert remaining(api) == {item}


def test_range_outside_all_captures_deletes_nothing_but_raises_generation(api) -> None:
    ready(api)
    stored(api, clip(1, "2026-10-15T10:00:00Z"))
    before = generation(api)
    for start, end in (("2026-09-01", "2026-10-01"), ("2026-11-01", "2026-12-01")):
        body = {"from": f"{start}T00:00:00Z", "to": f"{end}T00:00:00Z"}
        assert delete(api, body).json()["deletedCount"] == 0
    assert len(remaining(api)) == 1
    assert generation(api) == before + 2


def test_clear_all_keeps_account_settings_and_consent(api) -> None:
    ready(api)
    ready(api, user="bob")
    stored(api, clip(1), clip(2))
    (bobs,) = stored(api, clip(3), user="bob")
    consents = count(api, "consent_records")
    response = delete(api, {"all": True})
    assert response.json()["deletedCount"] == 2
    assert remaining(api) == {bobs}
    assert count(api, "users") == 2 and count(api, "user_settings") == 2
    assert count(api, "consent_records") == consents
    assert api.get("/v1/consent", headers=auth()).json()["active"] is not None


def test_delete_one_item(api) -> None:
    ready(api)
    item, other = stored(api, clip(1), clip(2))
    before = generation(api)
    response = api.delete(f"/v1/items/{item}", headers=auth())
    assert response.status_code == 204 and response.content == b""
    assert remaining(api) == {other}
    assert generation(api) == before + 1


def test_delete_one_unknown_or_foreign_item_is_404_and_keeps_generation(api) -> None:
    ready(api)
    ready(api, user="bob")
    (bobs,) = stored(api, clip(1), user="bob")
    before = generation(api)
    unknown = api.delete(f"/v1/items/{uuid.uuid4()}", headers=auth())
    foreign = api.delete(f"/v1/items/{bobs}", headers=auth())
    for response in (unknown, foreign):
        assert response.status_code == 404
        assert response.headers["content-type"].startswith("application/problem+json")
        conforms("Problem", response.json())
        assert response.json()["code"] == "NOT_FOUND"
    assert unknown.json() == foreign.json()  # can't tell "not yours" from "doesn't exist"
    assert remaining(api) == {bobs}
    assert generation(api) == before  # Decision 2


def test_delete_one_with_a_bad_id_is_422(api) -> None:
    response = api.delete("/v1/items/not-a-uuid", headers=auth())
    assert response.status_code == 422
    conforms("Problem", response.json())
    assert response.json()["errors"][0]["location"] == "path.itemId"


def test_bad_bodies_are_422_without_the_values(api) -> None:
    for body in (
        {"from": "2026-11-01T00:00:00Z", "to": "2026-10-01T00:00:00Z"},
        {"ids": ["7b0e5a8c-3f0d-4c2a-9f61-0f4b8f3e2c10"] * 2},
        {"all": True, "ids": ["7b0e5a8c-3f0d-4c2a-9f61-0f4b8f3e2c10"]},
    ):
        response = delete(api, body)
        assert response.status_code == 422
        conforms("Problem", response.json())
        assert "2026" not in response.text and "7b0e5a8c" not in response.text


def test_no_token_is_401(api) -> None:
    assert api.post("/v1/items/delete", json={"all": True}).status_code == 401
    assert api.delete(f"/v1/items/{uuid.uuid4()}").status_code == 401


# --- Generation and consistency (R-9 to R-13) ---


def test_every_bulk_call_raises_the_generation_by_one(api) -> None:
    start = generation(api)
    for expected in (start + 1, start + 2):
        assert delete(api, {"all": True}).json()["archiveGeneration"] == expected
    assert generation(api) == start + 2


def test_old_generation_uploads_are_refused_after_a_delete(api) -> None:
    ready(api)
    old = generation(api)
    queued = clip(1, archiveGeneration=old)
    delete(api, {"all": True})
    response = upload(api, queued)
    assert response.json()["rejected"] == [
        {"clientItemId": queued["clientItemId"], "reason": "STALE_GENERATION"}
    ]
    assert remaining(api) == set()


def test_a_retried_upload_does_not_bring_a_deleted_item_back(api) -> None:
    """Decision 3: the receipt goes with the item; the generation check stops the retry."""
    ready(api)
    sent = clip(1, archiveGeneration=generation(api))
    (item,) = stored(api, sent)
    delete(api, {"ids": [item]})
    response = upload(api, sent)
    assert response.json()["acceptedIds"] == []
    assert response.json()["rejected"][0]["reason"] == "STALE_GENERATION"
    assert remaining(api) == set() and count(api, "upload_receipts") == 0


def test_pause_and_consent_are_unchanged(api) -> None:
    ready(api)
    before = api.get("/v1/settings", headers=auth()).json()
    consent_before = api.get("/v1/consent", headers=auth()).json()
    delete(api, {"all": True})
    after = api.get("/v1/settings", headers=auth()).json()
    assert after["trackingPaused"] is False
    assert datetime.fromisoformat(after["updatedAt"]) > datetime.fromisoformat(before["updatedAt"])
    assert api.get("/v1/consent", headers=auth()).json() == consent_before


def test_stale_hook_gets_the_deleted_ids_or_all(api, monkeypatch) -> None:
    ready(api)
    a, b = stored(api, clip(1), clip(2))
    calls = []
    monkeypatch.setattr(
        derived, "mark_stale", lambda conn, user_id, ids, *_: calls.append((user_id, ids))
    )
    delete(api, {"ids": [a, str(uuid.uuid4())]})
    api.delete(f"/v1/items/{b}", headers=auth())
    delete(api, {"all": True})
    user_id = user_row(api).id
    assert [(u, i if i == derived.ALL else [str(x) for x in i]) for u, i in calls] == [
        (user_id, [a]),
        (user_id, [b]),
        (user_id, derived.ALL),
    ]


def test_a_failing_stale_hook_rolls_back_the_delete(api, monkeypatch) -> None:
    ready(api)
    stored(api, clip(1))
    before = generation(api)

    def fail(*_):
        raise RuntimeError("synthetic failure")

    monkeypatch.setattr(derived, "mark_stale", fail)
    assert delete(api, {"all": True}).status_code == 500
    assert len(remaining(api)) == 1
    assert generation(api) == before


def test_upload_waits_for_a_delete_and_is_then_stale(api) -> None:
    ready(api)
    user = user_row(api)
    queued = clip(1, archiveGeneration=generation(api))
    result = {}
    with api.pg.connect() as conn, conn.transaction():
        users_repo.lock_settings(conn, user.id)  # a delete in progress
        users_repo.raise_generation(conn, user.id)

        def send():
            result["response"] = TestClient(api.app).post(
                "/v1/sync/items", headers=auth(), json={"items": [queued]}
            )

        thread = threading.Thread(target=send)
        thread.start()
        time.sleep(0.5)
        assert "response" not in result  # blocked behind the delete's lock
    thread.join(timeout=10)
    assert result["response"].json()["rejected"][0]["reason"] == "STALE_GENERATION"
    assert remaining(api) == set()


def test_delete_waits_for_an_upload_in_progress(api) -> None:
    ready(api)
    user = user_row(api)
    done = threading.Event()
    with api.pg.connect() as conn, conn.transaction():
        users_repo.lock_settings(conn, user.id)  # an upload in progress

        def clear():
            TestClient(api.app).post("/v1/items/delete", headers=auth(), json={"all": True})
            done.set()

        thread = threading.Thread(target=clear)
        thread.start()
        time.sleep(0.5)
        assert not done.is_set()
    thread.join(timeout=10)
    assert done.is_set()


def test_deleting_never_opens_the_users_key(api, monkeypatch) -> None:
    ready(api)
    (item,) = stored(api, clip(1))
    from app import accounts

    def refuse(*_):
        raise AssertionError("the user's key was opened")

    monkeypatch.setattr(accounts, "open_user", refuse)
    assert delete(api, {"ids": [item]}).status_code == 200
    assert api.delete(f"/v1/items/{uuid.uuid4()}", headers=auth()).status_code == 404
    assert delete(api, {"all": True}).status_code == 200


def test_logs_contain_no_captured_content(api, caplog) -> None:
    caplog.set_level(logging.DEBUG)
    ready(api)
    a, b = stored(api, clip(1, "2026-10-15T10:00:00Z"), clip(2))
    delete(api, {"ids": [a]})
    delete(api, {"from": "2026-10-01T00:00:00Z", "to": "2026-11-01T00:00:00Z"})
    api.delete(f"/v1/items/{b}", headers=auth())
    delete(api, {"from": "2026-11-01T00:00:00Z", "to": "2026-10-01T00:00:00Z"})  # 422
    delete(api, {"all": True})
    text = "\n".join(r.getMessage() for r in caplog.records)
    assert TITLE not in text and DESCRIPTION not in text and "youtube.com" not in text


def test_large_archive_delete_time(api, capsys) -> None:
    """Plan risk: 5 000 items with 2 events each. Times are printed for the changelog."""
    ready(api)
    user = user_row(api)
    with api.pg.connect() as conn:
        conn.execute(
            "INSERT INTO content_items (id, user_id, client_item_id, platform, url_hash, "
            "source_url, title, content_type, engagement_score, captured_at, last_captured_at) "
            "SELECT gen_random_uuid(), %(u)s, gen_random_uuid(), 'WEB', "
            "decode(md5(n::text), 'hex'), '\\x00', '\\x00', 'ARTICLE', 0.5, "
            "timestamptz '2026-10-01' + n * interval '10 minutes', "
            "timestamptz '2026-10-01' + n * interval '10 minutes' "
            "FROM generate_series(1, 5000) AS n",
            {"u": user.id},
        )
        conn.execute(
            "INSERT INTO engagement_events (id, user_id, content_item_id, occurred_at, metric, "
            "observed_value, threshold_value, rule_version) "
            "SELECT gen_random_uuid(), user_id, id, captured_at + k * interval '1 minute', "
            "'SCROLL_DEPTH', 0.7, 0.5, 'scroll-v1' "
            "FROM content_items, generate_series(1, 2) AS k",
        )
    started = time.perf_counter()
    half = delete(api, {"from": "2026-10-01T00:00:00Z", "to": "2026-10-18T08:00:00Z"})
    range_seconds = time.perf_counter() - started
    started = time.perf_counter()
    rest = delete(api, {"all": True})
    all_seconds = time.perf_counter() - started
    assert half.json()["deletedCount"] + rest.json()["deletedCount"] == 5000
    assert count(api, "engagement_events") == 0
    with capsys.disabled():
        print(
            f"\nBAC-43 timing: range deleted {half.json()['deletedCount']} in "
            f"{range_seconds:.2f} s; all deleted {rest.json()['deletedCount']} in "
            f"{all_seconds:.2f} s"
        )
