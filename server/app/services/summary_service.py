"""`Summarizer.summarize(topicId)` and `Summarizer.expand(summary)` from the class diagram,
on the API side (BAC-58 R-7, R-10, R-15).

The model is never called here: `request` sets the marker and queues a job, `get` and
`expand` read the stored tiers (BAC-17 R-14). Text is decrypted with one `UserCipher` per
request. A row that fails to decrypt fails the request and logs only its ID.
"""

import json
import logging
from collections.abc import Callable
from uuid import UUID

import psycopg

from ..crypto import DecryptionError, UserCipher
from ..jobs.queue import JobQueue
from ..problems import ApiError
from ..repo import summaries
from ..summary import mapping
from ..summary.limits import SUMMARY_REQUEST_TIMEOUT

log = logging.getLogger("topictrail.summaries")

TABLE = "summaries"
ITEMS = "content_items"


def request(conn: psycopg.Connection, queue: JobQueue, user_id: UUID, topic_id: UUID) -> None:
    """R-7: queue one job unless one is pending; `404` for an unknown topic."""
    with conn.transaction():
        queued = summaries.request(conn, user_id, topic_id, SUMMARY_REQUEST_TIMEOUT)
    if queued is None:
        raise ApiError(404, "NOT_FOUND")
    if queued:
        try:
            queue.enqueue_summary(user_id, topic_id)
        except Exception as exc:  # the marker stays; the sweep queues it later (R-12)
            log.warning("job=summarize_topic outcome=not_queued reason=%s", type(exc).__name__)


def get(
    conn: psycopg.Connection,
    user_id: UUID,
    topic_id: UUID,
    open_cipher: Callable[[], UserCipher],
    *,
    expand: bool,
) -> dict:
    """R-10: the short tier, or with `expand` each section's detail as its body."""
    row = summaries.read(conn, user_id, topic_id)
    if row is None:
        raise ApiError(404, "NOT_FOUND")
    links = summaries.source_links(conn, user_id, row.id)
    return summary_json(open_cipher(), row, links, expand=expand)


def read_for_export(
    conn: psycopg.Connection, user_id: UUID
) -> list[tuple[summaries.SummaryRow, list[summaries.SourceLinkRow]]]:
    """R-15: the rows, read inside the export's snapshot; decrypted later by `summary_json`."""
    return [
        (row, summaries.source_links(conn, user_id, row.id))
        for row in summaries.read_all(conn, user_id)
    ]


def summary_json(
    cipher: UserCipher,
    row: summaries.SummaryRow,
    link_rows: list[summaries.SourceLinkRow],
    *,
    expand: bool = False,
    with_detail: bool = False,
) -> dict:
    try:
        overview = cipher.decrypt_str(row.overview, table=TABLE, row_id=row.id, field="overview")
        stored = json.loads(
            cipher.decrypt_str(row.sections, table=TABLE, row_id=row.id, field="sections")  # type: ignore[arg-type]
        )
        links = [
            mapping.SourceLink(
                s.item_id,
                cipher.decrypt_str(s.title, table=ITEMS, row_id=s.item_id, field="title"),  # type: ignore[arg-type]
                cipher.decrypt_str(s.source_url, table=ITEMS, row_id=s.item_id, field="source_url"),  # type: ignore[arg-type]
                s.timestamp_sec,
            )
            for s in link_rows
        ]
    except DecryptionError:
        log.error("outcome=decrypt_failed operation=summary summary=%s", row.id)
        raise ApiError(500, "INTERNAL") from None
    return mapping.api_summary(
        row.topic_id,
        overview,  # type: ignore[arg-type]
        stored,
        links,
        generated_at=row.generated_at,
        model_version=row.model_version,
        is_stale=row.is_stale,
        expand=expand,
        with_detail=with_detail,
    )
