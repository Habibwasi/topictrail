"""`/v1/me`, `/v1/account`, `/v1/settings`, `/v1/consent` and `/v1/sync/items` as in
`openapi.yaml`."""

import logging
from datetime import UTC, datetime
from typing import Annotated, Any

import psycopg
from fastapi import APIRouter, Depends, status

from ..accounts import current_user, current_user_for_deletion, open_cipher
from ..config import get_firebase_accounts, get_kek, identity_pepper
from ..crypto import KeyEncryptionKeys
from ..db import get_conn
from ..firebase_accounts import FirebaseAccounts
from ..jobs.queue import JobQueue
from ..jobs.runtime import get_queue
from ..repo.consent import ConsentRow
from ..repo.users import SettingsRow, UserRow
from ..services import privacy_service, sync_service
from .schemas import ConsentInput, UploadRequest, UserSettingsUpdate

router = APIRouter(prefix="/v1")

User = Annotated[UserRow, Depends(current_user)]
Conn = Annotated[psycopg.Connection, Depends(get_conn)]
Kek = Annotated[KeyEncryptionKeys, Depends(get_kek)]
Queue = Annotated[JobQueue, Depends(get_queue)]

log = logging.getLogger("topictrail.api")


def rfc3339(value: datetime) -> str:
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def settings_json(s: SettingsRow) -> dict[str, Any]:
    return {
        # `real` column: round off float4 noise (0.1 is read back as 0.10000000149).
        "engagementThreshold": round(s.engagement_threshold, 6),
        "continuationTimeSec": s.continuation_time_sec,
        "excludedSites": s.excluded_sites,
        "trackingPaused": s.tracking_paused,
        "archiveGeneration": s.archive_generation,
        "updatedAt": rfc3339(s.updated_at),
    }


def consent_json(c: ConsentRow) -> dict[str, Any]:
    return {
        "id": str(c.id),
        "consentVersion": c.consent_version,
        "allowedTypes": c.allowed_types,
        "givenAt": rfc3339(c.given_at),
        "revokedAt": rfc3339(c.revoked_at) if c.revoked_at else None,
    }


@router.get("/me", operation_id="getMe")
def get_me(user: User) -> dict[str, Any]:
    """BAC-42 R-1."""
    if user.created_at is None:  # every row has one; not an assert, which -O removes
        raise RuntimeError("users row without created_at")
    return {"id": str(user.id), "email": user.email, "createdAt": rfc3339(user.created_at)}


@router.delete("/account", operation_id="deleteAccount", status_code=status.HTTP_202_ACCEPTED)
def delete_account(
    user: Annotated[UserRow, Depends(current_user_for_deletion)],
    conn: Conn,
    kek: Kek,
    firebase: Annotated[FirebaseAccounts, Depends(get_firebase_accounts)],
) -> dict[str, Any]:
    """BAC-42 R-2 to R-7."""
    requested_at = privacy_service.delete_account(conn, kek, firebase, identity_pepper(), user.id)
    return {"deletionRequestedAt": rfc3339(requested_at)}


@router.get("/settings", operation_id="getSettings")
def get_settings(user: User, conn: Conn) -> dict[str, Any]:
    return settings_json(privacy_service.get_settings(conn, user.id))


@router.patch("/settings", operation_id="updateSettings")
def update_settings(user: User, conn: Conn, body: UserSettingsUpdate) -> dict[str, Any]:
    return settings_json(privacy_service.update_settings(conn, user.id, body))


@router.get("/consent", operation_id="getConsent")
def get_consent(user: User, conn: Conn) -> dict[str, Any]:
    active = privacy_service.get_consent(conn, user.id)
    return {"active": consent_json(active) if active else None}


@router.post("/consent", operation_id="saveConsent", status_code=status.HTTP_201_CREATED)
def save_consent(user: User, conn: Conn, body: ConsentInput) -> dict[str, Any]:
    return consent_json(privacy_service.save_consent(conn, user.id, body))


@router.delete("/consent", operation_id="revokeConsent")
def revoke_consent(user: User, conn: Conn) -> dict[str, Any]:
    return settings_json(privacy_service.revoke_consent(conn, user.id))


@router.post("/sync/items", operation_id="uploadItems")
def upload_items(
    user: User, conn: Conn, kek: Kek, queue: Queue, body: UploadRequest
) -> dict[str, Any]:
    result = sync_service.upload_items(conn, user.id, body.items, lambda: open_cipher(kek, user))
    # Built only after upload_items returned, i.e. after the commit (R-20). The embed jobs are
    # queued only now too (BAC-45 R-7), and a queue failure never fails the upload (R-8).
    _queue_embeddings(queue, user.id, result.new_item_ids)
    return {
        "acceptedIds": [str(i) for i in result.accepted_ids],
        "rejected": [{"clientItemId": str(i), "reason": r} for i, r in result.rejected],
        "archiveGeneration": result.archive_generation,
    }


def _queue_embeddings(queue: JobQueue, user_id, item_ids) -> None:
    for item_id in item_ids:
        try:
            queue.enqueue_embed(user_id, item_id)
        except Exception as exc:  # the sweep queues the rest later (R-9); no IDs logged
            log.error("job=embed_item outcome=enqueue_failed reason=%s", type(exc).__name__)
            return
