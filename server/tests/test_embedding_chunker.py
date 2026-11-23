"""Chunking rules (BAC-45 R-3, R-4, R-5) with a whitespace tokenizer standing in for the model's."""

import re

import pytest

from app.embedding.chunker import CHUNKER_VERSION, Chunk, chunk_item


def spans(text: str) -> list[tuple[int, int]]:
    return [m.span() for m in re.finditer(r"\S+", text)]


def words(n: int, start: int = 0) -> str:
    return " ".join(f"w{i}" for i in range(start, start + n))


def chunks(title, description, **kw):
    return chunk_item(title, description, spans, **kw)


def test_title_only_is_one_clean_title_chunk():
    assert chunks("  Rust   ownership \n explained ", None) == [
        Chunk(0, "TITLE", "Rust ownership explained")
    ]


@pytest.mark.parametrize("description", [None, "", "   \n\t "])
def test_empty_description_gives_no_description_chunk(description):
    assert [c.origin for c in chunks("Title", description)] == ["TITLE"]


def test_title_and_short_description():
    result = chunks("Title", words(100))
    assert [(c.position, c.origin) for c in result] == [(0, "TITLE"), (1, "DESCRIPTION")]
    assert result[1].text == words(100)


def test_long_description_is_split_into_overlapping_windows():
    result = chunks("Title", words(600), size=256, overlap=32)[1:]
    assert [c.position for c in result] == [1, 2, 3]
    windows = [c.text.split() for c in result]
    assert all(len(w) <= 256 for w in windows)
    for first, second in zip(windows, windows[1:], strict=False):
        assert second[:32] == first[-32:]
    assert windows[0][0] == "w0" and windows[-1][-1] == "w599"


def test_window_ends_at_the_last_sentence_end_in_its_second_half():
    text = words(200) + ". " + words(200, start=200)
    first = chunks("Title", text, size=256, overlap=32)[1]
    assert first.text.endswith("w199.")
    assert len(first.text.split()) == 200


def test_sentence_end_in_the_first_half_is_ignored():
    text = words(50) + ". " + words(400, start=50)
    first = chunks("Title", text, size=256, overlap=32)[1]
    assert len(first.text.split()) == 256


def test_long_title_is_cut_to_the_title_limit():
    title = chunks(words(700), None, title_max=512)[0]
    assert len(title.text.split()) == 512


def test_whitespace_runs_are_collapsed_in_descriptions():
    result = chunks("T", "one\n\n two\t\tthree")
    assert result[1].text == "one two three"


def test_chunking_is_deterministic():
    text = words(900)
    assert chunks("Title", text) == chunks("Title", text)
    assert CHUNKER_VERSION == "chunker-2"


def test_overlap_must_be_smaller_than_the_window():
    with pytest.raises(ValueError):
        chunks("Title", words(10), size=32, overlap=32)


def test_empty_title_is_refused():
    with pytest.raises(ValueError):
        chunks("   ", "text")


def sentencepiece_spans(text: str) -> list[tuple[int, int]]:
    """Like e5's tokenizer: each word is two pieces, and the space belongs to the next one."""
    out = []
    for m in re.finditer(r"\s?\S+", text):
        s, e = m.span()
        mid = (s + e + 1) // 2
        out += [(s, mid), (mid, e)] if e - s > 2 else [(s, e)]
    return out


def test_word_boundary_with_sentencepiece_style_spans():
    text = " ".join(["abcdef"] * 300)  # 600 pieces, no sentence ends
    result = chunk_item("T", text, sentencepiece_spans, size=255, overlap=31)[1:]
    for chunk in result:
        assert chunk.text == chunk.text.strip()
        assert all(word == "abcdef" for word in chunk.text.split()), "a word was cut"


def test_overlap_never_starts_inside_a_word_longer_than_the_overlap():
    """PR #48 review: one token per character, the space belongs to the next token."""

    def char_spans(text: str) -> list[tuple[int, int]]:
        return [m.span() for m in re.finditer(r"\s?\S", text)]

    text = "ab " + "x" * 60 + " cdefghij"  # 70 tokens; the 60-letter word fills the overlap
    result = chunk_item("T", text, char_spans, size=64, overlap=32)[1:]
    assert [c.text for c in result] == ["ab " + "x" * 60, "cdefghij"]
