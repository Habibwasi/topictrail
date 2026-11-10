"""Per-item upload rules (R-15, R-19). Plain functions: no database, no HTTP."""

from collections.abc import Iterable

from .urls import is_excluded

STALE_GENERATION = "STALE_GENERATION"
CONTENT_TYPE_NOT_ALLOWED = "CONTENT_TYPE_NOT_ALLOWED"
SITE_EXCLUDED = "SITE_EXCLUDED"

# Which metric gives an item's engagementScore (Decision 3; ARTICLE proposed until BAC-9).
_SCORE_METRIC = {"VIDEO": "WATCH_RATIO", "ARTICLE": "SCROLL_DEPTH"}


def rejection_reason(
    *,
    item_generation: int,
    content_type: str,
    normalized_url: str,
    server_generation: int,
    allowed_types: Iterable[str],
    excluded_sites: list[str] | tuple[str, ...],
) -> str | None:
    """The first failing check, in the order of R-15, or None if the item may be stored.

    A generation *newer* than the server's is a malformed request, not a rejection; the
    caller turns it into a 422 before calling this.
    """
    if item_generation < server_generation:
        return STALE_GENERATION
    if content_type not in set(allowed_types):
        return CONTENT_TYPE_NOT_ALLOWED
    if is_excluded(normalized_url, excluded_sites):
        return SITE_EXCLUDED
    return None


def engagement_score(content_type: str, events: Iterable[tuple[str, float]]) -> float:
    """Best value of the item's score metric over `(metric, observedValue)` pairs, else 0."""
    metric = _SCORE_METRIC[content_type]
    return max((value for name, value in events if name == metric), default=0.0)
