"""BAC-33 against real PostgreSQL (synthetic data only). Skipped without
BAC28_TEST_DATABASE_URL; CI runs them in the `server` job."""

import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import psycopg
import pytest
import yaml
from conftest import ISSUER
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from app.crypto import DecryptionError, open_user
from app.repo import users as users_repo
from app.sync.defaults import DEFAULT_EXCLUDED_SITES

API = yaml.safe_load(
    (Path(__file__).resolve().parents[2] / "docs/design/api/openapi.yaml").read_text("utf-8")
)
VIDEO_URL = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"


def conforms(name: str, body) -> None:
    """The response body matches its schema in openapi.yaml (contract test)."""
    Draft202012Validator(
        {"$ref": f"#/components/schemas/{name}", "components": API["components"]}
    ).validate(body)


def auth(name: str = "alice") -> dict:
    return {"Authorization": f"Bearer {name}"}


def event(ratio: float = 0.25, **changes) -> dict:
    return {
        "occurredAt": "2026-10-30T14:05:00Z",
        "metric": "WATCH_RATIO",
        "observedValue": ratio,
        "thresholdValue": 0.1,
        "ruleVersion": "watch-ratio-v1",
        "watchedSeconds": ratio * 600,
        "videoDurationSeconds": 600,
        **changes,
    }


def video(**changes) -> dict:
    return {
        "clientItemId": str(uuid.uuid4()),
        "archiveGeneration": 0,
        "platform": "YOUTUBE",
        "platformItemId": "dQw4w9WgXcQ",
        "sourceUrl": VIDEO_URL,
        "title": "An introduction to vector search",
        "description": "Plain description",
        "contentType": "VIDEO",
        "capturedAt": "2026-10-30T14:05:00Z",
        "events": [event()],
        **changes,
    }


def web(url: str, content_type: str = "ARTICLE", **changes) -> dict:
    """A web page (no platformItemId) with one scroll-depth event."""
    return {
        "clientItemId": str(uuid.uuid4()),
        "archiveGeneration": 0,
        "platform": "WEB",
        "sourceUrl": url,
        "title": "A web page",
        "contentType": content_type,
        "capturedAt": "2026-10-30T14:05:00Z",
        "events": [
            {
                "occurredAt": "2026-10-30T14:05:00Z",
                "metric": "SCROLL_DEPTH",
                "observedValue": 0.7,
                "thresholdValue": 0.5,
                "ruleVersion": "scroll-v1",
                "scrollDepthRatio": 0.7,
            }
        ],
        **changes,
    }


def ready(api, user: str = "alice", types=("VIDEO", "ARTICLE")) -> dict:
    """Consent and turn tracking on, as the extension does."""
    assert (
        api.post(
            "/v1/consent",
            headers=auth(user),
            json={"consentVersion": "2026-10-30", "allowedTypes": list(types)},
        ).status_code
        == 201
    )
    response = api.patch("/v1/settings", headers=auth(user), json={"trackingPaused": False})
    assert response.status_code == 200, response.text
    return response.json()


def upload(api, *items, user: str = "alice"):
    return api.post("/v1/sync/items", headers=auth(user), json={"items": list(items)})


def count(api, table: str) -> int:
    with api.pg.connect() as conn:
        return conn.execute(f"SELECT count(*) FROM {table}").fetchone()[0]


def user_row(api, uid: str = "alice"):
    with api.pg.connect() as conn:
        return users_repo.find_by_identity(
            conn, "https://securetoken.google.com/topictrail-test", uid
        )


# --- Account provisioning (R-1 to R-3) ---


def test_first_request_creates_user_with_api_defaults(api) -> None:
    response = api.get("/v1/settings", headers=auth())
    assert response.status_code == 200
    body = response.json()
    conforms("UserSettings", body)
    assert body["engagementThreshold"] == 0.1
    assert body["continuationTimeSec"] == 5
    assert body["excludedSites"] == list(DEFAULT_EXCLUDED_SITES)
    assert body["trackingPaused"] is True
    assert body["archiveGeneration"] == 0
    assert api.get("/v1/consent", headers=auth()).json() == {"active": None}
    assert count(api, "users") == 1 and count(api, "user_settings") == 1

    api.get("/v1/settings", headers=auth())
    assert count(api, "users") == 1
    assert api.kek.destroyed == []


def test_same_email_other_identity_is_not_matched(api) -> None:
    api.get("/v1/settings", headers=auth("alice"))
    with api.pg.connect() as conn:
        conn.execute("UPDATE users SET email = 'bob@example.test'")
    response = api.get("/v1/settings", headers=auth("bob"))
    assert response.status_code == 401
    assert count(api, "users") == 1
    assert len(api.kek.destroyed) == 1  # bob's unused key


def test_token_without_verified_email_is_refused(api) -> None:
    response = api.get("/v1/settings", headers=auth("noemail-carol"))
    assert response.status_code == 401
    assert response.json()["code"] == "UNAUTHENTICATED"  # not a deleted account (BAC-42 R-17)
    assert count(api, "users") == 0
    assert api.kek.created == []


def test_email_of_another_account_is_unauthenticated_not_deleted(api, monkeypatch) -> None:
    """A second Firebase identity with an email already in use (BAC-42 R-17)."""
    from app import auth as auth_module

    assert api.get("/v1/settings", headers=auth("frank")).status_code == 200
    monkeypatch.setattr(
        auth_module,
        "verify_firebase_id_token",
        lambda token: {
            "uid": "frank-2",
            "iss": ISSUER,
            "email": "frank@example.test",
            "email_verified": True,
        },
    )
    response = api.get("/v1/settings", headers=auth("frank-2"))
    assert response.status_code == 401
    assert response.json()["code"] == "UNAUTHENTICATED"
    assert count(api, "users") == 1


def test_concurrent_first_requests_create_one_user(api) -> None:
    barrier = threading.Barrier(10)
    api.pg.before_lookup.append(lambda: barrier.wait(timeout=10))

    def first_request(_):
        return TestClient(api.app).get("/v1/settings", headers=auth("dave")).status_code

    with ThreadPoolExecutor(max_workers=10) as pool:
        statuses = list(pool.map(first_request, range(10)))
    assert statuses == [200] * 10
    assert count(api, "users") == 1
    kept = set(api.kek.created) - set(api.kek.destroyed)
    assert kept == {user_row(api, "dave").kms_key_name}


def test_race_lost_on_the_email_index_returns_the_winner(api, monkeypatch) -> None:
    """A concurrent first request can fail on `users.email` instead of the identity index
    (ON CONFLICT only covers the identity), seen in CI as a 401. Make that happen every
    time: a winner with the same identity and email commits, then our INSERT fails."""
    from app.crypto import provision_user

    real_insert = users_repo.insert_user

    def lose_on_email(conn, user_id, email, issuer, subject, wrapped, key_name):
        winner_id = uuid.uuid4()
        winner_key, winner_wrapped = provision_user(api.kek, winner_id)
        with api.pg.connect() as other, other.transaction():
            real_insert(other, winner_id, email, issuer, subject, winner_wrapped, winner_key)
            users_repo.insert_default_settings(other, winner_id)
        raise psycopg.errors.UniqueViolation('duplicate key value violates "users_email_key"')

    monkeypatch.setattr(users_repo, "insert_user", lose_on_email)
    response = api.get("/v1/settings", headers=auth("erin"))
    assert response.status_code == 200
    assert count(api, "users") == 1
    kept = set(api.kek.created) - set(api.kek.destroyed)
    assert kept == {user_row(api, "erin").kms_key_name}


# --- Settings (R-4 to R-7) ---


def test_patch_changes_only_the_fields_sent(api) -> None:
    before = api.get("/v1/settings", headers=auth()).json()
    after = api.patch("/v1/settings", headers=auth(), json={"engagementThreshold": 0.2}).json()
    conforms("UserSettings", after)
    assert after["engagementThreshold"] == 0.2
    assert {k: v for k, v in after.items() if k not in ("engagementThreshold", "updatedAt")} == {
        k: v for k, v in before.items() if k not in ("engagementThreshold", "updatedAt")
    }
    assert after["updatedAt"] >= before["updatedAt"]


def test_excluded_sites_replace_the_list_normalized(api) -> None:
    body = api.patch(
        "/v1/settings", headers=auth(), json={"excludedSites": [" A.com. ", "a.com", "b.org"]}
    ).json()
    assert body["excludedSites"] == ["a.com", "b.org"]


def test_unpausing_needs_consent(api) -> None:
    response = api.patch("/v1/settings", headers=auth(), json={"trackingPaused": False})
    assert response.status_code == 403 and response.json()["code"] == "CONSENT_REQUIRED"
    assert api.get("/v1/settings", headers=auth()).json()["trackingPaused"] is True
    assert ready(api)["trackingPaused"] is False


def test_users_cannot_change_each_others_settings(api) -> None:
    api.get("/v1/settings", headers=auth("bob"))
    api.patch("/v1/settings", headers=auth("alice"), json={"engagementThreshold": 0.9})
    assert api.get("/v1/settings", headers=auth("bob")).json()["engagementThreshold"] == 0.1


# --- Consent (R-8 to R-10) ---


def test_new_consent_replaces_the_active_one(api) -> None:
    first = api.post(
        "/v1/consent", headers=auth(), json={"consentVersion": "v1", "allowedTypes": ["VIDEO"]}
    )
    assert first.status_code == 201
    conforms("ConsentRecord", first.json())
    second = api.post(
        "/v1/consent",
        headers=auth(),
        json={"consentVersion": "v2", "allowedTypes": ["VIDEO", "ARTICLE"]},
    ).json()
    assert api.get("/v1/consent", headers=auth()).json() == {"active": second}
    with api.pg.connect() as conn:
        rows = conn.execute(
            "SELECT consent_version, revoked_at IS NULL FROM consent_records "
            "ORDER BY given_at, consent_version"
        ).fetchall()
    assert rows == [("v1", False), ("v2", True)]
    settings = api.get("/v1/settings", headers=auth()).json()
    assert settings["trackingPaused"] is True and settings["archiveGeneration"] == 0


def test_revoke_pauses_and_raises_generation(api) -> None:
    ready(api)
    body = api.delete("/v1/consent", headers=auth()).json()
    conforms("UserSettings", body)
    assert body["trackingPaused"] is True and body["archiveGeneration"] == 1
    assert api.get("/v1/consent", headers=auth()).json() == {"active": None}
    again = api.delete("/v1/consent", headers=auth())  # no active consent: not an error
    assert again.status_code == 200 and again.json()["archiveGeneration"] == 2


# --- Upload (R-11 to R-22) ---


def test_upload_needs_consent_then_unpaused_tracking(api) -> None:
    response = upload(api, video())
    assert response.status_code == 403 and response.json()["code"] == "CONSENT_REQUIRED"
    api.post(
        "/v1/consent", headers=auth(), json={"consentVersion": "v1", "allowedTypes": ["VIDEO"]}
    )
    response = upload(api, video())
    assert response.status_code == 409 and response.json()["code"] == "TRACKING_PAUSED"
    assert count(api, "content_items") == count(api, "engagement_events") == 0
    assert count(api, "upload_receipts") == 0


def test_upload_stores_once_and_retries_change_nothing(api) -> None:
    ready(api)
    item = video()
    first = upload(api, item)
    assert first.status_code == 200
    conforms("UploadResponse", first.json())
    assert first.json() == {
        "acceptedIds": [item["clientItemId"]],
        "rejected": [],
        "archiveGeneration": 0,
    }
    with api.pg.connect() as conn:
        stored = conn.execute("SELECT title, last_captured_at FROM content_items").fetchone()

    retry = upload(api, {**item, "title": "Changed", "capturedAt": "2026-11-01T00:00:00Z"})
    assert retry.json() == first.json()
    assert (
        count(api, "content_items"),
        count(api, "engagement_events"),
        count(api, "upload_receipts"),
    ) == (1, 1, 1)
    with api.pg.connect() as conn:
        assert (
            conn.execute("SELECT title, last_captured_at FROM content_items").fetchone() == stored
        )


def test_same_url_new_capture_merges(api) -> None:
    ready(api)
    upload(api, video())
    later = video(
        sourceUrl=VIDEO_URL + "&t=30", capturedAt="2026-11-02T10:00:00Z", events=[event(0.6)]
    )
    assert upload(api, later).json()["acceptedIds"] == [later["clientItemId"]]
    lower = video(capturedAt="2026-11-03T10:00:00Z", events=[event(0.3)])
    upload(api, lower)
    assert (
        count(api, "content_items"),
        count(api, "engagement_events"),
        count(api, "upload_receipts"),
    ) == (1, 3, 3)
    with api.pg.connect() as conn:
        score, last = conn.execute(
            "SELECT engagement_score, last_captured_at FROM content_items"
        ).fetchone()
    assert round(score, 6) == 0.6
    assert last.isoformat().startswith("2026-11-03T10:00:00")


def test_two_captures_of_one_url_in_one_request(api) -> None:
    ready(api)
    a, b = video(), video(events=[event(0.5)])
    assert sorted(upload(api, a, b).json()["acceptedIds"]) == sorted(
        [a["clientItemId"], b["clientItemId"]]
    )
    assert (count(api, "content_items"), count(api, "engagement_events")) == (1, 2)


def test_mixed_request_reports_every_item_once(api) -> None:
    ready(api, types=("VIDEO",))
    api.delete("/v1/consent", headers=auth())  # generation 0 → 1
    ready(api, types=("VIDEO",))
    stale = video(archiveGeneration=0)
    wrong_type = web("https://example.com/post", archiveGeneration=1)
    excluded = web("https://mail.google.com/mail/u/0", "VIDEO", archiveGeneration=1)
    login_page = web("https://example.com/login", "VIDEO", archiveGeneration=1)
    good = video(archiveGeneration=1)
    body = upload(api, stale, wrong_type, excluded, login_page, good, good).json()
    conforms("UploadResponse", body)
    assert body["acceptedIds"] == [good["clientItemId"]]
    assert body["rejected"] == [
        {"clientItemId": stale["clientItemId"], "reason": "STALE_GENERATION"},
        {"clientItemId": wrong_type["clientItemId"], "reason": "CONTENT_TYPE_NOT_ALLOWED"},
        {"clientItemId": excluded["clientItemId"], "reason": "SITE_EXCLUDED"},
        {"clientItemId": login_page["clientItemId"], "reason": "SITE_EXCLUDED"},
    ]
    assert body["archiveGeneration"] == 1
    assert count(api, "content_items") == 1


def test_future_generation_is_422_and_stores_nothing(api) -> None:
    ready(api)
    response = upload(api, video(), video(archiveGeneration=5))
    assert response.status_code == 422
    assert response.json()["errors"][0]["location"] == "body.items[1].archiveGeneration"
    assert count(api, "content_items") == 0


def test_article_score_is_best_scroll_depth(api) -> None:
    ready(api)
    upload(api, web("https://example.com/post", description="Meta description"))
    with api.pg.connect() as conn:
        score, description = conn.execute(
            "SELECT engagement_score, description FROM content_items"
        ).fetchone()
    assert round(score, 6) == 0.7
    assert description is not None  # migration 002 renamed text → description


def test_fields_are_encrypted_and_bound_to_their_row(api) -> None:
    ready(api)
    upload(api, video(title="Secret title", description="Secret description"))
    user = user_row(api)
    with api.pg.connect() as conn:
        item_id, url, title, desc, url_hash = conn.execute(
            "SELECT id, source_url, title, description, url_hash FROM content_items"
        ).fetchone()
    for cipher_text, plain in (
        (url, VIDEO_URL),
        (title, "Secret title"),
        (desc, "Secret description"),
    ):
        assert plain.encode() not in bytes(cipher_text)
    cipher = open_user(api.kek, user.id, user.kms_key_name, user.wrapped_data_key)
    assert (
        cipher.decrypt_str(bytes(title), table="content_items", row_id=item_id, field="title")
        == "Secret title"
    )
    assert (
        cipher.decrypt_str(bytes(url), table="content_items", row_id=item_id, field="source_url")
        == VIDEO_URL
    )
    with pytest.raises(DecryptionError):
        cipher.decrypt_str(bytes(title), table="content_items", row_id=uuid.uuid4(), field="title")
    assert bytes(url_hash) == cipher.url_hash(VIDEO_URL)


def test_users_are_isolated(api) -> None:
    ready(api, "alice")
    ready(api, "bob")
    item = video()
    upload(api, item, user="alice")
    assert upload(api, item, user="bob").json()["acceptedIds"] == [item["clientItemId"]]
    with api.pg.connect() as conn:
        rows = conn.execute("SELECT user_id, url_hash FROM content_items").fetchall()
    assert len(rows) == 2 and rows[0][0] != rows[1][0] and rows[0][1] != rows[1][1]


def test_revoked_consent_makes_old_captures_stale(api) -> None:
    ready(api)
    queued = video(archiveGeneration=0)
    api.delete("/v1/consent", headers=auth())
    ready(api)
    assert upload(api, queued).json()["rejected"] == [
        {"clientItemId": queued["clientItemId"], "reason": "STALE_GENERATION"}
    ]


def test_upload_and_revocation_do_not_interleave(api) -> None:
    ready(api)
    user = user_row(api)
    done = threading.Event()
    with api.pg.connect() as conn, conn.transaction():
        users_repo.lock_settings(conn, user.id)  # an upload in progress

        def revoke():
            TestClient(api.app).delete("/v1/consent", headers=auth())
            done.set()

        thread = threading.Thread(target=revoke)
        thread.start()
        time.sleep(0.5)
        assert not done.is_set()  # blocked behind the upload's lock
    thread.join(timeout=10)
    assert done.is_set()


def test_failed_commit_stores_nothing_and_accepts_nothing(api) -> None:
    ready(api)
    with api.pg.connect() as conn:
        conn.execute(
            "CREATE FUNCTION fail_commit() RETURNS trigger LANGUAGE plpgsql AS "
            "$$ BEGIN RAISE EXCEPTION 'forced commit failure'; END $$"
        )
        conn.execute(
            "CREATE CONSTRAINT TRIGGER fail_at_commit AFTER INSERT ON upload_receipts "
            "DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_commit()"
        )
    response = upload(api, video())
    assert response.status_code == 500 and response.json()["code"] == "INTERNAL"
    assert "acceptedIds" not in response.text
    assert count(api, "content_items") == count(api, "upload_receipts") == 0
