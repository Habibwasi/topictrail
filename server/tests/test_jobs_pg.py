"""BAC-45 step 6 against real PostgreSQL: the upload queues jobs after commit, the sweep,
and the local runner end to end (R-7 to R-9, R-21). Synthetic data only; skipped without
BAC28_TEST_DATABASE_URL."""

import logging

from test_sync_pg import ready, upload, video, web

from app.embedding.fake import FakeEmbedder
from app.jobs import embed_item, sweep
from app.jobs.queue import LocalJobQueue
from app.jobs.runtime import get_queue
from app.repo import items as items_repo


def all_items(api) -> list[tuple]:
    with api.pg.connect() as conn:
        return conn.execute("SELECT user_id, id FROM content_items").fetchall()


# --- Queue after commit (R-7, R-8) ---


def test_only_newly_inserted_items_are_queued_after_commit(api) -> None:
    ready(api)
    first = video()
    assert upload(api, first).status_code == 200
    assert len(api.queue.calls) == 1 and api.queue.committed == [True]
    (stored,) = all_items(api)
    assert api.queue.calls[0] == stored

    api.queue.calls.clear()
    api.queue.committed.clear()
    new_page = web("https://example.org/new-page")
    retry = dict(first)  # the same capture again
    merge = video(capturedAt="2026-10-31T09:00:00Z")  # a new capture of a stored URL
    excluded = web("https://mail.google.com/mail/u/0")
    response = upload(api, new_page, retry, merge, excluded)
    assert response.status_code == 200
    assert len(response.json()["acceptedIds"]) == 3 and len(response.json()["rejected"]) == 1

    (new_item,) = set(all_items(api)) - {stored}
    assert api.queue.calls == [new_item]
    assert api.queue.committed == [True]


def test_failed_commit_queues_nothing(api) -> None:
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
    assert upload(api, video()).status_code == 500
    assert api.queue.calls == []


def test_queue_failure_does_not_fail_the_upload(api, caplog) -> None:
    ready(api)
    api.queue.error = RuntimeError("queue down")
    caplog.set_level(logging.DEBUG)
    item = video(title="Zanzibar marmalade tutorial")
    response = upload(api, item)
    assert response.status_code == 200
    assert response.json()["acceptedIds"] == [item["clientItemId"]]
    assert "enqueue_failed" in caplog.text
    (user_id, item_id) = all_items(api)[0]
    for secret in ("Zanzibar", "youtube", str(user_id), str(item_id), item["clientItemId"]):
        assert secret not in caplog.text


# --- Sweep (R-9) ---


class ListQueue:
    def __init__(self) -> None:
        self.calls: list[tuple] = []

    def enqueue_embed(self, user_id, item_id) -> None:
        self.calls.append((user_id, item_id))


def test_sweep_finds_missing_and_outdated_chunks_only(api) -> None:
    ready(api)
    pages = [
        web(f"https://example.org/{name}", capturedAt=f"2026-10-30T14:0{i}:00Z")
        for i, name in enumerate(["missing", "outdated", "current"])
    ]
    assert upload(api, *pages).status_code == 200
    with api.pg.connect() as conn:
        rows = conn.execute("SELECT user_id, id FROM content_items ORDER BY captured_at").fetchall()
    missing, outdated, current = rows

    class Old(FakeEmbedder):
        model_version = "fake-0|chunker-1"

    fake = FakeEmbedder()
    run = embed_item.run
    assert run(api.pg.connect, api.kek, lambda: Old(), *outdated) is embed_item.Outcome.DONE
    assert run(api.pg.connect, api.kek, lambda: fake, *current) is embed_item.Outcome.DONE

    with api.pg.connect() as conn:
        assert sweep.find_items(conn, fake.model_version) == [missing, outdated]
        assert sweep.find_items(conn, fake.model_version, limit=1) == [missing]

    queue = ListQueue()
    assert sweep.run(api.pg.connect, queue, fake.model_version) == 2
    assert queue.calls == [missing, outdated]


def test_sweep_skips_items_marked_impossible_for_this_version_only(api) -> None:
    """PR #48 review: marked items can't fill the batch and block newer ones."""
    ready(api)
    pages = [
        web(f"https://example.org/{name}", capturedAt=f"2026-10-30T14:0{i}:00Z")
        for i, name in enumerate(["old-broken", "new"])
    ]
    assert upload(api, *pages).status_code == 200
    with api.pg.connect() as conn:
        rows = conn.execute("SELECT user_id, id FROM content_items ORDER BY captured_at").fetchall()
        broken, new = rows
        items_repo.mark_embedding_skipped(conn, *broken, "v1")
        assert sweep.find_items(conn, "v1", limit=1) == [new]
        assert sweep.find_items(conn, "v2") == [broken, new]  # a new version tries again


# --- The local runner end to end (R-7, R-21) ---


def test_local_runner_embeds_an_uploaded_item(api) -> None:
    fake = FakeEmbedder()

    def run_embed(user_id, item_id):
        return embed_item.run(api.pg.connect, api.kek, lambda: fake, user_id, item_id)

    local = LocalJobQueue(run_embed, backoff=0)
    local.start()
    api.app.dependency_overrides[get_queue] = lambda: local
    try:
        ready(api)
        assert upload(api, video()).status_code == 200
        local.drain()
    finally:
        local.stop()
    with api.pg.connect() as conn:
        (item_id,) = conn.execute("SELECT id FROM content_items").fetchone()
        positions = conn.execute(
            "SELECT position FROM content_chunks WHERE content_item_id = %s ORDER BY position",
            (item_id,),
        ).fetchall()
    assert [p[0] for p in positions] == [0, 1]  # title and the short description
    assert len(fake.calls) == 1
