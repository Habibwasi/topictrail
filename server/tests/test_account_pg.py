"""BAC-42 against real PostgreSQL (synthetic data only). Skipped without
BAC28_TEST_DATABASE_URL; CI runs them in the `server` job."""

import logging
import threading
import time
import uuid
from datetime import datetime

import pytest
from conftest import ISSUER
from fastapi.testclient import TestClient
from test_sync_pg import auth, conforms, count, ready, upload, user_row, video, web

from app import auth as auth_module
from app.config import identity_pepper
from app.crypto import KeyDestroyedError, KeyEncryptionKeys, open_user
from app.reconcile import log_result, reconcile
from app.repo import deleted_identities as deleted_identities_repo
from app.repo import topics as topics_repo
from app.repo import users as users_repo
from app.services import privacy_service

USER_TABLES = (
    "users",
    "user_settings",
    "consent_records",
    "content_items",
    "engagement_events",
    "upload_receipts",
)


def mark(api, uid: str = "alice") -> None:
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE users SET deletion_requested_at = now() WHERE oauth_subject = %s", (uid,)
        )


def delete(api, uid: str = "alice"):
    return api.delete("/v1/account", headers=auth(uid))


def live_keys(api) -> set[str]:
    return set(api.kek.created) - set(api.kek.destroyed)


def run_reconcile(api, kek: KeyEncryptionKeys | None = None):
    with api.pg.connect() as conn:
        return reconcile(conn, kek or api.kek, api.firebase, identity_pepper())


# --- GET /v1/me (R-1) ---


def test_me_creates_the_account_once_and_returns_it(api) -> None:
    first = api.get("/v1/me", headers=auth())
    assert first.status_code == 200
    conforms("User", first.json())
    assert first.json()["email"] == "alice@example.test"
    assert api.get("/v1/me", headers=auth()).json() == first.json()
    assert count(api, "users") == 1


def test_marked_account_is_refused_everywhere_but_delete(api) -> None:
    ready(api)
    mark(api)
    for method, path in (("GET", "/v1/me"), ("GET", "/v1/settings"), ("GET", "/v1/consent")):
        response = api.request(method, path, headers=auth())
        assert response.status_code == 401, path
        assert response.json()["code"] == "ACCOUNT_DELETED", path  # R-17
    consent = {"consentVersion": "2026-10-30", "allowedTypes": ["VIDEO"]}
    for response in (
        api.patch("/v1/settings", headers=auth(), json={"trackingPaused": True}),
        api.post("/v1/consent", headers=auth(), json=consent),
        upload(api, video()),
    ):
        assert response.status_code == 401
        assert response.json()["code"] == "ACCOUNT_DELETED"
    assert count(api, "content_items") == 0


# --- DELETE /v1/account (R-2 to R-7) ---


def test_delete_removes_every_row_the_key_and_the_firebase_account(api, monkeypatch) -> None:
    ready(api)
    assert upload(api, video()).status_code == 200
    user = user_row(api)
    marks: list[datetime] = []
    real_mark = users_repo.mark_for_deletion

    def recording_mark(conn, user_id):
        marks.append(real_mark(conn, user_id))
        return marks[-1]

    monkeypatch.setattr(users_repo, "mark_for_deletion", recording_mark)
    response = delete(api)

    assert response.status_code == 202
    body = response.json()
    assert set(body) == {"deletionRequestedAt"}
    assert datetime.fromisoformat(body["deletionRequestedAt"]) == marks[0]
    for table in USER_TABLES:
        assert count(api, table) == 0, table
    assert api.firebase.deleted == ["alice"]
    assert api.firebase.keys_destroyed_before == [0]  # Firebase before the key (R-5)
    assert api.kek.destroyed == [user.kms_key_name]
    assert count(api, "deleted_identities") == 1


def test_delete_waits_for_an_upload_in_progress(api) -> None:
    ready(api)
    user = user_row(api)
    done = threading.Event()
    statuses: list[int] = []
    with api.pg.connect() as conn, conn.transaction():
        users_repo.lock_settings(conn, user.id)  # an upload holding the lock (R-3)

        def delete_in_background():
            statuses.append(TestClient(api.app).delete("/v1/account", headers=auth()).status_code)
            done.set()

        thread = threading.Thread(target=delete_in_background)
        thread.start()
        time.sleep(0.5)
        assert not done.is_set()
        assert count(api, "users") == 1
    thread.join(timeout=10)
    assert statuses == [202]
    assert count(api, "users") == 0


def test_upload_that_locks_after_the_mark_stores_nothing(api, monkeypatch) -> None:
    """The upload loaded the user before the mark and takes the lock after it (R-4)."""
    ready(api)
    real_lock = users_repo.lock_settings

    def mark_first(conn, user_id):
        mark(api)
        return real_lock(conn, user_id)

    monkeypatch.setattr(users_repo, "lock_settings", mark_first)
    response = upload(api, video())
    assert response.status_code == 401
    assert response.json()["code"] == "ACCOUNT_DELETED"
    assert count(api, "content_items") == count(api, "upload_receipts") == 0


def test_firebase_failure_answers_202_and_keeps_the_marked_row(api) -> None:
    ready(api)
    api.firebase.fail = RuntimeError("firebase down")
    response = delete(api)
    assert response.status_code == 202
    with api.pg.connect() as conn:
        assert conn.execute("SELECT deletion_requested_at FROM users").fetchone()[0] is not None
    assert api.kek.destroyed == []
    assert count(api, "deleted_identities") == 0


def test_key_failure_answers_202_and_keeps_the_marked_row(api, monkeypatch) -> None:
    ready(api)

    def broken_destroy(key_name):
        raise RuntimeError("kms down")

    monkeypatch.setattr(api.kek, "destroy", broken_destroy)
    assert delete(api).status_code == 202
    assert api.firebase.deleted == ["alice"]
    assert count(api, "users") == 1


def test_retried_delete_finishes_with_the_original_time(api) -> None:
    ready(api)
    api.firebase.fail = RuntimeError("firebase down")
    first = delete(api)
    api.firebase.fail = None
    second = delete(api)
    assert first.status_code == second.status_code == 202
    assert first.json() == second.json()
    assert count(api, "users") == 0
    assert api.firebase.deleted == ["alice"]


# --- Reconciler (R-8, R-9 purge) ---


def test_reconciler_finishes_a_half_done_deletion_once(api) -> None:
    ready(api)
    user = user_row(api)
    api.firebase.fail = RuntimeError("crash after the mark")
    delete(api)
    api.firebase.fail = None

    result = run_reconcile(api)
    assert (result.finished, result.failed) == (1, 0)
    assert count(api, "users") == 0
    assert api.kek.destroyed == [user.kms_key_name]

    again = run_reconcile(api)
    assert (again.finished, again.failed) == (0, 0)
    assert api.firebase.deleted == ["alice"]


def test_reconciler_after_the_key_step_failed(api, monkeypatch) -> None:
    ready(api)
    real_destroy = api.kek.destroy

    def broken_destroy(key_name):
        raise RuntimeError("kms down")

    monkeypatch.setattr(api.kek, "destroy", broken_destroy)
    delete(api)
    monkeypatch.setattr(api.kek, "destroy", real_destroy)

    assert run_reconcile(api).finished == 1
    assert count(api, "users") == 0
    assert live_keys(api) == set()
    # Firebase deletion ran twice; the second call finds no account (counts as done).
    assert api.firebase.deleted == ["alice", "alice"]


def test_two_reconcilers_process_each_account_once(api) -> None:
    for uid in ("u1", "u2", "u3", "u4"):
        api.get("/v1/me", headers=auth(uid))
        mark(api, uid)
    results = []

    def run():
        results.append(run_reconcile(api))

    threads = [threading.Thread(target=run) for _ in range(2)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)
    assert sum(r.finished for r in results) == 4
    assert sorted(api.firebase.deleted) == ["u1", "u2", "u3", "u4"]
    assert count(api, "users") == 0


def test_reconciler_purges_tombstones_older_than_24_hours(api) -> None:
    with api.pg.connect() as conn:
        for age in ("25 hours", "1 hour"):
            conn.execute(
                "INSERT INTO deleted_identities (identity_hash, deleted_at) "
                "VALUES (%s, now() - %s::interval)",
                (uuid.uuid4().bytes * 2, age),
            )
    assert run_reconcile(api).tombstones_purged == 1
    assert count(api, "deleted_identities") == 1


def test_reconciler_gate_counts_and_logs_numbers_only(api, caplog) -> None:
    """BAC-80 R-6, Decision 3: the two gate counts, and no identity, hash or id in the log."""
    ready(api)
    user = user_row(api)
    api.firebase.fail = RuntimeError("firebase down")
    delete(api)  # marked; the Firebase step fails, so the account keeps waiting
    with api.pg.connect() as conn:
        conn.execute(
            "INSERT INTO deleted_identities (identity_hash, deleted_at) VALUES (%s, now())",
            (uuid.uuid4().bytes * 2,),
        )

    result = run_reconcile(api)
    assert (result.failed, result.waiting, result.recent_tombstones) == (1, 1, 1)
    # Only what log_result writes: the deletion step's own error line names the user id.
    caplog.clear()
    with caplog.at_level(logging.INFO, logger="topictrail.reconcile"):
        log_result(result)
    messages = [r.getMessage() for r in caplog.records if r.name == "topictrail.reconcile"]
    assert len(messages) == 2
    assert (
        messages[1]
        == "reconcile gate: 1 accounts waiting for deletion, 1 tombstones from the last 24 h"
    )
    for secret in ("alice", str(user.id), user.kms_key_name):
        assert all(secret not in message for message in messages)

    api.firebase.fail = None
    done = run_reconcile(api)
    assert (done.finished, done.waiting) == (1, 0)
    assert done.recent_tombstones == 2  # the finished deletion wrote its own tombstone


# --- Keeping creation and deletion apart (R-9 to R-11) ---


def test_deleted_identity_is_not_recreated(api) -> None:
    api.get("/v1/me", headers=auth())
    delete(api)
    created = len(api.kek.created)
    # The fake verifier still accepts the old token, like a token verified just before the
    # Firebase account was deleted.
    response = api.get("/v1/me", headers=auth())
    assert response.status_code == 401
    assert response.json()["code"] == "ACCOUNT_DELETED"  # tombstone (R-9, R-17)
    assert count(api, "users") == 0
    assert len(api.kek.created) == created


def test_deletion_between_token_check_and_lookup_creates_nothing(api) -> None:
    """The token is verified, then the whole deletion runs, then the request looks the user
    up: it must not create a new account (R-9)."""
    api.get("/v1/me", headers=auth())
    fired = threading.Event()

    def delete_once():
        if not fired.is_set():
            fired.set()
            assert TestClient(api.app).delete("/v1/account", headers=auth()).status_code == 202

    api.pg.before_lookup.append(delete_once)
    response = api.get("/v1/settings", headers=auth())
    assert fired.is_set()
    assert response.status_code == 401
    assert response.json()["code"] == "ACCOUNT_DELETED"
    assert count(api, "users") == 0
    assert live_keys(api) == set()


def test_first_request_racing_a_finished_deletion_creates_nothing(api, monkeypatch) -> None:
    """Review of PR #52: request B is the identity's first request. Its lookup and its early
    tombstone check both ran before another request's account was created and deleted, so
    both saw nothing. B must not insert a new account after the row is gone (R-9)."""
    api.get("/v1/me", headers=auth())  # A's account
    assert delete(api).status_code == 202
    assert count(api, "users") == 0
    created = len(api.kek.created)

    # Replay B's stale view: the first lookup and the first tombstone check see the state
    # from before A's account existed.
    real_find, real_exists = users_repo.find_by_identity, deleted_identities_repo.exists
    stale = {"find": 1, "exists": 1}

    def find(conn, issuer, subject):
        if stale["find"]:
            stale["find"] -= 1
            return None
        return real_find(conn, issuer, subject)

    def exists(conn, digest):
        if stale["exists"]:
            stale["exists"] -= 1
            return False
        return real_exists(conn, digest)

    monkeypatch.setattr(users_repo, "find_by_identity", find)
    monkeypatch.setattr(deleted_identities_repo, "exists", exists)
    response = api.get("/v1/me", headers=auth())
    assert stale == {"find": 0, "exists": 0}
    assert response.status_code == 401
    assert count(api, "users") == 0
    # B provisioned a key before the re-check; it is destroyed, not left behind.
    assert len(api.kek.created) == created + 1
    assert live_keys(api) == set()


def waiting_for_the_topic_lock(api, timeout: float = 10.0) -> bool:
    """True once some session waits for a BAC-57 topic lock (`classid` 57, not granted)."""
    deadline = time.monotonic() + timeout
    with api.pg.connect() as conn:
        while time.monotonic() < deadline:
            row = conn.execute(
                "SELECT count(*) FROM pg_locks WHERE locktype = 'advisory' "
                "AND classid = %s AND NOT granted",
                (topics_repo.LOCK_NAMESPACE,),
            ).fetchone()
            if row and row[0]:
                return True
            time.sleep(0.05)
    return False


def test_deletion_takes_the_topic_lock_before_the_users_row(api) -> None:
    """BAC-57 R-21d: the same order as the embed job, so the two can't deadlock."""
    ready(api)
    user = user_row(api)
    done = threading.Event()
    statuses: list[int] = []

    def delete_in_background():
        statuses.append(TestClient(api.app).delete("/v1/account", headers=auth()).status_code)
        done.set()

    with api.pg.connect() as holder, holder.transaction():
        topics_repo.lock_user(holder, user.id)  # an embed job holding the topic lock
        thread = threading.Thread(target=delete_in_background)
        thread.start()
        assert waiting_for_the_topic_lock(api), "the deletion never asked for the topic lock"
        assert not done.is_set()
        with api.pg.connect() as other, other.transaction():
            # The users row is still free: the deletion waits on the topic lock first.
            other.execute("SELECT 1 FROM users WHERE id = %s FOR UPDATE NOWAIT", (user.id,))
    thread.join(timeout=10)
    assert statuses == [202]
    assert count(api, "users") == 0


def test_creation_waits_for_a_deletion_holding_the_identity_lock(api) -> None:
    """The deletion's last step and account creation take the same identity lock (R-9)."""
    digest = deleted_identities_repo.identity_hash(identity_pepper(), ISSUER, "bob")
    result = {}

    def first_request():
        result["response"] = TestClient(api.app).get("/v1/me", headers=auth("bob"))

    with api.pg.connect() as holder, holder.transaction():
        deleted_identities_repo.lock(holder, digest)
        thread = threading.Thread(target=first_request)
        thread.start()
        time.sleep(0.5)
        assert "response" not in result  # blocked on the identity lock
        deleted_identities_repo.insert(holder, digest)  # the deletion commits its tombstone
    thread.join(timeout=10)
    assert result["response"].status_code == 401
    assert result["response"].json()["code"] == "ACCOUNT_DELETED"
    assert count(api, "users") == 0
    assert live_keys(api) == set()


def test_request_that_loaded_the_user_before_the_deletion_gets_401(api, monkeypatch) -> None:
    """R-10: the row is gone when the request reaches its database step."""
    ready(api)
    real_lock = users_repo.lock_settings

    def delete_first(conn, user_id):
        with api.pg.connect() as other:
            privacy_service.delete_account(other, api.kek, api.firebase, b"p", user_id)
        return real_lock(conn, user_id)

    monkeypatch.setattr(users_repo, "lock_settings", delete_first)
    response = upload(api, video())
    assert response.status_code == 401
    assert response.json()["code"] == "ACCOUNT_DELETED"  # R-10, R-17
    assert count(api, "content_items") == 0


def test_signing_up_again_gets_a_new_account_and_key(api, monkeypatch) -> None:
    api.get("/v1/me", headers=auth())
    old = user_row(api)
    delete(api)

    # Firebase gives the new sign-in with the same Google account a new UID (R-11).
    monkeypatch.setattr(
        auth_module,
        "verify_firebase_id_token",
        lambda token: {
            "uid": "alice-again",
            "iss": "https://securetoken.google.com/topictrail-test",
            "email": "alice@example.test",
            "email_verified": True,
        },
    )
    response = api.get("/v1/me", headers=auth("anything"))
    assert response.status_code == 200
    new = user_row(api, "alice-again")
    assert new.id != old.id and new.kms_key_name != old.kms_key_name
    assert response.json()["email"] == "alice@example.test"


# --- Proof of deletion (R-12, R-14, R-15) ---


def test_backup_copied_before_deletion_cannot_be_decrypted(api) -> None:
    ready(api)
    assert upload(api, video()).status_code == 200
    with api.pg.connect() as conn:
        user_id, key_name, wrapped = conn.execute(
            "SELECT id, kms_key_name, wrapped_data_key FROM users"
        ).fetchone()
        title_enc = conn.execute("SELECT title FROM content_items").fetchone()[0]
    assert open_user(api.kek, user_id, key_name, bytes(wrapped))  # readable before
    assert title_enc

    assert delete(api).status_code == 202
    with pytest.raises(KeyDestroyedError):
        open_user(api.kek, user_id, key_name, bytes(wrapped))


def test_other_users_are_unaffected(api) -> None:
    ready(api, "alice")
    ready(api, "bob")
    assert upload(api, video(), user="alice").status_code == 200
    assert upload(api, video(), user="bob").status_code == 200
    bob = user_row(api, "bob")

    assert delete(api, "alice").status_code == 202
    assert count(api, "users") == 1
    assert count(api, "content_items") == 1
    assert api.get("/v1/settings", headers=auth("bob")).status_code == 200
    assert bob.kms_key_name in live_keys(api)
    later = upload(api, web("https://example.org/notes"), user="bob")
    assert later.status_code == 200


def test_deletion_logs_hold_no_email_token_or_content(api, caplog) -> None:
    ready(api)
    upload(api, video())
    api.firebase.fail = RuntimeError("alice@example.test could not be deleted")
    with caplog.at_level(logging.DEBUG):
        delete(api)
        api.firebase.fail = None
        run_reconcile(api)
    assert "account deletion step firebase failed" in caplog.text
    for secret in ("alice@example.test", "Bearer", "An introduction to vector search"):
        assert secret not in caplog.text
