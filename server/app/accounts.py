"""The signed-in user: found by verified Firebase identity, created on first request (R-1 to R-3).

Identity comes only from `require_firebase_identity` (verified token claims). The email is
stored but never used to find or match an account.
"""

import logging
from typing import Annotated
from uuid import uuid4

import psycopg
from fastapi import Depends

from .auth import FirebaseIdentity, require_firebase_identity
from .config import get_kek
from .crypto import (
    KeyEncryptionKeys,
    KeyServiceUnavailableError,
    UserCipher,
    destroy_user_key,
    open_user,
    provision_user,
)
from .db import get_conn
from .problems import ApiError
from .repo import users
from .repo.users import UserRow

log = logging.getLogger("topictrail.accounts")


def _destroy_unused_key(kek: KeyEncryptionKeys, key_name: str) -> None:
    """Destroy a key that belongs to no account; if the key service is down, log it."""
    try:
        destroy_user_key(kek, key_name)
    except KeyServiceUnavailableError:
        log.error("could not destroy unused key; possible orphaned key %s", key_name)
        raise


def get_or_create_user(
    conn: psycopg.Connection, kek: KeyEncryptionKeys, identity: FirebaseIdentity
) -> UserRow:
    existing = users.find_by_identity(conn, identity.issuer, identity.uid)
    if existing is not None:
        return existing
    if not identity.email or not identity.email_verified:
        raise ApiError(401, "UNAUTHENTICATED", "Sign in with an account that has a verified email")

    user_id = uuid4()
    key_name, wrapped = provision_user(kek, user_id)
    try:
        with conn.transaction():
            inserted = users.insert_user(
                conn, user_id, identity.email, identity.issuer, identity.uid, wrapped, key_name
            )
            if inserted:
                users.insert_default_settings(conn, user_id)
    except psycopg.errors.UniqueViolation:
        # Raised by the INSERT itself, so the transaction certainly rolled back: the new key
        # belongs to no account. Identity conflicts DO NOTHING, so this is the `email` index.
        _destroy_unused_key(kek, key_name)
        # A concurrent first request for the same identity can also end here: ON CONFLICT
        # only covers the identity index, and PostgreSQL may report the clash on the email
        # index first. Then the account now exists and is ours (R-2).
        winner = users.find_by_identity(conn, identity.issuer, identity.uid)
        if winner is not None:
            return winner
        # Otherwise another Firebase identity already uses this email.
        raise ApiError(
            401, "UNAUTHENTICATED", "This email already belongs to another account"
        ) from None
    except Exception:
        # The outcome may be unknown (e.g. the connection broke during COMMIT), so the key
        # could belong to a committed account: keep it and record it for reconciliation.
        log.error("user creation failed; possible orphaned key %s", key_name)
        raise

    if not inserted:
        # A concurrent first request created the user. Our transaction committed without
        # using the key, so it is certainly unused (R-2).
        _destroy_unused_key(kek, key_name)
        winner = users.find_by_identity(conn, identity.issuer, identity.uid)
        if winner is None:
            raise ApiError(503, "UNAVAILABLE", "Account creation raced with deletion")
        return winner
    return UserRow(user_id, key_name, wrapped)


def current_user(
    identity: Annotated[FirebaseIdentity, Depends(require_firebase_identity)],
    conn: Annotated[psycopg.Connection, Depends(get_conn)],
    kek: Annotated[KeyEncryptionKeys, Depends(get_kek)],
) -> UserRow:
    """FastAPI dependency for every `/v1` route: the caller's own `users` row."""
    return get_or_create_user(conn, kek, identity)


def open_cipher(kek: KeyEncryptionKeys, user: UserRow) -> UserCipher:
    """The user's cipher for this request only; callers drop it when the request ends."""
    return open_user(kek, user.id, user.kms_key_name, user.wrapped_data_key)
