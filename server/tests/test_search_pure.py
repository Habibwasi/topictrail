"""BAC-56 pure ranking functions: Hamming top-K, best chunk per item, RRF, snippets.

R-6, R-7, R-13. No database, model or network.
"""

import random
import uuid

import pytest

from app import browse_cursor
from app.problems import ApiError
from app.search import hamming, snippet
from app.search.rank import MatchedChunk, RankedItem, ScoredChunk, best_per_item, fuse_rrf

# Fixed, ordered IDs so ties are easy to read: ID(1) < ID(2) < ...
ID = {n: uuid.UUID(int=n) for n in range(1, 20)}


def bits(seed: int) -> bytes:
    return random.Random(seed).randbytes(48)


def slow_distance(a: bytes, b: bytes) -> int:
    return sum(bin(x ^ y).count("1") for x, y in zip(a, b, strict=True))


# --- hamming.top_k (R-6) ---


def test_equal_bits_rank_first() -> None:
    rows = [hamming.BitRow(ID[n], ID[n], bits(n)) for n in range(1, 8)]
    found = hamming.top_k(bits(3), rows, 3)
    assert found[0] == (rows[2], 0)
    assert len(found) == 3


def test_distances_match_a_slow_reference() -> None:
    query = bits(100)
    rows = [bits(n) for n in range(50)]
    assert list(hamming.distances(query, rows)) == [slow_distance(query, r) for r in rows]


def test_equal_distances_are_ordered_by_chunk_id() -> None:
    same = bits(7)
    rows = [hamming.BitRow(ID[n], ID[1], same) for n in (5, 2, 9, 1)]
    assert [row.chunk_id for row, _ in hamming.top_k(same, rows, 4)] == [ID[1], ID[2], ID[5], ID[9]]


def test_k_larger_than_the_rows_returns_all() -> None:
    rows = [hamming.BitRow(ID[n], ID[n], bits(n)) for n in range(1, 4)]
    assert len(hamming.top_k(bits(1), rows, 400)) == 3
    assert hamming.top_k(bits(1), [], 10) == []


def test_rows_of_another_width_are_refused() -> None:
    with pytest.raises(ValueError):
        hamming.distances(bits(1), [b"\x00" * 47])


# --- best_per_item (R-7) ---


def chunk(n: int, position: int = 0, origin: str = "TITLE") -> MatchedChunk:
    return MatchedChunk(ID[n], position, origin)


def test_an_item_scores_its_best_chunk() -> None:
    a, b = ID[10], ID[11]
    scored = [
        ScoredChunk(a, 0.4, chunk(1, 0)),
        ScoredChunk(a, 0.9, chunk(2, 1, "DESCRIPTION")),
        ScoredChunk(a, 0.1, chunk(3, 2, "DESCRIPTION")),
        ScoredChunk(b, 0.8, chunk(4, 0)),
    ]
    assert best_per_item(scored) == [
        RankedItem(a, 0.9, chunk(2, 1, "DESCRIPTION")),
        RankedItem(b, 0.8, chunk(4, 0)),
    ]


def test_equal_scores_are_ordered_by_item_id() -> None:
    scored = [ScoredChunk(ID[n], 0.5, chunk(n)) for n in (12, 10, 11)]
    assert [r.item_id for r in best_per_item(scored)] == [ID[10], ID[11], ID[12]]


def test_equal_chunk_scores_keep_the_lower_chunk_id() -> None:
    scored = [ScoredChunk(ID[10], 0.5, chunk(n)) for n in (3, 1, 2)]
    assert best_per_item(scored)[0].matched_chunk == chunk(1)


# --- fuse_rrf (R-13) ---


def test_rrf_sums_reciprocal_ranks() -> None:
    a, b, c = ID[10], ID[11], ID[12]
    keyword = [RankedItem(a, 3.0, None), RankedItem(b, 2.0, None), RankedItem(c, 1.0, None)]
    semantic = [RankedItem(c, 0.9, chunk(5)), RankedItem(a, 0.7, chunk(6))]
    fused = fuse_rrf([keyword, semantic], k=60)
    assert [r.item_id for r in fused] == [a, c, b]
    assert fused[0].score == pytest.approx(1 / 61 + 1 / 62)
    assert fused[1].score == pytest.approx(1 / 63 + 1 / 61)
    assert fused[2].score == pytest.approx(1 / 62)
    # The matched chunk comes from the list that has one.
    assert fused[0].matched_chunk == chunk(6)
    assert fused[1].matched_chunk == chunk(5)
    assert fused[2].matched_chunk is None


def test_rrf_with_one_empty_list_keeps_the_other_order() -> None:
    semantic = [RankedItem(ID[n], 1.0 - n / 100, chunk(n)) for n in (14, 10, 12)]
    assert [r.item_id for r in fuse_rrf([[], semantic])] == [ID[14], ID[10], ID[12]]
    assert fuse_rrf([[], []]) == []


def test_rrf_ties_are_ordered_by_item_id() -> None:
    first = [RankedItem(ID[12], 1.0, None)]
    second = [RankedItem(ID[10], 1.0, None)]
    assert [r.item_id for r in fuse_rrf([first, second])] == [ID[10], ID[12]]


# --- snippet.cut (R-7) ---


def test_short_text_is_unchanged() -> None:
    text = "word " * 23 + "end"
    assert len(text) <= 300
    assert snippet.cut(text) == text


def test_long_text_is_cut_at_the_last_space() -> None:
    text = " ".join(f"w{n:03d}" for n in range(80))  # 399 characters
    cut = snippet.cut(text)
    assert len(cut) <= 300
    assert cut.endswith("…")
    assert text.startswith(cut[:-1])
    assert text[len(cut) - 1] == " "  # it stopped before a space, not inside a word


def test_one_long_word_is_cut_hard() -> None:
    cut = snippet.cut("x" * 350)
    assert cut == "x" * 299 + "…"


# --- Search cursor (R-9, R-10) ---


def test_search_cursor_round_trips_and_holds_only_an_offset() -> None:
    cursor = browse_cursor.encode_search(25)
    assert cursor.startswith("s1.")
    assert browse_cursor.decode_search(cursor) == 25
    import base64

    body = cursor.removeprefix("s1.")
    assert base64.urlsafe_b64decode(body + "=" * (-len(body) % 4)) == b"25"


@pytest.mark.parametrize(
    "cursor",
    ["v1.MTIzfDAwMDAwMDAwLTAwMDAtMDAwMC0wMDAwLTAwMDAwMDAwMDAwMQ", "s1.LTE", "s1.!!", "garbage"],
)
def test_search_cursor_refuses_anything_else(cursor: str) -> None:
    with pytest.raises(ApiError) as caught:
        browse_cursor.decode_search(cursor)
    assert caught.value.status == 422


def test_list_cursor_refuses_a_search_cursor() -> None:
    with pytest.raises(ApiError):
        browse_cursor.decode(browse_cursor.encode_search(3))
