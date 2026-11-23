"""`/v1/settings`, `/v1/consent` and `/v1/sync/items` as in `openapi.yaml`."""

from typing import Annotated, Any

import psycopg
from fastapi import APIRouter, Depends, status

from ..accounts import current_user, open_cipher
from ..config import get_kek
from ..crypto import KeyEncryptionKeys
from ..db import get_conn
from ..repo.users import UserRow
from ..services import privacy_service, sync_service
from .json_shapes import consent_json, settings_json
from .schemas import ConsentInput, UploadRequest, UserSettingsUpdate

router = APIRouter(prefix="/v1")

User = Annotated[UserRow, Depends(current_user)]
Conn = Annotated[psycopg.Connection, Depends(get_conn)]
Kek = Annotated[KeyEncryptionKeys, Depends(get_kek)]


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
def upload_items(user: User, conn: Conn, kek: Kek, body: UploadRequest) -> dict[str, Any]:
    result = sync_service.upload_items(conn, user.id, body.items, lambda: open_cipher(kek, user))
    # Built only after upload_items returned, i.e. after the commit (R-20).
    return {
        "acceptedIds": [str(i) for i in result.accepted_ids],
        "rejected": [{"clientItemId": str(i), "reason": r} for i, r in result.rejected],
        "archiveGeneration": result.archive_generation,
    }
