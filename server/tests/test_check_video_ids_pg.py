"""BAC-88 R-4, R-7: the count-only check of stored video IDs, against real PostgreSQL
(synthetic data only). Skipped without BAC28_TEST_DATABASE_URL; CI runs it.

Items are uploaded through `POST /v1/sync/items`, so their addresses are encrypted exactly
as in production. Since step 1 the server stores no ID, so the test writes the stored
values that older uploads left behind directly.
"""

import pytest
from test_browse_pg import clip, stored
from test_sync_pg import ready, web

from app.check_video_ids import VideoIdCounts, check
from app.crypto.errors import KeyDestroyedError, KeyServiceUnavailableError

SNAPSHOT = "SELECT id, platform_item_id, source_url FROM content_items ORDER BY id"


def test_counts_matches_differences_web_values_and_failures(api) -> None:
    ready(api)
    same, other, broken, page = stored(
        api, clip(1), clip(2), clip(3), web("https://example.com/a-page")
    )
    with api.pg.connect() as conn:
        for item_id, value in [
            (same, "vid00000001"),
            (other, "notTheSameId"),
            (broken, "vid00000003"),
            (page, "webValue"),
        ]:
            conn.execute(
                "UPDATE content_items SET platform_item_id = %s WHERE id = %s", (value, item_id)
            )
        # An address that no longer decrypts.
        conn.execute(
            "UPDATE content_items SET source_url = %s WHERE id = %s", (b"\x00broken", broken)
        )
        conn.commit()
        before = conn.execute(SNAPSHOT).fetchall()

        counts = check(conn, api.kek)

        assert conn.execute(SNAPSHOT).fetchall() == before  # writes nothing
    assert counts == VideoIdCounts(youtube=3, differ=1, web=1, failed=1)
    line = counts.line()
    assert line == "youtube=3 differ=1 web=1 failed=1"
    for value in ("vid0000000", "notTheSameId", "webValue", "youtube.com", "example.com"):
        assert value not in line


def test_nothing_stored_counts_nothing(api) -> None:
    """After step 1 new uploads store no ID, so they are not counted at all."""
    ready(api)
    stored(api, clip(1))
    with api.pg.connect() as conn:
        assert check(conn, api.kek) == VideoIdCounts()


def _store_one_with_value(api) -> None:
    ready(api)
    (item_id,) = stored(api, clip(1))
    with api.pg.connect() as conn:
        conn.execute(
            "UPDATE content_items SET platform_item_id = 'vid00000001' WHERE id = %s", (item_id,)
        )
        conn.commit()


def test_a_key_that_cannot_be_opened_counts_its_items_as_failed(api, monkeypatch) -> None:
    _store_one_with_value(api)

    def destroyed(*_args, **_kwargs):
        raise KeyDestroyedError("destroyed")

    monkeypatch.setattr("app.check_video_ids.open_user", destroyed)
    with api.pg.connect() as conn:
        assert check(conn, api.kek) == VideoIdCounts(youtube=1, failed=1)


def test_an_unreachable_key_service_fails_the_job(api, monkeypatch) -> None:
    """Not counted as bad data: the job stops, so no count line is recorded."""
    _store_one_with_value(api)

    def unavailable(*_args, **_kwargs):
        raise KeyServiceUnavailableError("down")

    monkeypatch.setattr("app.check_video_ids.open_user", unavailable)
    with api.pg.connect() as conn, pytest.raises(KeyServiceUnavailableError):
        check(conn, api.kek)
