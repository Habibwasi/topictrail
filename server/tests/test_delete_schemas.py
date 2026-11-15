"""BAC-43 R-1: the `POST /v1/items/delete` request model, without a database."""

import uuid

import pytest
from pydantic import ValidationError

from app.api.schemas import DeleteItemsRequest

A, B = str(uuid.uuid4()), str(uuid.uuid4())
FROM, TO = "2026-10-01T00:00:00Z", "2026-10-08T00:00:00Z"


def parse(body: dict) -> DeleteItemsRequest:
    return DeleteItemsRequest.model_validate(body)


def test_each_shape_parses() -> None:
    assert [str(i) for i in parse({"ids": [A, B]}).ids] == [A, B]
    by_range = parse({"from": FROM, "to": TO})
    assert by_range.from_.isoformat() == "2026-10-01T00:00:00+00:00"
    assert by_range.ids is None and by_range.all is None
    assert parse({"all": True}).all is True


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"ids": [A], "all": True},
        {"ids": [A], "from": FROM, "to": TO},
        {"from": FROM},
        {"to": TO},
        {"all": False},
        {"all": "true"},
        {"all": None},
        {"ids": None},
        {"all": True, "extra": 1},
    ],
)
def test_wrong_shapes_are_refused(body: dict) -> None:
    with pytest.raises(ValidationError):
        parse(body)


@pytest.mark.parametrize(
    "ids",
    [[], [str(uuid.uuid4()) for _ in range(501)], [A, A], ["not-a-uuid"], A],
)
def test_bad_ids_are_refused(ids) -> None:
    with pytest.raises(ValidationError):
        parse({"ids": ids})


def test_five_hundred_ids_are_allowed() -> None:
    assert len(parse({"ids": [str(uuid.uuid4()) for _ in range(500)]}).ids) == 500


@pytest.mark.parametrize(
    ("start", "end"),
    [
        (FROM, FROM),
        ("2026-10-01T00:00:01Z", FROM),
        ("2026-10-01T00:00:00", TO),
        (FROM, "2026-10-08T00:00:00"),
        ("yesterday", TO),
    ],
)
def test_bad_ranges_are_refused(start: str, end: str) -> None:
    with pytest.raises(ValidationError):
        parse({"from": start, "to": end})


def test_offsets_are_compared_as_instants() -> None:
    # 02:00+02:00 is midnight UTC, so this range is one second long, not empty.
    parse({"from": "2026-10-01T02:00:00+02:00", "to": "2026-10-01T00:00:01Z"})


def test_messages_never_repeat_the_values() -> None:
    for body in ({"ids": [A, A]}, {"from": TO, "to": FROM}, {"ids": [A], "all": True}):
        with pytest.raises(ValidationError) as caught:
            parse(body)
        messages = " ".join(e["msg"] for e in caught.value.errors())
        assert A not in messages and "2026" not in messages
