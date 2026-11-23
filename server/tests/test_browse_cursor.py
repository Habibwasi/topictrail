"""BAC-41 R-3: the opaque list cursor."""

import base64
import uuid
from datetime import UTC, datetime

import pytest

from app import browse_cursor
from app.problems import ApiError

ITEM = uuid.UUID("0b6f1f4e-3c2a-4d5e-9f10-1a2b3c4d5e6f")
AT = datetime(2026, 11, 17, 10, 0, 0, 123456, tzinfo=UTC)


def b64(text: str) -> str:
    return base64.urlsafe_b64encode(text.encode()).decode().rstrip("=")


def test_round_trip_keeps_microseconds_utc_and_id() -> None:
    at, item = browse_cursor.decode(browse_cursor.encode(AT, ITEM))
    assert (at, item) == (AT, ITEM)
    assert at.tzinfo is not None and at.utcoffset().total_seconds() == 0


def test_other_offsets_are_stored_as_the_same_instant() -> None:
    local = datetime.fromisoformat("2026-11-17T11:00:00.123456+01:00")
    assert browse_cursor.decode(browse_cursor.encode(local, ITEM))[0] == AT


def test_cursor_is_url_safe_and_versioned() -> None:
    text = browse_cursor.encode(AT, ITEM)
    assert text.startswith("v1.")
    assert set(text) <= set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.")


@pytest.mark.parametrize(
    "bad",
    [
        "",
        "v2." + b64(f"1|{ITEM}"),
        "v1.!!!",
        "v1." + b64("abc"),
        "v1." + b64(f"x|{ITEM}"),
        "v1." + b64(f"{10**20}|{ITEM}"),
        "v1." + b64("1|not-a-uuid"),
        "v1." + b64(f"1|{ITEM}|extra"),
        "v1." + "A" * 200,
    ],
)
def test_bad_cursor_is_422_without_echoing_it(bad: str) -> None:
    with pytest.raises(ApiError) as caught:
        browse_cursor.decode(bad)
    error = caught.value
    assert (error.status, error.code) == (422, "VALIDATION_FAILED")
    assert error.errors == [{"location": "query.cursor", "message": "Invalid cursor"}]
    if bad:
        assert bad not in repr(error.errors)
