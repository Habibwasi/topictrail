"""Keyword search: terms and BM25 over title and description (BAC-55 R-3 to R-6). Pure.

The same `terms` runs over the query and the items, so matching is symmetric. Per item only
the weighted counts of the query's terms and the weighted length are kept (`Doc`); the
decrypted text is dropped as soon as it is counted (R-4, R-20). Another form of a query
word (`stories` for `story`) counts half (BAC-99), and a query word inside a longer word
(`wasi` in `habibwasi`) a quarter (BAC-100).
"""

import functools
import math
import re
import unicodedata
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass
from uuid import UUID

from .rank import RankedItem, ordered

K1 = 1.2  # proposed (Decision 2)
B = 0.75  # proposed (Decision 2)
TITLE_WEIGHT = 2  # a title term counts twice (R-4, BM25F-simple)
# BAC-99: word forms. Two terms of at least `FORM_MIN` letters are forms of one word when one
# starts with the other's stem: the term less its last two letters, never shorter than
# `FORM_MIN`, and their lengths differ by at most `FORM_MAX_EXTRA`. Such a match counts
# `FORM_WEIGHT` of an exact one, so exact matches rank first.
FORM_MIN = 4
FORM_MAX_EXTRA = 3
FORM_WEIGHT = 0.5
# BAC-100: part words. A query term of at least `PART_MIN` letters that occurs inside a longer
# item term, and is not a form of it, counts `PART_WEIGHT` of an exact match: below a form, so
# exact matches and forms rank first.
PART_MIN = 4
PART_WEIGHT = 0.25

_WORD = re.compile(r"[^\W_]+")  # runs of characters for which str.isalnum() is true


@functools.cache
def _marks() -> dict[int, None]:
    """`str.translate` table that deletes every combining mark (category `Mn`, about 2 000
    code points). Built once per process on the first non-ASCII text, from Unicode data only,
    so it holds nothing from any user's items or queries and never grows (R-5)."""
    return {code: None for code in range(0x110000) if unicodedata.category(chr(code)) == "Mn"}


def _fold(text: str) -> str:
    """NFKC and casefold, then combining marks dropped: `café` → `cafe`, `Å` → `a`; `æ`, `ø`
    have no decomposition and stay (R-3). ASCII text has nothing to decompose."""
    folded = unicodedata.normalize("NFKC", text).casefold()
    if folded.isascii():
        return folded
    stripped = unicodedata.normalize("NFD", folded).translate(_marks())
    return unicodedata.normalize("NFC", stripped)


def _split(folded: str) -> list[str]:
    return [t for t in _WORD.findall(folded) if len(t) > 1 or t.isdigit()]


def terms(text: str | None) -> list[str]:
    """The terms of `text`, in order: folded (R-3), split on every non-alphanumeric character,
    one-character terms dropped unless they are digits. No stop words, no stemming."""
    if not text:
        return []
    return _split(_fold(text))


def _stem(term: str) -> str:
    return term[: max(FORM_MIN, len(term) - 2)]


def same_word(a: str, b: str) -> bool:
    """Whether two different terms are forms of one word (BAC-99 R-1): `stories` and `story`,
    `animation` and `animate`, `vindmøller` and `vindmølle`. Language-neutral, so it holds for
    any language whose words change at the end; terms with a digit or under `FORM_MIN`
    letters match exactly only."""
    if a == b or min(len(a), len(b)) < FORM_MIN or abs(len(a) - len(b)) > FORM_MAX_EXTRA:
        return False
    if not (a.isalpha() and b.isalpha()):
        return False
    return a.startswith(_stem(b)) or b.startswith(_stem(a))


def part_of(query_term: str, term: str) -> bool:
    """Whether `query_term` occurs inside the longer `term` (BAC-100 R-1): `wasi` in
    `habibwasi`, `vindmølle` in `havvindmølleparker`. Query terms with a digit or under
    `PART_MIN` letters never do."""
    return (
        len(query_term) >= PART_MIN
        and len(term) > len(query_term)
        and query_term.isalpha()
        and query_term in term
    )


@dataclass(frozen=True)
class Doc:
    """What BM25 needs of one item: weighted counts of the query terms it holds, and its
    weighted length (R-4). No text."""

    item_id: UUID
    counts: dict[str, float]
    length: int


def make_doc(
    item_id: UUID, query_terms: Collection[str], title: str, description: str | None
) -> Doc:
    """Count the query terms in the item: title terms with weight `TITLE_WEIGHT`, description
    terms with weight 1; the length is weighted the same way (R-4). Another form of a query
    term counts `FORM_WEIGHT` of that (BAC-99 R-2); a query term inside a longer term counts
    `PART_WEIGHT` (BAC-100 R-2). An item term that matches exactly or as a form is not also
    counted as a part word; one term can hold several part words."""
    counts: dict[str, float] = {}
    length = 0
    # Forms of one word share their first `FORM_MIN` letters, so most terms skip the check.
    heads = {q[:FORM_MIN] for q in query_terms if len(q) >= FORM_MIN}
    parts = [q for q in query_terms if len(q) >= PART_MIN and q.isalpha()]
    for weight, text in ((TITLE_WEIGHT, title), (1, description)):
        folded = _fold(text) if text else ""
        found = _split(folded)
        length += weight * len(found)
        # A query term that isn't in the field's text can't be inside one of its terms.
        inside = [q for q in parts if q in folded]
        for term in found:
            if term in query_terms:
                counts[term] = counts.get(term, 0) + weight
                continue
            if term[:FORM_MIN] in heads:
                forms = [q for q in query_terms if same_word(term, q)]
                for query_term in forms:
                    counts[query_term] = counts.get(query_term, 0) + weight * FORM_WEIGHT
                if forms:
                    continue
            if inside:
                for query_term in inside:
                    if part_of(query_term, term):
                        counts[query_term] = counts.get(query_term, 0) + weight * PART_WEIGHT
    return Doc(item_id, counts, length)


def bm25(
    query_terms: Iterable[str],
    docs: Sequence[Doc],
    *,
    k1: float = K1,
    b: float = B,
    depth: int | None = None,
) -> list[RankedItem]:
    """Rank `docs` by BM25 for the unique `query_terms` (R-4 to R-6).

    Document frequency, item count and average length come from `docs` alone, the request's
    candidates (R-5). IDF is `ln(1 + (N − df + 0.5) / (df + 0.5))`, never negative. Items with
    no query term are left out; scores are rounded to 6 decimals, then ordered highest first,
    ties by item ID. `depth` cuts the list.
    """
    unique = list(dict.fromkeys(query_terms))
    if not unique or not docs:
        return []
    n = len(docs)
    average = sum(d.length for d in docs) / n
    df = {t: sum(1 for d in docs if t in d.counts) for t in unique}
    idf = {t: math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5)) for t in unique if df[t]}
    ranked = []
    for doc in docs:
        if not doc.counts:
            continue
        norm = k1 * (1 - b + b * doc.length / average) if average > 0 else k1
        score = sum(
            idf[t] * tf * (k1 + 1) / (tf + norm) for t in unique if (tf := doc.counts.get(t, 0)) > 0
        )
        if score > 0:
            ranked.append(RankedItem(doc.item_id, round(score, 6), None))
    result = ordered(ranked)
    return result if depth is None else result[:depth]
