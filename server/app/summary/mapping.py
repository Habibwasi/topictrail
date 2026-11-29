"""From validated output to storage and to the API (BAC-17 R-13, R-14; BAC-58 R-10, R-15). Pure.

Stored `sections` JSON (encrypted; BAC-17 plan §4):
    {"omittedItemCount": n, "sections": [{"heading", "body", "detail",
        "sources": [{"contentItemId", "sourceTimestampSec"}]}]}
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from .prompt import PROMPT_VERSION
from .validate import Section, at_seconds


@dataclass(frozen=True)
class CitedSource:
    """One `summary_sources` row: a distinct cited item, in `S` order."""

    item_id: UUID
    position: int
    timestamp_sec: float | None


@dataclass(frozen=True)
class SourceLink:
    item_id: UUID
    title: str
    source_url: str
    timestamp_sec: float | None


def model_version(model: str) -> str:
    """`<model id>@<revision>+p<PROMPT_VERSION>` (the model setting carries the revision)."""
    return f"{model}+p{PROMPT_VERSION}"


def _label_number(label: str) -> int:
    return int(label[1:])


def to_stored(sections: Sequence[Section], label_map: Mapping[str, UUID], omitted: int) -> dict:
    return {
        "omittedItemCount": omitted,
        "sections": [
            {
                "heading": s.heading,
                "body": s.body,
                "detail": s.detail,
                "sources": [
                    {
                        "contentItemId": str(label_map[c.ref]),
                        "sourceTimestampSec": None if c.at is None else at_seconds(c.at),
                    }
                    for c in s.sources
                ],
            }
            for s in sections
        ],
    }


def cited_sources(sections: Sequence[Section], label_map: Mapping[str, UUID]) -> list[CitedSource]:
    """The distinct cited items in `S` order, each with its first cited timestamp."""
    first_at: dict[str, float | None] = {}
    for section in sections:
        for c in section.sources:
            if first_at.get(c.ref) is None:
                first_at[c.ref] = None if c.at is None else float(at_seconds(c.at))
    ordered = sorted(first_at, key=_label_number)
    return [CitedSource(label_map[ref], n, first_at[ref]) for n, ref in enumerate(ordered)]


def _section_ids(section: Mapping) -> list[str]:
    seen: list[str] = []
    for s in section["sources"]:
        if s["contentItemId"] not in seen:
            seen.append(s["contentItemId"])
    return seen


def api_summary(
    topic_id: UUID,
    overview: str,
    stored: Mapping,
    sources: Sequence[SourceLink],
    *,
    generated_at: datetime,
    model_version: str,
    is_stale: bool,
    expand: bool = False,
    with_detail: bool = False,
) -> dict:
    """The contract's `Summary`. `expand` puts each section's detail in `body` (BAC-17 R-14);
    `with_detail` adds `detail` beside `body`, for the export (BAC-58 R-15)."""
    sections = []
    for s in stored["sections"]:
        out = {
            "heading": s["heading"],
            "body": s["detail"] if expand else s["body"],
            "sourceIds": _section_ids(s),
        }
        if with_detail:
            out["detail"] = s["detail"]
        sections.append(out)
    return {
        "topicId": str(topic_id),
        "overview": overview,
        "sections": sections,
        "sources": [
            {
                "contentItemId": str(link.item_id),
                "title": link.title,
                "sourceUrl": link.source_url,
                "sourceTimestampSec": link.timestamp_sec,
            }
            for link in sources
        ],
        "omittedItemCount": stored["omittedItemCount"],
        "generatedAt": generated_at.astimezone(UTC).isoformat().replace("+00:00", "Z"),
        "modelVersion": model_version,
        "isStale": is_stale,
    }
