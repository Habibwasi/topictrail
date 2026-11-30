"""A deterministic valid model output, for the fake model and the mock endpoint (BAC-58 R-21,
R-22). Pure.

It reads only what the server put into the request: the `S` labels from the user message and
the section limits from the system message. The text it writes is fixed and generic, so it
never copies a source and never contains a link.
"""

import json
import re

_LABEL = re.compile(r'<source id="(S\d+)">')
_LIMITS = re.compile(r"groups related ideas into (\d+) to (\d+) sections")
_OVERVIEW_ONLY = 'Return only JSON with one field, "overview"'

OVERVIEW = "Mock overview of the saved material. Open the sources for the full content."
BODY = "Mock preview of this group of ideas, written for testing."
DETAIL = (
    "Mock detail for this group of ideas. It is written for testing the pipeline and says "
    "nothing about the sources themselves."
)


def is_overview_request(system: str) -> bool:
    return _OVERVIEW_ONLY in system


def build(system: str, user: str) -> str:
    if is_overview_request(system):
        return json.dumps({"overview": OVERVIEW})
    labels = _LABEL.findall(user)
    found = _LIMITS.search(system)
    least = int(found.group(1)) if found else 1
    count = max(1, min(least, len(labels))) if labels else 1
    count = max(count, least)
    sections = []
    for n in range(count):
        cited = labels[n::count] or labels[:1]
        sections.append(
            {
                "heading": f"Mock section {n + 1}",
                "body": BODY,
                "detail": DETAIL,
                "sources": [{"ref": ref, "at": None} for ref in cited],
            }
        )
    return json.dumps({"overview": OVERVIEW, "sections": sections})
