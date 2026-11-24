"""Deleting the Firebase account behind a TopicTrail account (BAC-42 R-5a, R-15).

The only module that changes Firebase accounts. `delete_account` receives a
`FirebaseAccounts`, so tests pass a fake and never call Firebase.
"""

import os
from typing import Protocol


class FirebaseAccounts(Protocol):
    def delete_user(self, uid: str) -> None:
        """Delete the Firebase account. An account that no longer exists counts as done."""
        ...


class AdminSdkFirebaseAccounts:
    """The Firebase Admin SDK, with the same app and credentials as the token check."""

    def delete_user(self, uid: str) -> None:
        from firebase_admin import auth as firebase_auth

        from .auth import FirebaseAuthUnavailable, _firebase_app

        project_id = os.environ.get("FIREBASE_PROJECT_ID", "").strip()
        if not project_id:
            raise FirebaseAuthUnavailable("FIREBASE_PROJECT_ID is required")
        try:
            # Once the account is gone, `verify_id_token(check_revoked=True)` rejects every
            # token issued for it (R-13).
            firebase_auth.delete_user(uid, app=_firebase_app(project_id))
        except firebase_auth.UserNotFoundError:
            pass
