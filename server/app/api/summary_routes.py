"""`/v1/topics/{topicId}/summary` (BAC-58 R-7 to R-10): get, request, expand.

Order of checks on every route: the login (dependencies), then the switch and allow-list
(R-8, `403 SUMMARIES_DISABLED`, before anything about summaries, topics or items is read),
then the rate limit for `POST` and expand (R-9, `429` with `Retry-After`), then the service.
"""

from typing import Annotated, Any
from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, Response, status

from ..accounts import current_user, open_cipher
from ..auth import FirebaseIdentity, require_firebase_identity
from ..config import get_kek, summaries_allowed
from ..crypto import KeyEncryptionKeys
from ..db import get_conn
from ..jobs.queue import JobQueue
from ..jobs.runtime import get_queue
from ..problems import ApiError
from ..rate_limit import SUMMARY_EXPANDS, SUMMARY_REQUESTS, SlidingWindow
from ..repo.users import UserRow
from ..services import summary_service

router = APIRouter(prefix="/v1")

User = Annotated[UserRow, Depends(current_user)]
Identity = Annotated[FirebaseIdentity, Depends(require_firebase_identity)]
Conn = Annotated[psycopg.Connection, Depends(get_conn)]
Kek = Annotated[KeyEncryptionKeys, Depends(get_kek)]
Queue = Annotated[JobQueue, Depends(get_queue)]


def _allowed(identity: FirebaseIdentity) -> None:
    if not summaries_allowed(identity.uid):
        raise ApiError(403, "SUMMARIES_DISABLED")


def _limit(window: SlidingWindow, user: UserRow) -> None:
    wait = window.hit(user.id)
    if wait is not None:
        raise ApiError(429, "RATE_LIMITED", headers={"Retry-After": str(wait)})


@router.get("/topics/{topicId}/summary", operation_id="getSummary")
def get_summary(
    topicId: UUID,  # noqa: N803
    identity: Identity,
    user: User,
    conn: Conn,
    kek: Kek,
) -> dict[str, Any]:
    _allowed(identity)
    return summary_service.get(conn, user.id, topicId, lambda: open_cipher(kek, user), expand=False)


@router.post(
    "/topics/{topicId}/summary",
    operation_id="requestSummary",
    status_code=status.HTTP_202_ACCEPTED,
)
def request_summary(
    topicId: UUID,  # noqa: N803
    identity: Identity,
    user: User,
    conn: Conn,
    queue: Queue,
) -> Response:
    _allowed(identity)
    _limit(SUMMARY_REQUESTS, user)
    summary_service.request(conn, queue, user.id, topicId)
    return Response(status_code=status.HTTP_202_ACCEPTED)


@router.post("/topics/{topicId}/summary/expand", operation_id="expandSummary")
def expand_summary(
    topicId: UUID,  # noqa: N803
    identity: Identity,
    user: User,
    conn: Conn,
    kek: Kek,
) -> dict[str, Any]:
    _allowed(identity)
    _limit(SUMMARY_EXPANDS, user)
    return summary_service.get(conn, user.id, topicId, lambda: open_cipher(kek, user), expand=True)
