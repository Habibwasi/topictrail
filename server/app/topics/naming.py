"""Topic names from keywords (R-10). Pure; no language model, so no text leaves the server.

c-TF-IDF as in BERTopic (Grootendorst 2022): all members' text of one topic is one document;
a term's weight in topic c is tf(t, c) · log(1 + A / f(t)), where A is the average number of
terms per topic and f(t) the term's frequency over all topics. The same naming runs for both
algorithms, so names don't favour one.
"""

import math
import re
from collections import Counter
from collections.abc import Sequence

from .version import NAME_MAX, NAME_TERMS

SEPARATOR = " · "

ENGLISH = frozenset(
    """a about above after again against all also am an and any are as at be because been
    before being below best between both but by can could did do does doing down during each
    even every few for from further get gets getting got had has have having he her here hers
    herself him himself his how however i if in into is it its itself just know let like
    made make makes making many may me more most much must my myself new no nor not now of
    off on once one only or other our ours ourselves out over own part really same says see
    she should since so some still such take than that the their theirs them themselves then
    there these they this those through thus to too two under until up upon us use used
    using very via video videos want was way ways we well were what when where whether which
    while who whom why will with within without would yet you your yours yourself
    yourselves""".split()
)
DANISH = frozenset(
    """af alle alt andre at bare blev blive bliver da de dem den denne der deres det dette dig
    din dine disse dit du efter eller en end er et for fordi fra få får godt gør han hans har
    have hende hendes her hele hos hun hvad hvem hver hvilke hvis hvor hvordan hvorfor i ikke
    ind jeg jer jo kan kun kunne lidt man mange med meget men mere mig min mine mit mod måske
    ned noget nogle nok nu når og også om op os over på sig sin sine sit skal skulle som så
    sådan til ud uden under var ved vi vil ville vores være været""".split()
)
STOP_WORDS = ENGLISH | DANISH

_WORD = re.compile(r"[^\W\d_]+(?:['’][^\W\d_]+)?", re.UNICODE)  # letters only: no numbers


def terms(text: str) -> list[str]:
    """Lowercase words of 3+ letters that aren't stop words, plus two-word phrases of
    neighbouring kept words."""
    words = [w.lower() for w in _WORD.findall(text)]
    kept: list[str | None] = [w if len(w) >= 3 and w not in STOP_WORDS else None for w in words]
    unigrams = [w for w in kept if w is not None]
    bigrams = [
        f"{a} {b}" for a, b in zip(kept, kept[1:], strict=False) if a is not None and b is not None
    ]
    return unigrams + bigrams


def name_all(topic_docs: Sequence[Sequence[str]]) -> list[str]:
    """One name per topic, from the texts of its members."""
    counts = [Counter(t for doc in docs for t in terms(doc)) for docs in topic_docs]
    if not counts:
        return []
    totals: Counter[str] = Counter()
    for c in counts:
        totals.update(c)
    average = sum(totals.values()) / len(counts) if totals else 0.0
    return [_name(c, totals, average) for c in counts]


def _name(counts: Counter[str], totals: Counter[str], average: float) -> str:
    weighted = sorted(
        ((tf * math.log(1 + average / totals[t]), t) for t, tf in counts.items()),
        key=lambda pair: (-pair[0], pair[1]),
    )
    chosen: list[str] = []
    for _, term in weighted:
        words = set(term.split())
        # Skip a term already covered by a chosen one ("rust" after "rust borrow"), and a
        # phrase whose words were both chosen already.
        if any(words <= set(other.split()) for other in chosen):
            continue
        if " " in term and words <= {w for other in chosen for w in other.split()}:
            continue
        chosen = [o for o in chosen if not set(o.split()) < words] + [term]
        if len(chosen) == NAME_TERMS:
            break
    name = ""
    for term in chosen:
        candidate = term if not name else name + SEPARATOR + term
        if len(candidate) > NAME_MAX:
            break
        name = candidate
    return name or "untitled"
