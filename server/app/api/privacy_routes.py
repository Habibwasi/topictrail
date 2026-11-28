"""`DELETE /v1/items/{itemId}` and `POST /v1/items/delete` as in `openapi.yaml` (BAC-43).

Kept apart from `routes.py` so browse (BAC-41) and account (BAC-42) can change that file
without touching this one. No route here opens the user's key (R-12).
After a delete that removed items commits, a regroup of the user's topics is queued
(BAC-57 R-12); a failure to queue never fails the delete, the stale mark lets the sweep
catch it (R-19).
"""

import logging
from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Response, status

from ..accounts import current_user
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

log = logging.getLogger("topictrail.privacy")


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
