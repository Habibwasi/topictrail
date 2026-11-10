# Plan

1. Add a reusable FastAPI dependency backed by Firebase Admin `auth.verify_id_token`.
2. Require `FIREBASE_PROJECT_ID`, use runtime Application Default Credentials, check token revocation and reject malformed verified claims.
3. Test protected-route behavior with a mocked SDK boundary, including missing and invalid credentials, per-request verification and a spoofed body UID.
4. Document that this is only token verification and that BAC-31 account creation remains incomplete.
