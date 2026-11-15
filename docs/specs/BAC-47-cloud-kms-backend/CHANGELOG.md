# BAC-47 – Cloud KMS backend: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-15 — Step 1: fake KMS client and name checks

**Who:** Habib (with Claude Code).

**Why:** Plan step 1. The backend's unit tests need a stand-in for Cloud KMS that fails the way the real service does, and every KMS call needs the key-ring and key-name checks first (R-2, R-4).

**What changed:**
- New `server/app/crypto/gcp_kms.py` with `parse_key_ring` (R-2), `user_key_name` (R-3) and `check_user_key_name` (R-4). The backend class follows in step 2.
- New `server/tests/fake_kms.py`. It raises the real `google.api_core` exception types and uses real Tink AES-GCM, so wrong associated data really fails. It fills and checks CRC32C fields, and it has hooks to inject failures and tamper with responses.
- New `server/tests/test_crypto_gcp_kms.py`: 37 tests.
- `server/pyproject.toml`: adds `google-cloud-kms` and `google-crc32c`.
- **Found while building:** Cloud KMS has no `eu` location. Its EU locations are `europe`, `europe-<region>` and `eur<n>`. R-2 and its validation rows are corrected.

**Checks:** `ruff check .` and `ruff format --check .` are clean. `pytest`: 171 passed, 31 skipped, 2 failed. The 2 failures are in `test_crypto_kek.py` (POSIX file modes, a `.tmp` file locked on Windows); they also fail on `main` on Windows and are unrelated. CI runs on Linux. Run locally on Windows 11, Python 3.14.7.

## 2026-11-15 — Decisions 1 and 2 agreed

**Who:** Habib.

**Why:** The period is fixed for each key when it is created, so it must be settled before code that creates keys.

**What changed:** `requirement.md` §7: Decision 1 (call `google-cloud-kms` directly, not through Tink's `gcpkms` integration) and Decision 2 (24 h scheduled-destruction period) are marked agreed. Decisions 3–6 (software keys, Cloud Run region, manual key-ring setup, notice sentence) stay proposed until Samuel reviews the spec PR.

## 2026-11-15 — Spec first written

**Who:** Habib (with Claude Code). The decisions are still to be agreed with Samuel.

**Why:** BAC-47 asks for a spec agreed before code. Only the local stand-in KEK exists (BAC-29), which keeps keys unencrypted on disk. Deployment (BAC-54) and real crypto-shredding on account deletion (BAC-42, NFR-6) need Cloud KMS.

**What changed:** New `requirement.md` (R-1 to R-17, 6 decisions to confirm), `plan.md` (8 steps, cost check about $5 a month for 25 test users), `validation.md` (unit tests against a fake KMS client, an opt-in live test, manual checks M1–M10). Cloud KMS facts were checked on 2026-11-15 against the KMS documentation and pricing page: the scheduled-destruction period is 24 h to 120 days, 30 days by default, and fixed when each key is created; a software key version costs $0.06 a month; operations cost $0.03 per 10,000. The request missed several points, now in requirement.md §3: transient errors must not look like destruction, the app must not be able to restore keys (custom role), key names are permanent, only names under our ring are accepted, and the CRC32C integrity checks.

**Backup:** Git history.
