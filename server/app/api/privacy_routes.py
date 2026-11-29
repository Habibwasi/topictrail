"""`DELETE /v1/items/{itemId}` and `POST /v1/items/delete` (BAC-43) and `GET /v1/export`
(BAC-44) as in `openapi.yaml`: the `PrivacyService` routes.

Kept apart from `routes.py` so browse (BAC-41) and account (BAC-42) can change that file
without touching this one. The delete routes never open the user's key (BAC-43 R-12); the
export opens it once, and only if there is an item to decrypt (BAC-44 R-9).
After a delete that removed items commits, a regroup of the user's topics is queued
(BAC-57 R-12); a failure to queue never fails the delete, the stale mark lets the sweep
catch it (R-19).
"""

import logging
from collections.abc import Iterator
from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Response, status
from fastapi.responses import StreamingResponse

from .. import rate_limit
from ..accounts import current_user, current_user_until_return, open_cipher
from ..config import get_kek
from ..crypto import KeyEncryptionKeys
from ..db import get_conn
from ..jobs.queue import JobQueue
from ..jobs.runtime import get_queue
from ..repo.users import UserRow
from ..services import privacy_service
from .schemas import DeleteItemsRequest

router = APIRouter(prefix="/v1")

User = Annotated[UserRow, Depends(current_user)]
Conn = Annotated[psycopg.Connection, Depends(get_conn)]
Queue = Annotated[JobQueue, Depends(get_queue)]
Kek = Annotated[KeyEncryptionKeys, Depends(get_kek)]
# The export's connection goes back to the pool when the route returns, before the body is
# sent, so a slow download of a large file doesn't hold one of the pool's connections
# (R-11). Both uses must be function-scoped to share one connection.
ExportConn = Annotated[psycopg.Connection, Depends(get_conn, scope="function")]
ExportUser = Annotated[UserRow, Depends(current_user_until_return)]

log = logging.getLogger("topictrail.privacy")


EXPORT_CHUNK = 1024 * 1024


def _regroup(queue: JobQueue, user_id: UUID, deleted: int) -> None:
    if deleted == 0:
        return
    try:
        queue.enqueue_regroup(user_id)
    except Exception as exc:
        log.warning("job=regroup_topics outcome=not_queued reason=%s", type(exc).__name__)


@router.delete("/items/{itemId}", operation_id="deleteItem", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(itemId: UUID, user: User, conn: Conn, queue: Queue) -> Response:  # noqa: N803
    result = privacy_service.delete_item(conn, user.id, itemId)
    _regroup(queue, user.id, result.deleted_count)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/items/delete", operation_id="deleteItems")
def delete_items(user: User, conn: Conn, body: DeleteItemsRequest, queue: Queue) -> dict[str, Any]:
    result = privacy_service.delete_items(conn, user.id, body)
    _regroup(queue, user.id, result.deleted_count)
    # Built only after delete_items returned, i.e. after the commit (R-12).
    return {"deletedCount": result.deleted_count, "archiveGeneration": result.archive_generation}


@router.get("/export", operation_id="exportData", response_class=StreamingResponse)
def export_data(user: ExportUser, conn: ExportConn, kek: Kek) -> StreamingResponse:
    """The caller's own data only: no parameter selects the user (R-12)."""
    rate_limit.enforce(rate_limit.EXPORTS, user.id)  # BAC-81 R-3, before the document is built
    result = privacy_service.export_data(conn, user.id, lambda: open_cipher(kek, user))
    # The document is complete before the first byte goes out (R-11); sending it in chunks
    # keeps it clear of Cloud Run's 32 MiB cap on non-streamed responses.
    return StreamingResponse(
        _chunks(result.body),
        media_type="application/json",
        headers={
            "Content-Disposition": f'attachment; filename="{result.filename}"',
            "Cache-Control": "private, no-store",
        },
    )


def _chunks(body: bytes) -> Iterator[bytes]:
    for start in range(0, len(body), EXPORT_CHUNK):
        yield body[start : start + EXPORT_CHUNK]
