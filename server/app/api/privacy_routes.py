"""`DELETE /v1/items/{itemId}` and `POST /v1/items/delete` as in `openapi.yaml` (BAC-43).

Kept apart from `routes.py` so browse (BAC-41) and account (BAC-42) can change that file
without touching this one. No route here opens the user's key (R-12).
"""

from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Response, status

from ..accounts import current_user
from ..db import get_conn
from ..repo.users import UserRow
from ..services import privacy_service
from .schemas import DeleteItemsRequest

router = APIRouter(prefix="/v1")

User = Annotated[UserRow, Depends(current_user)]
Conn = Annotated[psycopg.Connection, Depends(get_conn)]


@router.delete("/items/{itemId}", operation_id="deleteItem", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(itemId: UUID, user: User, conn: Conn) -> Response:  # noqa: N803 - contract name
    privacy_service.delete_item(conn, user.id, itemId)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/items/delete", operation_id="deleteItems")
def delete_items(user: User, conn: Conn, body: DeleteItemsRequest) -> dict[str, Any]:
    result = privacy_service.delete_items(conn, user.id, body)
    # Built only after delete_items returned, i.e. after the commit (R-12).
    return {"deletedCount": result.deleted_count, "archiveGeneration": result.archive_generation}
