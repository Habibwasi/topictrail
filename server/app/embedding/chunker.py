"""Split an item's title and description into chunks (BAC-45 R-3, R-4, R-5).

Pure: lengths are measured in model tokens through `token_spans`, which returns the
character span of each token of a text (without special tokens). Tests pass a whitespace
tokenizer; the job passes the model's tokenizer (`app.embedding.model`).
"""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

# Part of `embedding_model_version`: changing the rules below re-embeds through the sweep.
CHUNKER_VERSION = "chunker-2"  # 2: untruncated spans, overlap never splits a word
WINDOW_TOKENS = 256  # proposed (R-4); BAC-56's recall measurement may revise it
OVERLAP_TOKENS = 32
TITLE_MAX_TOKENS = 500  # the model takes 512 including its prefix and special tokens

Origin = Literal["TITLE", "DESCRIPTION"]
TokenSpans = Callable[[str], list[tuple[int, int]]]


@dataclass(frozen=True)
class Chunk:
    position: int
    origin: Origin
    text: str


def clean(text: str | None) -> str:
    return " ".join((text or "").split())


def chunk_item(
    title: str,
    description: str | None,
    token_spans: TokenSpans,
    *,
    size: int = WINDOW_TOKENS,
    overlap: int = OVERLAP_TOKENS,
    title_max: int = TITLE_MAX_TOKENS,
) -> list[Chunk]:
    if not 0 <= overlap < size:
        raise ValueError("overlap must be at least 0 and smaller than the window")
    title_text = clean(title)
    if not title_text:
        raise ValueError("an item always has a title")
    title_spans = token_spans(title_text)
    if len(title_spans) > title_max:
        title_text = title_text[: title_spans[title_max - 1][1]].strip()
    result = [Chunk(0, "TITLE", title_text)]
    for window in split(clean(description), token_spans, size, overlap):
        result.append(Chunk(len(result), "DESCRIPTION", window))
    return result


def split(text: str, token_spans: TokenSpans, size: int, overlap: int) -> list[str]:
    """Windows of at most `size` tokens; each starts at most `overlap` tokens before the last
    ended, at the first word start there (no overlap when a single word fills it).

    A window that isn't the last ends after the last sentence end (., !, ?) in its second
    half when there is one, otherwise at the last token followed by a space (a word
    boundary), otherwise after `size` tokens.
    """
    if not text:
        return []
    spans = token_spans(text)
    windows: list[str] = []
    start = 0
    while start < len(spans):
        end = min(start + size, len(spans))  # exclusive token index
        if end < len(spans):
            end = _boundary(text, spans, start, end)
        windows.append(text[spans[start][0] : spans[end - 1][1]].strip())
        if end >= len(spans):
            break
        nxt = max(end - overlap, start + 1)
        while nxt < end and not _space_after(text, spans, nxt - 1):
            nxt += 1  # start the overlap at a word; no overlap if no word start fits
        start = nxt
    return windows


def _boundary(text: str, spans: list[tuple[int, int]], start: int, end: int) -> int:
    half = start + (end - start) // 2
    for i in range(end - 1, half - 1, -1):
        if text[spans[i][1] - 1] in ".!?":
            return i + 1
    for i in range(end - 1, half - 1, -1):
        if _space_after(text, spans, i):
            return i + 1
    return end


def _space_after(text: str, spans: list[tuple[int, int]], i: int) -> bool:
    # Whitespace tokenizers leave a gap between tokens; SentencePiece (e5) instead puts the
    # space at the start of the next token ("▁owner" spans " owner").
    next_start = spans[i + 1][0]
    return next_start > spans[i][1] or text[next_start].isspace()
