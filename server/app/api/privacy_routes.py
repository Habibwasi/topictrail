"""`DELETE /v1/items/{itemId}` and `POST /v1/items/delete` (BAC-43) and `GET /v1/export`
(BAC-44) as in `openapi.yaml`: the `PrivacyService` routes.

Kept apart from `routes.py` so browse (BAC-41) and account (BAC-42) can change that file
without touching this one. The delete routes never open the user's key (BAC-43 R-12); the
export opens it once, and only if there is an item to decrypt (BAC-44 R-9).
"""

from collections.abc import Iterator
from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Response, status
from fastapi.responses import StreamingResponse

from ..accounts import current_user, open_cipher
from ..auth import FirebaseIdentity, require_firebase_identity
from ..config import get_kek
from ..crypto import KeyEncryptionKeys
from ..db import get_conn
from ..repo.users import UserRow
from ..services import privacy_service
from .schemas import DeleteItemsRequest

router = APIRouter(prefix="/v1")

User = Annotated[UserRow, Depends(current_user)]
Conn = Annotated[psycopg.Connection, Depends(get_conn)]
Kek = Annotated[KeyEncryptionKeys, Depends(get_kek)]
# The export's connection goes back to the pool when the route returns, before the body is
# sent, so a slow download of a large file doesn't hold one of the pool's connections
# (R-11). Both uses must be function-scoped to share one connection.
ExportConn = Annotated[psycopg.Connection, Depends(get_conn, scope="function")]


def _export_user(
    identity: Annotated[FirebaseIdentity, Depends(require_firebase_identity)],
    conn: ExportConn,
    kek: Kek,
) -> UserRow:
    return current_user(identity, conn, kek)


EXPORT_CHUNK = 1024 * 1024


@router.delete("/items/{itemId}", operation_id="deleteItem", status_code=status.HTTP_204_NO_CONTENT)
def delete_item(itemId: UUID, user: User, conn: Conn) -> Response:  # noqa: N803 - contract name
    privacy_service.delete_item(conn, user.id, itemId)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/items/delete", operation_id="deleteItems")
def delete_items(user: User, conn: Conn, body: DeleteItemsRequest) -> dict[str, Any]:
    result = privacy_service.delete_items(conn, user.id, body)
    # Built only after delete_items returned, i.e. after the commit (R-12).
    return {"deletedCount": result.deleted_count, "archiveGeneration": result.archive_generation}


@router.get("/export", operation_id="exportData", response_class=StreamingResponse)
def export_data(
    user: Annotated[UserRow, Depends(_export_user)], conn: ExportConn, kek: Kek
) -> StreamingResponse:
    """The caller's own data only: no parameter selects the user (R-12)."""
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
