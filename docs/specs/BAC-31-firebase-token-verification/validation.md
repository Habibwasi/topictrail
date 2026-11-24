# Validation

| Requirement | Evidence |
|---|---|
| R-1 | TestClient calls a temporary protected route using `require_firebase_identity`; no production route is added. |
| R-2 | Mocked Firebase Admin call asserts explicit project ID setup, `check_revoked=True` and `clock_skew_seconds=10`; no real Firebase project is used. |
| R-3 | A request with an attacker-selected body UID returns the mocked verified UID; repeated requests call the verifier separately. |
| R-4 | Missing Bearer token, invalid token and missing `FIREBASE_PROJECT_ID` are rejected. |
| R-5 | README and requirement explicitly state user creation and lifecycle coordination are not implemented. |

All verification is local and synthetic. This does not establish production credentials, Firebase project configuration, Cloud Run behavior, account provisioning, or tenant isolation.
