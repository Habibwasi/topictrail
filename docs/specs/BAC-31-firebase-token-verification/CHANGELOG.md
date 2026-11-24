## 2026-11-24 — 10 s clock tolerance for token verification

**Who:** Habib.

**Why:** Found during the BAC-49 manual checks: right after signing in, the local API answered 401 and the extension signed the user out. Firebase Admin's default clock tolerance is 0 s and the Docker clock was about 2.5 s behind Google, so every fresh token looked "used too early". With a slower first request (the first sign-in of the day) it happened not to show.

**What changed:** `server/app/auth.py` passes `clock_skew_seconds=TOKEN_CLOCK_SKEW_SECONDS` (10) to `verify_id_token`; `test_auth.py` asserts it. R-2 in `requirement.md` and its row in `validation.md` mention the tolerance. Checked by hand against the local stack: sign-in stayed valid (`GET /v1/settings 200`) where it had failed with 401.

**Backup:** Git history.

## 2026-11-08 — Token verification candidate

**Who:** Samuel with Codex.

**Why:** Establish a server-side verified identity dependency while account-lifecycle coordination remains unresolved.

**What changed:** Added the bounded Firebase Admin verification contract and its local validation plan. User-row creation and key/deletion coordination are explicitly excluded; BAC-31 remains incomplete.

**Backup:** Git history.
