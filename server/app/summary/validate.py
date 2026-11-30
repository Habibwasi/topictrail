"""Server-side checks on every model output (BAC-17 R-10, R-12). Pure.

A failed check raises `InvalidOutput` with a fixed reason code. The reason never contains
any part of the output or the sources, so it can be logged (BAC-17 R-17).
"""

import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from . import limits


class InvalidOutput(ValueError):
    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class SourceCheck:
    """What the validator needs to know about one source of a call."""

    text: str  # as the model saw it, before escaping (prompt.source_text)
    is_video: bool
    description: str | None


@dataclass(frozen=True)
class Citation:
    ref: str
    at: str | None


@dataclass(frozen=True)
class Section:
    heading: str
    body: str
    detail: str
    sources: tuple[Citation, ...]


@dataclass(frozen=True)
class SegmentOutput:
    overview: str
    sections: tuple[Section, ...]


# --- Words and copied runs ---

_WORD = re.compile(r"\w+(?:['’]\w+)*", re.UNICODE)


def words(text: str) -> list[str]:
    return [w.casefold() for w in _WORD.findall(text)]


def word_count(text: str) -> int:
    return len(_WORD.findall(text))


def _ngrams(tokens: list[str], n: int) -> set[tuple[str, ...]]:
    return {tuple(tokens[i : i + n]) for i in range(len(tokens) - n + 1)}


def longest_copied_run(text: str, sources: Sequence[str]) -> int:
    """The longest run of consecutive words of `text` that also occurs in one source. Used by
    the evaluation script (BAC-17 validation §4)."""
    out = words(text)
    best = 0
    for source in sources:
        src = words(source)
        # Dynamic programming over common substrings of word lists.
        previous = [0] * (len(src) + 1)
        for a in out:
            current = [0] * (len(src) + 1)
            for j, b in enumerate(src, start=1):
                if a == b:
                    current[j] = previous[j - 1] + 1
                    best = max(best, current[j])
            previous = current
    return best


def _copies(texts: Sequence[str], sources: Sequence[str], n: int) -> bool:
    grams: set[tuple[str, ...]] = set()
    for source in sources:
        grams |= _ngrams(words(source), n)
    return any(_ngrams(words(t), n) & grams for t in texts)


# --- Links and addresses ---

_TLDS = (
    "com|org|net|edu|gov|mil|int|info|biz|io|co|ai|app|dev|me|tv|xyz|site|online|tech|"
    "dk|de|uk|eu|se|no|nl|fr|es|it|pl|fi|ch|at|be|ie|us|ca|au|ru|cn|jp|in|br|ly|gg|to|so"
)
_LINK_PATTERNS = (
    re.compile(r"(?i)\b(?:https?|hxxps?|ftp)\s*:\s*//"),
    re.compile(r"(?i)\bwww\s*\."),
    re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+"),
    re.compile(r"\]\s*\("),
    re.compile(r"(?i)[\[(]\s*(?:dot|at)\s*[\])]"),
    re.compile(r"(?<![\w.])[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:" + _TLDS + r")\b(?!\.\w)"),
    re.compile(r"(?<![\w.])[\w-]+\.[a-z]{2,}/"),
)


def has_link(text: str) -> bool:
    return any(p.search(text) for p in _LINK_PATTERNS)


# --- Timestamps ---

_AT = re.compile(r"^(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)$")


def at_seconds(at: str) -> int:
    match = _AT.match(at)
    if match is None:
        raise InvalidOutput("timestamp")
    hours, minutes, seconds = match.groups()
    return int(hours or 0) * 3600 + int(minutes) * 60 + int(seconds)


def _at_allowed(at: str, source: SourceCheck) -> bool:
    if not source.is_video or not source.description or _AT.match(at) is None:
        return False
    return any(
        line.lstrip().startswith(at)
        and (len(line.lstrip()) == len(at) or not line.lstrip()[len(at)].isdigit())
        for line in source.description.splitlines()
    )


# --- The checks ---


def _load(raw: str) -> dict:
    try:
        value = json.loads(raw)
    except (TypeError, ValueError):
        raise InvalidOutput("json") from None
    if not isinstance(value, dict):
        raise InvalidOutput("schema")
    return value


def _string(value: object) -> str:
    if not isinstance(value, str) or not value.strip():
        raise InvalidOutput("schema")
    return value


def _check_text(field: str, limit: int) -> None:
    if word_count(field) > limit:
        raise InvalidOutput("words")
    if has_link(field):
        raise InvalidOutput("link")


def check_segment(
    raw: str,
    sources: Mapping[str, SourceCheck],
    *,
    min_sections: int,
    max_sections: int,
) -> SegmentOutput:
    """Validate one segment call's output against the sources of that call (BAC-17 R-12)."""
    value = _load(raw)
    if set(value) != {"overview", "sections"} or not isinstance(value["sections"], list):
        raise InvalidOutput("schema")
    overview = _string(value["overview"])
    if not min_sections <= len(value["sections"]) <= max_sections:
        raise InvalidOutput("section_count")
    sections: list[Section] = []
    for entry in value["sections"]:
        if not isinstance(entry, dict) or set(entry) != {"heading", "body", "detail", "sources"}:
            raise InvalidOutput("schema")
        heading, body, detail = (_string(entry[k]) for k in ("heading", "body", "detail"))
        cited = entry["sources"]
        if not isinstance(cited, list) or not cited:
            raise InvalidOutput("no_citation")
        citations: list[Citation] = []
        for c in cited:
            if not isinstance(c, dict) or not set(c) <= {"ref", "at"} or "ref" not in c:
                raise InvalidOutput("schema")
            ref, at = c["ref"], c.get("at")
            if not isinstance(ref, str) or ref not in sources:
                raise InvalidOutput("unknown_ref")
            if at is not None and (not isinstance(at, str) or not _at_allowed(at, sources[ref])):
                raise InvalidOutput("timestamp")
            citations.append(Citation(ref, at))
        _check_text(heading, limits.HEADING_WORDS)
        _check_text(body, limits.BODY_WORDS)
        _check_text(detail, limits.DETAIL_WORDS)
        sections.append(Section(heading, body, detail, tuple(citations)))
    _check_text(overview, limits.OVERVIEW_WORDS)
    texts = [overview] + [t for s in sections for t in (s.heading, s.body, s.detail)]
    if _copies(texts, [s.text for s in sources.values()], limits.COPIED_RUN_WORDS):
        raise InvalidOutput("copied")
    return SegmentOutput(overview, tuple(sections))


def check_overview(raw: str, sources: Sequence[str]) -> str:
    """The final overview call: schema, word limit, links and copied runs; no citations."""
    value = _load(raw)
    if set(value) != {"overview"}:
        raise InvalidOutput("schema")
    overview = _string(value["overview"])
    _check_text(overview, limits.OVERVIEW_WORDS)
    if _copies([overview], sources, limits.COPIED_RUN_WORDS):
        raise InvalidOutput("copied")
    return overview
