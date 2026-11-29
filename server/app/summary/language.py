"""Output language of a topic (BAC-58 R-5.3, answering BAC-17 open question 7). Pure.

Each item votes Danish if it holds more Danish-only than English-only stop words (the
BAC-57 lists), English if the other way round, and doesn't vote on a tie. The topic is
Danish if more items vote Danish than English; otherwise English.
"""

import re
from collections.abc import Iterable

from ..topics.naming import DANISH, ENGLISH

_DANISH_ONLY = DANISH - ENGLISH
_ENGLISH_ONLY = ENGLISH - DANISH
_WORD = re.compile(r"[^\W\d_]+", re.UNICODE)


def item_vote(text: str) -> str | None:
    words = [w.lower() for w in _WORD.findall(text)]
    da = sum(w in _DANISH_ONLY for w in words)
    en = sum(w in _ENGLISH_ONLY for w in words)
    if da > en:
        return "da"
    if en > da:
        return "en"
    return None


def topic_language(texts: Iterable[str]) -> str:
    votes = [item_vote(t) for t in texts]
    return "da" if votes.count("da") > votes.count("en") else "en"
