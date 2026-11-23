"""Who may call the internal job endpoints (BAC-45 R-22): only Cloud Tasks, i.e. a request
with a Google-signed OIDC token for our tasks service account and our audience.

No token or an invalid one (bad signature, expired, not issued by Google) → 401.
A valid Google token for another audience or another account → 403.
"""

from collections.abc import Callable
from typing import Any

GOOGLE_ISSUERS = ("accounts.google.com", "https://accounts.google.com")

VerifySignature = Callable[[str], dict[str, Any]]  # token -> claims; raises if invalid


class Unauthenticated(Exception):
    pass


class Forbidden(Exception):
    pass


def google_signature(token: str) -> dict[str, Any]:
    """Check the signature against Google's public keys, and the expiry. Not the audience:
    `check` does that, so a wrong audience can be told apart (403) from a bad token (401)."""
    from google.auth.transport.requests import Request
    from google.oauth2 import id_token

    return id_token.verify_token(token, Request(), audience=None)


def check(
    authorization: str | None,
    *,
    audience: str,
    service_account: str,
    verify_signature: VerifySignature = google_signature,
) -> None:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise Unauthenticated("missing bearer token")
    try:
        claims = verify_signature(token.strip())
    except Exception:
        raise Unauthenticated("invalid token") from None
    if claims.get("iss") not in GOOGLE_ISSUERS:
        raise Unauthenticated("token not issued by Google")
    if claims.get("aud") != audience:
        raise Forbidden("wrong audience")
    if claims.get("email") != service_account or claims.get("email_verified") is not True:
        raise Forbidden("wrong caller")
