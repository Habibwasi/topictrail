"""`matchedChunk.snippet`: the chunk text, at most 300 characters (R-7). Pure."""

LIMIT = 300
ELLIPSIS = "…"


def cut(text: str, limit: int = LIMIT) -> str:
    """`text` unchanged if it fits; otherwise cut at the last space that leaves room for "…".

    A text without such a space (one long word) is cut hard. The result is at most `limit`
    characters, the "…" included. Chunk text is already whitespace-clean (BAC-45 R-3).
    """
    if len(text) <= limit:
        return text
    room = limit - len(ELLIPSIS)
    space = text.rfind(" ", 0, room + 1)
    kept = text[:space].rstrip() if space > 0 else ""
    return (kept or text[:room]) + ELLIPSIS
