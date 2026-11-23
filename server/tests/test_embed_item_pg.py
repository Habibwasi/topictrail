"""BAC-45 step 5: the `embed_item` job against real PostgreSQL (synthetic data only).

R-11 to R-17. Skipped without BAC28_TEST_DATABASE_URL; CI runs them in the `server` job.
The fake embedder stands in for the model (R-24).
"""

import hashlib
import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import psycopg
import pytest
from psycopg.pq import TransactionStatus

from app.crypto import DecryptionError, open_user
from app.embedding import fingerprint, vectors
from app.embedding.chunker import CHUNKER_VERSION
from app.embedding.errors import ModelUnavailableError
from app.embedding.fake import FakeEmbedder
from app.jobs.embed_item import Outcome, run
from app.repo import users as users_repo

ISSUER = "https://securetoken.google.com/topictrail-test"
TITLE = "Zanzibar marmalade tutorial"
DESCRIPTION = " ".join(f"zq{i}." if i % 40 == 39 else f"zq{i}" for i in range(600))


@pytest.fixture(autouse=True)
def no_content_in_logs(caplog):
    """R-17, for every test in this file: no title, description or URL is ever logged."""
    caplog.set_level(logging.DEBUG)
    yield
    for secret in ("Zanzibar", "zq1", "youtube"):
        assert secret not in caplog.text


def auth(name: str = "alice") -> dict:
    return {"Authorization": f"Bearer {name}"}


def store_item(api, user: str = "alice", **changes) -> tuple[uuid.UUID, uuid.UUID]:
    """Consent, unpause and upload one video; return (user id, item id)."""
    assert (
        api.post(
            "/v1/consent",
            headers=auth(user),
            json={"consentVersion": "2026-10-30", "allowedTypes": ["VIDEO"]},
        ).status_code
        == 201
    )
    assert api.patch("/v1/settings", headers=auth(user), json={"trackingPaused": False}).is_success
    item = {
        "clientItemId": str(uuid.uuid4()),
        "archiveGeneration": 0,
        "platform": "YOUTUBE",
        "platformItemId": "dQw4w9WgXcQ",
        "sourceUrl": "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "title": TITLE,
        "description": DESCRIPTION,
        "contentType": "VIDEO",
        "capturedAt": "2026-10-30T14:05:00Z",
        "events": [
            {
                "occurredAt": "2026-10-30T14:05:00Z",
                "metric": "WATCH_RATIO",
                "observedValue": 0.25,
                "thresholdValue": 0.1,
                "ruleVersion": "watch-ratio-v1",
                "watchedSeconds": 150,
                "videoDurationSeconds": 600,
            }
        ],
        **changes,
    }
    response = api.post("/v1/sync/items", headers=auth(user), json={"items": [item]})
    assert response.status_code == 200, response.text
    with api.pg.connect() as conn:
        user_id = users_repo.find_by_identity(conn, ISSUER, user).id
        item_id = conn.execute(
            "SELECT id FROM content_items WHERE user_id = %s", (user_id,)
        ).fetchone()[0]
    return user_id, item_id


def chunk_rows(api, item_id) -> list[tuple]:
    with api.pg.connect() as conn:
        return conn.execute(
            "SELECT id, position, text_origin::text, text, content_fingerprint, embedding, "
            "embedding_bin, embedding_model, embedding_model_version, embedding_dim, embedded_at "
            "FROM content_chunks WHERE content_item_id = %s ORDER BY position",
            (item_id,),
        ).fetchall()


def job(api, fake, user_id, item_id, connect=None) -> Outcome:
    return run(connect or api.pg.connect, api.kek, lambda: fake, user_id, item_id)


def cipher_for(api, user_id):
    with api.pg.connect() as conn:
        user = users_repo.find_by_id(conn, user_id)
    return open_user(api.kek, user.id, user.kms_key_name, user.wrapped_data_key)


# --- Storing (R-3, R-6, R-15, R-16) ---


def test_first_run_stores_encrypted_chunks_with_embeddings(api) -> None:
    user_id, item_id = store_item(api)
    fake = FakeEmbedder()
    assert job(api, fake, user_id, item_id) is Outcome.DONE

    rows = chunk_rows(api, item_id)
    assert [r[1] for r in rows] == list(range(len(rows)))
    assert [r[2] for r in rows] == ["TITLE"] + ["DESCRIPTION"] * (len(rows) - 1)
    assert len(rows) == 4  # 600 whitespace tokens: windows end at sentence ends 239, 439, 599

    cipher = cipher_for(api, user_id)
    texts = [
        cipher.decrypt_str(bytes(r[3]), table="content_chunks", row_id=r[0], field="text")
        for r in rows
    ]
    assert texts[0] == TITLE
    assert texts[1].startswith("zq0 ") and texts[-1].endswith("zq599.")
    expected = fake.embed_passages(texts)
    for row, text, vector in zip(rows, texts, expected, strict=True):
        chunk_id, origin = row[0], row[2]
        assert TITLE.encode() not in bytes(row[3])  # stored encrypted
        plain = cipher.decrypt_bytes(
            bytes(row[5]), table="content_chunks", row_id=chunk_id, field="embedding"
        )
        assert np.array_equal(vectors.from_bytes(plain, 384), vector)
        bits = cipher.decrypt_bytes(
            bytes(row[6]), table="content_chunks", row_id=chunk_id, field="embedding_bin"
        )
        assert bits == vectors.binarize(vector, fake.centre) and len(bits) == 48
        assert row[4] == fingerprint.compute(cipher.mac, origin, text)
        assert row[7:10] == ("fake-embedder", fake.model_version, 384)
        assert row[10] is not None


def test_chunk_fields_are_bound_to_their_row_and_field(api) -> None:
    user_id, item_id = store_item(api)
    job(api, FakeEmbedder(), user_id, item_id)
    first, second = chunk_rows(api, item_id)[:2]
    cipher = cipher_for(api, user_id)
    text = bytes(first[3])
    for row_id, field in ((first[0], "embedding"), (second[0], "text")):
        with pytest.raises(DecryptionError):
            cipher.decrypt_bytes(text, table="content_chunks", row_id=row_id, field=field)


def test_fingerprint_is_keyed_per_user(api) -> None:
    alice_user, alice_item = store_item(api, "alice")
    bob_user, bob_item = store_item(api, "bob")
    fake = FakeEmbedder()
    job(api, fake, alice_user, alice_item)
    job(api, fake, bob_user, bob_item)
    alice_title = chunk_rows(api, alice_item)[0][4]
    bob_title = chunk_rows(api, bob_item)[0][4]
    assert alice_title != bob_title  # same title, different users
    for plain in (TITLE, f"chunk|{CHUNKER_VERSION}|TITLE|{TITLE}"):
        assert alice_title != hashlib.sha256(plain.encode()).hexdigest()


def test_model_runs_with_no_transaction_open(api) -> None:
    """R-14: every connection the job opened is closed or idle while the model runs."""
    user_id, item_id = store_item(api)
    opened: list[psycopg.Connection] = []

    def connect():
        conn = api.pg.connect()
        opened.append(conn)
        return conn

    class Checking(FakeEmbedder):
        def embed_passages(self, texts):
            assert opened
            for conn in opened:
                assert conn.closed or conn.info.transaction_status == TransactionStatus.IDLE
            return super().embed_passages(texts)

    assert job(api, Checking(), user_id, item_id, connect=connect) is Outcome.DONE
    assert chunk_rows(api, item_id)  # the check ran and passed


def test_item_without_description_gets_only_the_title_chunk(api) -> None:
    user_id, item_id = store_item(api, description=None)
    assert job(api, FakeEmbedder(), user_id, item_id) is Outcome.DONE
    assert [(r[1], r[2]) for r in chunk_rows(api, item_id)] == [(0, "TITLE")]


# --- Idempotency (R-11) ---


def test_second_run_changes_nothing(api) -> None:
    user_id, item_id = store_item(api)
    fake = FakeEmbedder()
    job(api, fake, user_id, item_id)
    before = chunk_rows(api, item_id)
    assert job(api, fake, user_id, item_id) is Outcome.DONE
    assert chunk_rows(api, item_id) == before
    assert len(fake.calls) == 1  # the model isn't run again


def test_new_model_version_replaces_the_chunks(api) -> None:
    user_id, item_id = store_item(api)
    job(api, FakeEmbedder(), user_id, item_id)
    old_ids = {r[0] for r in chunk_rows(api, item_id)}

    class Newer(FakeEmbedder):
        model_version = "fake-2|chunker-1"

    assert job(api, Newer(), user_id, item_id) is Outcome.DONE
    rows = chunk_rows(api, item_id)
    assert {r[8] for r in rows} == {"fake-2|chunker-1"}
    assert not old_ids & {r[0] for r in rows}


def test_two_concurrent_runs_leave_one_set(api) -> None:
    user_id, item_id = store_item(api)
    barrier = threading.Barrier(2)

    class Waiting(FakeEmbedder):
        def embed_passages(self, texts):
            barrier.wait(timeout=10)  # both copies have embedded before either writes
            return super().embed_passages(texts)

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(lambda _: job(api, Waiting(), user_id, item_id), range(2)))
    assert outcomes == [Outcome.DONE, Outcome.DONE]
    rows = chunk_rows(api, item_id)
    assert [r[1] for r in rows] == list(range(len(rows)))
    with api.pg.connect() as conn:
        assert conn.execute("SELECT count(*) FROM content_chunks").fetchone()[0] == len(rows)


# --- Ending without retry, and retrying (R-12, R-13) ---


def test_item_deleted_while_embedding_stores_nothing(api) -> None:
    user_id, item_id = store_item(api)

    class Deleting(FakeEmbedder):
        def embed_passages(self, texts):
            with api.pg.connect() as conn:
                conn.execute("DELETE FROM content_items WHERE id = %s", (item_id,))
            return super().embed_passages(texts)

    assert job(api, Deleting(), user_id, item_id) is Outcome.DONE
    assert chunk_rows(api, item_id) == []


def test_missing_item_or_user_is_done(api) -> None:
    user_id, item_id = store_item(api)
    fake = FakeEmbedder()
    assert job(api, fake, user_id, uuid.uuid4()) is Outcome.DONE
    assert job(api, fake, uuid.uuid4(), item_id) is Outcome.DONE
    assert fake.calls == []


def test_destroyed_key_is_done(api) -> None:
    user_id, item_id = store_item(api)
    with api.pg.connect() as conn:
        api.kek.destroy(users_repo.find_by_id(conn, user_id).kms_key_name)
    assert job(api, FakeEmbedder(), user_id, item_id) is Outcome.DONE
    assert chunk_rows(api, item_id) == []


def test_undecryptable_item_is_done(api) -> None:
    user_id, item_id = store_item(api)
    with api.pg.connect() as conn:  # another row's ciphertext: wrong associated data
        conn.execute("UPDATE content_items SET title = description WHERE id = %s", (item_id,))
    assert job(api, FakeEmbedder(), user_id, item_id) is Outcome.DONE
    assert chunk_rows(api, item_id) == []


def skipped_version(api, item_id):
    with api.pg.connect() as conn:
        return conn.execute(
            "SELECT embedding_skipped_version FROM content_items WHERE id = %s", (item_id,)
        ).fetchone()[0]


def test_impossible_items_are_marked_for_the_sweep(api) -> None:
    """PR #48 review: a destroyed key or an undecryptable item marks the item with the model
    version, so the sweep stops queuing it; a successful item stays unmarked."""
    fake = FakeEmbedder()
    ok_user, ok_item = store_item(api, "alice")
    assert job(api, fake, ok_user, ok_item) is Outcome.DONE
    assert skipped_version(api, ok_item) is None

    bad_user, bad_item = store_item(api, "bob")
    with api.pg.connect() as conn:
        conn.execute("UPDATE content_items SET title = description WHERE id = %s", (bad_item,))
    assert job(api, fake, bad_user, bad_item) is Outcome.DONE
    assert skipped_version(api, bad_item) == fake.model_version


def test_stored_blank_title_is_done_not_retried(api) -> None:
    """PR #48 review: rows stored before the upload refused blank titles end as DONE."""
    user_id, item_id = store_item(api)
    cipher = cipher_for(api, user_id)
    blank = cipher.encrypt_str("   ", table="content_items", row_id=item_id, field="title")
    with api.pg.connect() as conn:
        conn.execute("UPDATE content_items SET title = %s WHERE id = %s", (blank, item_id))
    fake = FakeEmbedder()
    assert job(api, fake, user_id, item_id) is Outcome.DONE
    assert fake.calls == [] and chunk_rows(api, item_id) == []
    assert skipped_version(api, item_id) == fake.model_version


def test_database_unavailable_is_retry(api) -> None:
    user_id, item_id = store_item(api)

    def down():
        raise psycopg.OperationalError("connection refused")

    assert job(api, FakeEmbedder(), user_id, item_id, connect=down) is Outcome.RETRY


def test_model_unavailable_is_retry(api) -> None:
    user_id, item_id = store_item(api)

    def missing():
        raise ModelUnavailableError("TOPICTRAIL_MODEL_DIR is not set")

    assert run(api.pg.connect, api.kek, missing, user_id, item_id) is Outcome.RETRY
    assert chunk_rows(api, item_id) == []


# --- Logs (R-17) ---


@pytest.mark.parametrize("break_it", [False, True])
def test_logs_never_contain_text_ids_or_vectors(api, caplog, break_it) -> None:
    user_id, item_id = store_item(api)
    caplog.set_level(logging.DEBUG)

    class Failing(FakeEmbedder):
        def embed_passages(self, texts):
            raise RuntimeError(" ".join(texts))  # an error message that carries the text

    fake = Failing() if break_it else FakeEmbedder()
    outcome = job(api, fake, user_id, item_id)
    assert outcome is (Outcome.RETRY if break_it else Outcome.DONE)
    logged = caplog.text
    assert "job=embed_item" in logged
    for secret in ("Zanzibar", "zq1", str(user_id), str(item_id), "youtube"):
        assert secret not in logged
