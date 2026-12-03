"""The signed-in user: found by verified Firebase identity, created on first request (R-1 to R-3).

Identity comes only from `require_firebase_identity` (verified token claims). The email is
stored but never used to find or match an account.

BAC-42: an account marked for deletion is refused everywhere except `DELETE /v1/account`
(R-7), and an identity deleted in the last 24 h is never recreated (R-9). Only emails on
the sign-up allow-list can create an account (R-19).
"""

import logging
from typing import Annotated
from uuid import uuid4

import psycopg
from fastapi import Depends

from .auth import FirebaseIdentity, require_firebase_identity
from .config import get_kek, identity_pepper, signup_allowed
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
from .repo import deleted_identities, users
from .repo.users import UserRow, account_gone

log = logging.getLogger("topictrail.accounts")


class _Tombstoned(Exception):
    """The identity was deleted while this request was creating its account."""


def _destroy_unused_key(kek: KeyEncryptionKeys, key_name: str) -> None:
    """Destroy a key that belongs to no account; if the key service is down, log it."""
    try:
        destroy_user_key(kek, key_name)
    except KeyServiceUnavailableError:
        log.error("could not destroy unused key; possible orphaned key %s", key_name)
        raise


def get_or_create_user(
    conn: psycopg.Connection,
    kek: KeyEncryptionKeys,
    identity: FirebaseIdentity,
    *,
    allow_marked: bool = False,
) -> UserRow:
    existing = users.find_by_identity(conn, identity.issuer, identity.uid)
    if existing is not None:
        if existing.deletion_requested_at is not None and not allow_marked:
            raise account_gone()  # BAC-42 R-7
        return existing
    if not identity.email or not identity.email_verified:
        raise ApiError(401, "UNAUTHENTICATED", "Sign in with an account that has a verified email")
    # R-19: only allowed emails get an account; checked before a key is provisioned. Existing
    # accounts were found above, so the list never locks anyone out of their data.
    if not signup_allowed(identity.email):
        log.info("sign-up refused: email not on the allow-list")
        raise ApiError(401, "SIGNUP_CLOSED")
    # BAC-42 R-9: a cheap early check, so a deleted identity doesn't get a key provisioned.
    # It can't be the only one: it may run before the deletion commits (see below).
    digest = deleted_identities.identity_hash(identity_pepper(), identity.issuer, identity.uid)
    if deleted_identities.exists(conn, digest):
        raise account_gone()

    user_id = uuid4()
    key_name, wrapped = provision_user(kek, user_id)
    try:
        with conn.transaction():
            # The lookup and the check above may both have run before a deletion of this
            # identity committed (a first request racing the deletion of the account another
            # request just created). Under the identity lock, which the deletion also takes
            # before writing the tombstone, check again before inserting (R-9).
            deleted_identities.lock(conn, digest)
            if deleted_identities.exists(conn, digest):
                raise _Tombstoned
            created_at = users.insert_user(
                conn, user_id, identity.email, identity.issuer, identity.uid, wrapped, key_name
            )
            if created_at is not None:
                users.insert_default_settings(conn, user_id)
    except _Tombstoned:
        # Raised inside the transaction, so it rolled back: the key belongs to no account.
        _destroy_unused_key(kek, key_name)
        raise account_gone() from None
    except psycopg.errors.UniqueViolation:
        # Raised by the INSERT itself, so the transaction certainly rolled back: the new key
        # belongs to no account. Identity conflicts DO NOTHING, so this is the `email` index.
        _destroy_unused_key(kek, key_name)
        # A concurrent first request for the same identity can also end here: ON CONFLICT
        # only covers the identity index, and PostgreSQL may report the clash on the email
        # index first. Then the account now exists and is ours (R-2).
        winner = users.find_by_identity(conn, identity.issuer, identity.uid)
        if winner is not None:
            return _usable(winner, allow_marked)
        # Otherwise another Firebase identity already uses this email.
        raise ApiError(
            401, "UNAUTHENTICATED", "This email already belongs to another account"
        ) from None
    except Exception:
        # The outcome may be unknown (e.g. the connection broke during COMMIT), so the key
        # could belong to a committed account: keep it and record it for reconciliation.
        log.error("user creation failed; possible orphaned key %s", key_name)
        raise

    if created_at is None:
        # A concurrent first request created the user. Our transaction committed without
        # using the key, so it is certainly unused (R-2).
        _destroy_unused_key(kek, key_name)
        winner = users.find_by_identity(conn, identity.issuer, identity.uid)
        if winner is None:
            # The winner's account was deleted in between (BAC-42 R-10).
            raise account_gone()
        return _usable(winner, allow_marked)
    return UserRow(user_id, key_name, wrapped, identity.email, created_at)


def _usable(user: UserRow, allow_marked: bool) -> UserRow:
    if user.deletion_requested_at is not None and not allow_marked:
        raise account_gone()
    return user


def signed_in_user(
    conn: psycopg.Connection, kek: KeyEncryptionKeys, identity: FirebaseIdentity
) -> UserRow:
    """The account rules for every `/v1` route except `DELETE /v1/account`. Put a new check
    here, not in a dependency below, so `current_user` and `current_user_until_return` both
    apply it."""
    return get_or_create_user(conn, kek, identity)


def current_user(
    identity: Annotated[FirebaseIdentity, Depends(require_firebase_identity)],
    conn: Annotated[psycopg.Connection, Depends(get_conn)],
    kek: Annotated[KeyEncryptionKeys, Depends(get_kek)],
) -> UserRow:
    """FastAPI dependency for every `/v1` route: the caller's own `users` row. Overriding it
    in a test does not reach `GET /v1/export`, which uses `current_user_until_return`."""
    return signed_in_user(conn, kek, identity)


def current_user_until_return(
    identity: Annotated[FirebaseIdentity, Depends(require_firebase_identity)],
    conn: Annotated[psycopg.Connection, Depends(get_conn, scope="function")],
    kek: Annotated[KeyEncryptionKeys, Depends(get_kek)],
) -> UserRow:
    """`current_user` for a route whose connection goes back to the pool when the route
    returns, before a streamed body is sent (`GET /v1/export`, BAC-44 R-11). The route must
    take its connection as `Depends(get_conn, scope="function")` too, so both share one.
    Only the connection's scope differs from `current_user`; both apply `signed_in_user`.
    It cannot simply depend on `current_user`: that takes a request-scoped connection, so
    the export would hold a second one until the download ends."""
    return signed_in_user(conn, kek, identity)


def current_user_for_deletion(
    identity: Annotated[FirebaseIdentity, Depends(require_firebase_identity)],
    conn: Annotated[psycopg.Connection, Depends(get_conn)],
    kek: Annotated[KeyEncryptionKeys, Depends(get_kek)],
) -> UserRow:
    """`DELETE /v1/account` only: also accepts an account already marked, so a retried
    delete can finish (BAC-42 R-7)."""
    return get_or_create_user(conn, kek, identity, allow_marked=True)


def open_cipher(kek: KeyEncryptionKeys, user: UserRow) -> UserCipher:
    """The user's cipher for this request only; callers drop it when the request ends."""
    return open_user(kek, user.id, user.kms_key_name, user.wrapped_data_key)
