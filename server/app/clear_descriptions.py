"""Clear the wrong YouTube descriptions of confirmed items (BAC-97 R-6 to R-8).

Before the BAC-97 fix, the extension could save a video with the description of the video
watched before it. The server never overwrites a stored description, so this one-off job
clears it, for exactly the items the owner confirmed. `TOPICTRAIL_REPAIR_ITEMS` holds
`{"userId": "…", "itemIds": ["…"]}`; it comes from a temporary secret, because job arguments
end up in the cloud's audit log (R-8). Without `--apply` it only counts.

    python -m app.clear_descriptions [--apply]

In one transaction, under the user's topic lock, it clears the descriptions and deletes the
items' chunks, which were made from the wrong text. Their topics become stale, lose their
name and lose their summary, as after a delete (`derived.mark_stale`): all three may hold the
wrong text. Title, URL, capture times, score and events stay. The hourly sweep then embeds the
items again (it looks for items without chunks), and each embedding queues the regroup, so the
job needs no key and no queue.

It changes nothing unless every ID is a YouTube item of that user. It prints counts only.
"""

import json
import os
import sys
from dataclasses import dataclass
from uuid import UUID

import psycopg

from .repo import topics
from .services import derived

ITEMS_VARIABLE = "TOPICTRAIL_REPAIR_ITEMS"


class RepairError(Exception):
    """The job can't run. The message never holds an ID or a stored value."""


@dataclass(frozen=True)
class Result:
    items: int
    with_description: int
    topics: int


def parse(value: str) -> tuple[UUID, list[UUID]]:
    try:
        data = json.loads(value)
        user_id = UUID(data["userId"])
        if not isinstance(data["itemIds"], list):
            raise TypeError
        item_ids = sorted({UUID(item_id) for item_id in data["itemIds"]})
    except (ValueError, KeyError, TypeError, AttributeError):
        raise RepairError(f"{ITEMS_VARIABLE} is not valid") from None
    if not item_ids:
        raise RepairError(f"{ITEMS_VARIABLE} names no items")
    return user_id, item_ids


def clear(conn: psycopg.Connection, user_id: UUID, item_ids: list[UUID], *, apply: bool) -> Result:
    """Count the items that still have a description and, with `apply`, clear them."""
    with conn.transaction():
        topics.lock_user(conn, user_id)  # before any item row, as deletes do (BAC-57 R-21)
        rows = conn.execute(
            "SELECT id, description IS NOT NULL FROM content_items "
            "WHERE user_id = %s AND id = ANY(%s) AND platform = 'YOUTUBE' "
            "ORDER BY id FOR UPDATE",
            (user_id, item_ids),
        ).fetchall()
        if len(rows) != len(item_ids):
            raise RepairError(
                f"{len(item_ids) - len(rows)} of {len(item_ids)} items are not YouTube items "
                "of this user; nothing was changed"
            )
        # An item cleared by an earlier run is left alone, so a second run changes nothing.
        wrong = [item_id for item_id, has_description in rows if has_description]
        topic_of_item = derived.topics_of_items(conn, user_id)
        affected = {topic_of_item[i] for i in wrong if i in topic_of_item}
        if apply and wrong:
            conn.execute(
                "UPDATE content_items SET description = NULL WHERE user_id = %s AND id = ANY(%s)",
                (user_id, wrong),
            )
            conn.execute(
                "DELETE FROM content_chunks WHERE user_id = %s AND content_item_id = ANY(%s)",
                (user_id, wrong),
            )
            derived.mark_stale(conn, user_id, wrong, topic_of_item)
    return Result(len(item_ids), len(wrong), len(affected))


def main(argv: list[str] | None = None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if args not in ([], ["--apply"]):
        print("usage: python -m app.clear_descriptions [--apply]", file=sys.stderr)
        return 2
    url, value = os.environ.get("DATABASE_URL"), os.environ.get(ITEMS_VARIABLE)
    if not url or not value:
        print(f"DATABASE_URL and {ITEMS_VARIABLE} must be set", file=sys.stderr)
        return 2
    apply = bool(args)
    try:
        user_id, item_ids = parse(value)
        with psycopg.connect(url, autocommit=True) as conn:
            result = clear(conn, user_id, item_ids, apply=apply)
    except RepairError as exc:
        print(exc, file=sys.stderr)
        return 1
    print(
        f"items={result.items} with_description={result.with_description} "
        f"topics={result.topics} cleared={result.with_description if apply else 0}"
        + ("" if apply else " (dry run)")
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
