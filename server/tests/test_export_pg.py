"""BAC-44 against real PostgreSQL (synthetic data only). Skipped without
BAC28_TEST_DATABASE_URL; CI runs them in the `server` job.

Items are created through `POST /v1/sync/items`, so the export reads what the real upload
path stored, merged captures included.
"""

import base64
import json
import logging
import re
import threading
import time
import uuid
from datetime import UTC, datetime

from fastapi.testclient import TestClient
from test_sync_pg import auth, conforms, count, ready, upload, user_row

from app import accounts, db
from app.api import privacy_routes
from app.api.json_shapes import real
from app.crypto import KeyServiceUnavailableError, open_user
from app.repo import items as items_repo

VIDEO_TITLE = "A synthetic video about vector search"
VIDEO_DESCRIPTION = "A synthetic description that must never be logged"
ARTICLE_TITLE = "A synthetic article on ranking"
NOTE_TITLE = "Københavns æbler – 東京"
NOTE_DESCRIPTION = "A synthetic page description"
TABLES = (
    "users",
    "user_settings",
    "consent_records",
    "content_items",
    "engagement_events",
    "upload_receipts",
)
FORBIDDEN_KEYS = (
    "urlHash",
    "url_hash",
    "clientItemId",
    "client_item_id",
    "wrappedDataKey",
    "wrapped_data_key",
    "kmsKeyName",
    "kms_key_name",
    "embedding",
    "oauthSubject",
    "oauth_subject",
)


def video(n: int = 1, at: str = "2026-10-30T14:05:00Z", ratio: float = 0.5, **changes) -> dict:
    video_id = f"vid{n:08d}"
    return {
        "clientItemId": str(uuid.uuid4()),
        "archiveGeneration": 0,
        "platform": "YOUTUBE",
        "platformItemId": video_id,
        "sourceUrl": f"https://www.youtube.com/watch?v={video_id}",
        "title": VIDEO_TITLE,
        "description": VIDEO_DESCRIPTION,
        "contentType": "VIDEO",
        "capturedAt": at,
        "events": [
            {
                "occurredAt": at,
                "metric": "WATCH_RATIO",
                "observedValue": ratio,
                "thresholdValue": 0.1,
                "ruleVersion": "watch-ratio-v1",
                "watchedSeconds": ratio * 600,
                "videoDurationSeconds": 600,
            }
        ],
        **changes,
    }


def article(at: str = "2026-10-31T09:00:00Z", **changes) -> dict:
    """A web article with a dwell and a scroll-depth event, the scroll one first in time."""
    return {
        "clientItemId": str(uuid.uuid4()),
        "archiveGeneration": 0,
        "platform": "WEB",
        "sourceUrl": "https://example.org/ranking",
        "title": ARTICLE_TITLE,
        "contentType": "ARTICLE",
        "capturedAt": at,
        "events": [
            {
                "occurredAt": "2026-10-31T09:02:00Z",
                "metric": "DWELL",
                "observedValue": 45,
                "thresholdValue": 30,
                "ruleVersion": "dwell-v1",
                "activeDwellSeconds": 45,
            },
            {
                "occurredAt": "2026-10-31T09:01:00Z",
                "metric": "SCROLL_DEPTH",
                "observedValue": 0.7,
                "thresholdValue": 0.5,
                "ruleVersion": "scroll-v1",
                "scrollDepthRatio": 0.7,
            },
        ],
        **changes,
    }


def note(at: str = "2026-10-29T08:00:00Z", **changes) -> dict:
    """A web page with a description and non-ASCII title, captured before the others."""
    return article(
        at=at,
        sourceUrl="https://example.org/notes",
        title=NOTE_TITLE,
        description=NOTE_DESCRIPTION,
        events=[
            {
                "occurredAt": at,
                "metric": "DWELL",
                "observedValue": 40,
                "thresholdValue": 30,
                "ruleVersion": "dwell-v1",
                "activeDwellSeconds": 40,
            }
        ],
        **changes,
    )


def stored(api, *items, user: str = "alice") -> None:
    response = upload(api, *items, user=user)
    assert response.status_code == 200, response.text
    assert response.json()["rejected"] == []


def export(api, user: str = "alice", **kwargs):
    return api.get("/v1/export", headers=auth(user), **kwargs)


def exported(api, user: str = "alice") -> dict:
    response = export(api, user)
    assert response.status_code == 200, response.text
    return response.json()


def three_items(api, user: str = "alice") -> None:
    ready(api, user=user)
    stored(api, video(), article(), note(), user=user)


def counts(api) -> dict[str, int]:
    return {table: count(api, table) for table in TABLES}


# --- Content (R-1 to R-5) ---


def test_export_is_the_contract_document(api) -> None:
    three_items(api)
    response = export(api)
    assert response.status_code == 200
    body = response.json()
    conforms("Export", body)
    assert body["formatVersion"] == 1
    assert body["topics"] == [] and body["summaries"] == []
    assert len(body["items"]) == 3
    assert sum(len(i["events"]) for i in body["items"]) == 4


def test_items_are_decrypted_and_equal_the_stored_rows(api) -> None:
    three_items(api)
    body = exported(api)
    by_title = {i["title"]: i for i in body["items"]}
    assert set(by_title) == {VIDEO_TITLE, ARTICLE_TITLE, NOTE_TITLE}
    clip = by_title[VIDEO_TITLE]
    assert clip["sourceUrl"] == "https://www.youtube.com/watch?v=vid00000001"
    assert clip["description"] == VIDEO_DESCRIPTION
    assert by_title[ARTICLE_TITLE]["description"] is None
    assert by_title[NOTE_TITLE]["description"] == NOTE_DESCRIPTION
    assert by_title[ARTICLE_TITLE]["sourceUrl"] == "https://example.org/ranking"
    with api.pg.connect() as conn:
        rows = conn.execute(
            "SELECT id, platform::text, platform_item_id, content_type::text, captured_at, "
            "last_captured_at, engagement_score FROM content_items"
        ).fetchall()
    for item_id, platform, platform_item_id, content_type, first, last, score in rows:
        (item,) = [i for i in body["items"] if i["id"] == str(item_id)]
        assert item["platform"] == platform
        # Not stored; taken from the address (BAC-88 R-1, R-2).
        assert platform_item_id is None
        expected = item["sourceUrl"].split("v=")[1] if platform == "YOUTUBE" else None
        assert item["platformItemId"] == expected
        assert item["contentType"] == content_type
        assert datetime.fromisoformat(item["capturedAt"]) == first
        assert datetime.fromisoformat(item["lastCapturedAt"]) == last
        assert item["engagementScore"] == real(score)
    assert clip["engagementScore"] == 0.5
    assert by_title[ARTICLE_TITLE]["engagementScore"] == 0.7


def test_a_large_real_score_is_its_shortest_decimal(api) -> None:
    """R-7 on the real database: the stored float4 is 1234.56005859375, and the file and
    browse both say 1234.56. psycopg's text protocol already sends the shortest decimal;
    `json_shapes.real` keeps it so for a binary read or a float8 cast too."""
    three_items(api)
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE content_items SET engagement_score = 1234.56 WHERE platform = 'YOUTUBE'"
        )
        (exact,) = conn.execute(
            "SELECT engagement_score::float8 FROM content_items WHERE platform = 'YOUTUBE'"
        ).fetchone()
    assert exact != 1234.56 and real(exact) == 1234.56
    (clip,) = [i for i in exported(api)["items"] if i["title"] == VIDEO_TITLE]
    assert clip["engagementScore"] == 1234.56
    browsed = api.get(f"/v1/items/{clip['id']}", headers=auth("alice"))
    assert browsed.status_code == 200, browsed.text
    assert browsed.json()["engagementScore"] == 1234.56


def test_a_merged_url_appears_once_with_both_captures(api) -> None:
    ready(api)
    stored(api, video(at="2026-10-30T14:05:00Z", ratio=0.3))
    stored(api, video(at="2026-10-20T10:00:00Z", ratio=0.6))
    (item,) = exported(api)["items"]
    assert item["capturedAt"] == "2026-10-20T10:00:00Z"
    assert item["lastCapturedAt"] == "2026-10-30T14:05:00Z"
    assert [e["observedValue"] for e in item["events"]] == [0.6, 0.3]
    assert item["engagementScore"] == 0.6


def test_items_events_and_consent_are_oldest_first(api) -> None:
    three_items(api)
    api.post(
        "/v1/consent",
        headers=auth(),
        json={"consentVersion": "2026-11-01", "allowedTypes": ["VIDEO"]},
    )
    body = exported(api)
    assert [i["title"] for i in body["items"]] == [NOTE_TITLE, VIDEO_TITLE, ARTICLE_TITLE]
    events = body["items"][2]["events"]
    assert [e["metric"] for e in events] == ["SCROLL_DEPTH", "DWELL"]
    given = [c["givenAt"] for c in body["consentRecords"]]
    assert given == sorted(given) and len(given) == 2


def test_user_settings_and_consent_history(api) -> None:
    ready(api)
    api.delete("/v1/consent", headers=auth())
    api.post(
        "/v1/consent",
        headers=auth(),
        json={"consentVersion": "2026-11-01", "allowedTypes": ["VIDEO"]},
    )
    body = exported(api)
    user = user_row(api)
    with api.pg.connect() as conn:
        created = conn.execute("SELECT created_at FROM users WHERE id = %s", (user.id,)).fetchone()
    assert body["user"] == {
        "id": str(user.id),
        "email": "alice@example.test",
        "createdAt": created[0].astimezone(UTC).isoformat().replace("+00:00", "Z"),
    }
    assert body["settings"] == api.get("/v1/settings", headers=auth()).json()
    first, second = body["consentRecords"]
    assert first["revokedAt"] is not None and first["consentVersion"] == "2026-10-30"
    assert second["revokedAt"] is None and second["allowedTypes"] == ["VIDEO"]


def test_export_works_after_consent_is_revoked(api) -> None:
    three_items(api)
    assert api.delete("/v1/consent", headers=auth()).status_code == 200
    body = exported(api)
    assert len(body["items"]) == 3
    assert body["settings"]["trackingPaused"] is True
    assert body["consentRecords"][0]["revokedAt"] is not None


# --- Isolation and what is left out (R-6, R-12) ---


def test_users_only_see_their_own_data(api) -> None:
    three_items(api)
    ready(api, user="bob")
    bobs_title = "Bob's own synthetic title"
    stored(api, video(n=99, title=bobs_title), user="bob")
    alice, bob = exported(api), exported(api, "bob")
    alice_ids = {i["id"] for i in alice["items"]}
    bob_ids = {i["id"] for i in bob["items"]}
    assert len(alice_ids) == 3 and len(bob_ids) == 1 and not alice_ids & bob_ids
    alice_text, bob_text = json.dumps(alice), json.dumps(bob)
    assert bobs_title not in alice_text and "vid00000099" not in alice_text
    for title in (VIDEO_TITLE, ARTICLE_TITLE):
        assert title not in bob_text
    assert "example.org" not in bob_text
    assert alice["user"]["email"] == "alice@example.test"
    assert bob["user"]["email"] == "bob@example.test"


def test_a_user_id_parameter_is_ignored(api) -> None:
    three_items(api)
    ready(api, user="bob")
    bob = user_row(api, "bob")
    response = export(api, params={"userId": str(bob.id)})
    assert response.status_code == 200
    assert response.json()["user"]["id"] == str(user_row(api).id)
    assert len(response.json()["items"]) == 3


def test_no_keys_hashes_retry_ids_or_ciphertext_in_the_file(api) -> None:
    three_items(api)
    raw = export(api).content.decode("utf-8")
    for key in FORBIDDEN_KEYS:
        assert f'"{key}"' not in raw
    with api.pg.connect() as conn:
        secrets = [
            bytes(value)
            for row in conn.execute(
                "SELECT source_url, title, description, url_hash FROM content_items"
            )
            for value in row
            if value is not None
        ]
        user = conn.execute("SELECT wrapped_data_key, kms_key_name FROM users").fetchone()
        receipts = [str(r[0]) for r in conn.execute("SELECT client_item_id FROM upload_receipts")]
    secrets.append(bytes(user[0]))
    for value in secrets:
        assert base64.b64encode(value).decode() not in raw
        assert base64.urlsafe_b64encode(value).decode() not in raw
        assert value.hex() not in raw
    assert user[1] not in raw
    for client_item_id in receipts:
        assert client_item_id not in raw


# --- Key use and decryption failures (R-9, R-13, R-14) ---


def test_no_items_no_key_opened(api, monkeypatch) -> None:
    def refuse(*_):
        raise AssertionError("the user's key was opened")

    monkeypatch.setattr(accounts, "open_user", refuse)
    body = exported(api, "carol")
    assert body["items"] == []
    conforms("Export", body)


def test_the_key_is_opened_once_per_export(api, monkeypatch) -> None:
    three_items(api)
    calls = []

    def spy(*args):
        calls.append(args)
        return open_user(*args)

    monkeypatch.setattr(accounts, "open_user", spy)
    exported(api)
    assert len(calls) == 1
    exported(api)
    assert len(calls) == 2


def test_a_row_that_fails_to_decrypt_is_500_without_a_partial_file(api, caplog) -> None:
    three_items(api)
    with api.pg.connect() as conn:
        (broken, _), (donor, _) = conn.execute(
            "SELECT id, title FROM content_items ORDER BY captured_at LIMIT 2"
        ).fetchall()
        conn.execute(
            "UPDATE content_items SET title = (SELECT title FROM content_items WHERE id = %s) "
            "WHERE id = %s",
            (donor, broken),
        )
    caplog.set_level(logging.DEBUG)
    response = export(api)
    assert response.status_code == 500
    assert response.headers["content-type"].startswith("application/problem+json")
    conforms("Problem", response.json())
    assert response.json()["code"] == "INTERNAL"
    assert "items" not in response.json() and "content-disposition" not in response.headers
    failures = [r.getMessage() for r in caplog.records if "decrypt_failed" in r.getMessage()]
    assert failures == [f"outcome=decrypt_failed operation=exportData item={broken}"]
    text = "\n".join(r.getMessage() for r in caplog.records)
    for title in (VIDEO_TITLE, ARTICLE_TITLE, NOTE_TITLE):
        assert title not in text and title not in response.text


def _after_sign_in(api, monkeypatch, then) -> None:
    """Run `then(user)` once the request's user row is read, before the export snapshot:
    a `DELETE /v1/account` committing in that gap."""
    sign_in = accounts.get_or_create_user

    def hooked(*args, **kwargs):
        user = sign_in(*args, **kwargs)
        then(user)
        return user

    monkeypatch.setattr(accounts, "get_or_create_user", hooked)


def test_an_account_deleted_before_the_snapshot_is_401(api, monkeypatch) -> None:
    three_items(api)

    def delete_rows(user):
        with api.pg.connect() as other:
            other.execute("DELETE FROM users WHERE id = %s", (user.id,))

    _after_sign_in(api, monkeypatch, delete_rows)
    response = export(api)
    assert response.status_code == 401  # as every route answers a deleted account (BAC-42 R-10)
    assert response.json()["code"] == "ACCOUNT_DELETED"  # BAC-42 R-17
    assert "content-disposition" not in response.headers


def test_a_key_destroyed_before_it_is_opened_is_401(api, monkeypatch) -> None:
    three_items(api)
    _after_sign_in(api, monkeypatch, lambda user: api.kek.destroy(user.kms_key_name))
    response = export(api)
    assert response.status_code == 401
    # A destroyed key is account_gone() (BAC-42 R-17).
    assert response.json()["code"] == "ACCOUNT_DELETED"
    assert "items" not in response.json()


def test_a_key_service_outage_while_the_key_is_opened_is_503(api, monkeypatch, caplog) -> None:
    """The export's own KMS call: opening the user's key inside the snapshot (R-9). A Cloud
    KMS outage there is `503 UNAVAILABLE`, never `500`, and names no key."""
    three_items(api)
    key_name = user_row(api, "alice").kms_key_name

    def down(*_args):
        raise KeyServiceUnavailableError(f"cannot reach {key_name}")

    monkeypatch.setattr(accounts, "open_user", down)
    caplog.set_level(logging.DEBUG)
    response = export(api)
    assert response.status_code == 503
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "UNAVAILABLE"
    assert "content-disposition" not in response.headers
    assert key_name not in response.text
    assert key_name not in caplog.text


def test_the_connection_goes_back_before_the_file_is_sent(api, monkeypatch) -> None:
    three_items(api)
    steps: list[str] = []

    def connection():
        with api.pg.connect() as conn:
            yield conn
        steps.append("connection returned")

    chunks = privacy_routes._chunks

    def record(body):
        steps.append("first chunk")
        yield from chunks(body)

    app = api.app
    app.dependency_overrides[db.get_conn] = connection
    monkeypatch.setattr(privacy_routes, "_chunks", record)
    response = export(api)
    assert response.status_code == 200
    assert steps == ["connection returned", "first chunk"]  # one connection, released first


def test_logs_hold_counts_only(api, caplog) -> None:
    caplog.set_level(logging.DEBUG)
    three_items(api)
    exported(api)
    messages = [r.getMessage() for r in caplog.records]
    text = "\n".join(messages)
    for secret in (
        VIDEO_TITLE,
        VIDEO_DESCRIPTION,
        ARTICLE_TITLE,
        NOTE_TITLE,
        NOTE_DESCRIPTION,
        "youtube.com",
        "example.org",
    ):
        assert secret not in text
    (line,) = [m for m in messages if m.startswith("outcome=exported")]
    assert re.fullmatch(r"outcome=exported items=3 events=4 bytes=\d+ ms=\d+", line)


def test_no_token_is_401(api) -> None:
    response = api.get("/v1/export")
    assert response.status_code == 401
    assert response.headers["content-type"].startswith("application/problem+json")
    assert response.json()["code"] == "UNAUTHENTICATED"


# --- Snapshot and side effects (R-8) ---


def test_export_changes_nothing(api) -> None:
    three_items(api)
    settings = api.get("/v1/settings", headers=auth()).json()
    before = counts(api)
    exported(api)
    assert api.get("/v1/settings", headers=auth()).json() == settings
    assert counts(api) == before


def test_a_delete_during_the_export_is_not_half_seen(api, monkeypatch) -> None:
    three_items(api)
    read_events = items_repo.all_events
    deleted = []

    def delete_then_read(conn, user_id):
        with api.pg.connect() as other:  # a second connection, committed at once
            item_id = other.execute(
                "DELETE FROM content_items WHERE id = "
                "(SELECT id FROM content_items ORDER BY captured_at LIMIT 1) RETURNING id"
            ).fetchone()[0]
        deleted.append(str(item_id))
        return read_events(conn, user_id)

    monkeypatch.setattr(items_repo, "all_events", delete_then_read)
    body = exported(api)
    assert count(api, "content_items") == 2
    (item,) = [i for i in body["items"] if i["id"] == deleted[0]]
    assert len(item["events"]) == 1  # read after the delete committed, from the snapshot


def test_an_upload_during_the_export_does_not_wait(api, monkeypatch) -> None:
    three_items(api)
    read_events = items_repo.all_events
    late = article(at="2026-11-01T09:00:00Z", sourceUrl="https://example.org/late")
    result = {}

    def upload_then_read(conn, user_id):
        def send():
            result["response"] = TestClient(api.app).post(
                "/v1/sync/items", headers=auth(), json={"items": [late]}
            )

        thread = threading.Thread(target=send)
        thread.start()
        thread.join(timeout=10)
        assert "response" in result, "the upload waited for the export"
        return read_events(conn, user_id)

    monkeypatch.setattr(items_repo, "all_events", upload_then_read)
    body = exported(api)
    assert result["response"].json()["acceptedIds"] == [late["clientItemId"]]
    assert len(body["items"]) == 3  # committed after the snapshot
    assert count(api, "content_items") == 4
    assert len(exported(api)["items"]) == 4


# --- Download (R-10, R-11) ---


def test_download_headers(api) -> None:
    three_items(api)
    response = export(api)
    assert response.headers["content-type"].startswith("application/json")
    exported_at = datetime.fromisoformat(response.json()["exportedAt"])
    assert response.headers["content-disposition"] == (
        f'attachment; filename="topictrail-export-{exported_at:%Y-%m-%d}.json"'
    )
    assert response.headers["cache-control"] == "private, no-store"
    raw = response.content
    assert NOTE_TITLE.encode("utf-8") in raw and raw.startswith(b'{\n  "formatVersion": 1,')


def test_the_body_is_streamed_in_chunks(api, monkeypatch) -> None:
    three_items(api)
    sent: list[bytes] = []
    chunks = privacy_routes._chunks

    def record(body):
        for chunk in chunks(body):
            sent.append(chunk)
            yield chunk

    monkeypatch.setattr(privacy_routes, "EXPORT_CHUNK", 256)
    monkeypatch.setattr(privacy_routes, "_chunks", record)
    response = export(api)
    assert response.status_code == 200
    assert "content-length" not in response.headers
    assert len(sent) > 1 and all(len(c) <= 256 for c in sent)
    assert b"".join(sent) == response.content
    conforms("Export", json.loads(response.content))


def test_large_archive_export(api, capsys) -> None:
    """R-11: 5 000 items at the size limits (2 048-character URL, 1 000-character title,
    5 000-character description) with 2 events each. Time and size go to the changelog."""
    ready(api)
    user = user_row(api)
    cipher = open_user(api.kek, user.id, user.kms_key_name, user.wrapped_data_key)
    rows = []
    for n in range(5000):
        item_id = uuid.uuid4()
        url = f"https://example.org/{n:05d}?q=" + "u" * 2018
        values = {
            "source_url": url[:2048],
            "title": f"{n:05d} " + "t" * 994,
            "description": "d" * 5000,
        }
        sealed = {
            name: cipher.encrypt_str(value, table="content_items", row_id=item_id, field=name)
            for name, value in values.items()
        }
        rows.append((item_id, user.id, uuid.uuid4(), uuid.uuid4().bytes, n, *sealed.values()))
    with api.pg.connect() as conn, conn.cursor() as cur:
        cur.executemany(
            "INSERT INTO content_items (id, user_id, client_item_id, platform, url_hash, "
            "content_type, engagement_score, captured_at, last_captured_at, source_url, title, "
            "description) VALUES (%s, %s, %s, 'WEB', %s, 'ARTICLE', 0.5, "
            "timestamptz '2026-10-01' + %s * interval '10 minutes', "
            "timestamptz '2026-10-01' + %s * interval '10 minutes', %s, %s, %s)",
            [(r[0], r[1], r[2], r[3], r[4], r[4], r[5], r[6], r[7]) for r in rows],
        )
        cur.execute(
            "INSERT INTO engagement_events (id, user_id, content_item_id, occurred_at, metric, "
            "observed_value, threshold_value, rule_version, scroll_depth_ratio) "
            "SELECT gen_random_uuid(), user_id, id, captured_at + k * interval '1 minute', "
            "'SCROLL_DEPTH', 0.7, 0.5, 'scroll-v1', 0.7 "
            "FROM content_items, generate_series(1, 2) AS k"
        )
    started = time.perf_counter()
    response = export(api)
    seconds = time.perf_counter() - started
    assert response.status_code == 200
    body = response.json()
    assert len(body["items"]) == 5000
    assert all(len(i["events"]) == 2 for i in body["items"])
    with capsys.disabled():
        print(
            f"\nBAC-44 export: 5000 items, 10000 events, {len(response.content)} bytes "
            f"({len(response.content) / 2**20:.1f} MiB) in {seconds:.2f} s"
        )
