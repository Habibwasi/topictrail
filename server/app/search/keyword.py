"""Keyword search: terms and BM25 over title and description (BAC-55 R-3 to R-6). Pure.

The same `terms` runs over the query and the items, so matching is symmetric. Per item only
the weighted counts of the query's terms and the weighted length are kept (`Doc`); the
decrypted text is dropped as soon as it is counted (R-4, R-20).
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


def terms(text: str | None) -> list[str]:
    """The terms of `text`, in order: folded (R-3), split on every non-alphanumeric character,
    one-character terms dropped unless they are digits. No stop words, no stemming."""
    if not text:
        return []
    return [t for t in _WORD.findall(_fold(text)) if len(t) > 1 or t.isdigit()]


@dataclass(frozen=True)
class Doc:
    """What BM25 needs of one item: weighted counts of the query terms it holds, and its
    weighted length (R-4). No text."""

    item_id: UUID
    counts: dict[str, int]
    length: int


def make_doc(
    item_id: UUID, query_terms: Collection[str], title: str, description: str | None
) -> Doc:
    """Count the query terms in the item: title terms with weight `TITLE_WEIGHT`, description
    terms with weight 1; the length is weighted the same way (R-4)."""
    counts: dict[str, int] = {}
    length = 0
    for weight, text in ((TITLE_WEIGHT, title), (1, description)):
        found = terms(text)
        length += weight * len(found)
        for term in found:
            if term in query_terms:
                counts[term] = counts.get(term, 0) + weight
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
