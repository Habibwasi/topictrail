"""Firebase ID-token verification for protected API dependencies.

This module verifies identity only. It does not create or load a database user.
"""

import os
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated, Any

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .problems import ApiError

_bearer = HTTPBearer(auto_error=False)
_APP_NAME = "topictrail-api-auth"


class InvalidFirebaseToken(Exception):
    """The Admin SDK rejected a token or found it revoked."""


class FirebaseAccountGone(InvalidFirebaseToken):
    """The token is genuine, but its Firebase account no longer exists (BAC-42 R-17)."""


class FirebaseAuthUnavailable(Exception):
    """Firebase verification is not configured or its service is unavailable."""


@dataclass(frozen=True)
class FirebaseIdentity:
    """Identity claims returned by the Firebase Admin SDK after verification."""

    uid: str
    issuer: str
    # Verified `email` / `email_verified` claims, used only to fill `users.email` (BAC-33).
    # Never used to look up or match an account.
    email: str | None = None
    email_verified: bool = False


# Seconds per Firebase HTTP call. Account deletion calls Firebase while it holds the user's
# row lock and a pooled database connection, so a hung call must not hold them for long
# (BAC-42 R-5a).
FIREBASE_HTTP_TIMEOUT = 10


@lru_cache(maxsize=1)
def _firebase_app(project_id: str) -> Any:
    """Initialize the official Admin SDK with ADC and an explicit project audience."""
    import firebase_admin

    try:
        app = firebase_admin.get_app(_APP_NAME)
    except ValueError:
        try:
            app = firebase_admin.initialize_app(
                options={"projectId": project_id, "httpTimeout": FIREBASE_HTTP_TIMEOUT},
                name=_APP_NAME,
            )
        except ValueError:
            # Another request may have initialized this named app concurrently.
            app = firebase_admin.get_app(_APP_NAME)

    if app.project_id != project_id:
        raise RuntimeError("Firebase Admin app project does not match FIREBASE_PROJECT_ID")
    return app


# Tokens are stamped with Google's clock. A server clock a few seconds behind (common
# in Docker on a laptop) would otherwise reject a fresh token as "used too early" and
# sign the user out right after signing in. Ten seconds is well inside the token's
# one-hour lifetime; the Admin SDK allows up to 60.
TOKEN_CLOCK_SKEW_SECONDS = 10


def verify_firebase_id_token(id_token: str) -> dict[str, Any]:
    """Verify signature, expiry, issuer and audience using Firebase Admin SDK."""
    project_id = os.environ.get("FIREBASE_PROJECT_ID", "").strip()
    if not project_id:
        raise FirebaseAuthUnavailable("FIREBASE_PROJECT_ID is required")

    try:
        from firebase_admin import auth
        from firebase_admin.exceptions import FirebaseError
        from google.auth.exceptions import DefaultCredentialsError
    except ImportError as exc:
        raise FirebaseAuthUnavailable from exc

    try:
        app = _firebase_app(project_id)
        return auth.verify_id_token(
            id_token, app=app, check_revoked=True, clock_skew_seconds=TOKEN_CLOCK_SKEW_SECONDS
        )
    except auth.UserNotFoundError as exc:
        # `check_revoked` looks the user up: after BAC-42 step (a) it is gone (R-17).
        raise FirebaseAccountGone from exc
    except (auth.InvalidIdTokenError, auth.UserDisabledError) as exc:
        # Revoked tokens (`RevokedIdTokenError`) and disabled users stay UNAUTHENTICATED.
        raise InvalidFirebaseToken from exc
    except (FirebaseError, DefaultCredentialsError, ImportError, RuntimeError) as exc:
        raise FirebaseAuthUnavailable from exc


def require_firebase_identity(
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(_bearer),
    ],
) -> FirebaseIdentity:
    """FastAPI dependency for protected routes; never reads identity from a request body."""
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Bearer token required",
            headers={"WWW-Authenticate": "Bearer"},
        )

    try:
        claims = verify_firebase_id_token(credentials.credentials)
    except FirebaseAuthUnavailable as exc:
        # Missing project configuration or unavailable/mismatched Admin credentials.
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication service is not configured",
        ) from exc
    except FirebaseAccountGone as exc:
        raise ApiError(401, "ACCOUNT_DELETED") from exc
    except InvalidFirebaseToken as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid bearer token",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    uid = claims.get("uid")
    issuer = claims.get("iss")
    if not isinstance(uid, str) or not uid or not isinstance(issuer, str) or not issuer:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid bearer token claims",
            headers={"WWW-Authenticate": "Bearer"},
        )

    email = claims.get("email")
    return FirebaseIdentity(
        uid=uid,
        issuer=issuer,
        email=email if isinstance(email, str) and email else None,
        email_verified=claims.get("email_verified") is True,
    )
