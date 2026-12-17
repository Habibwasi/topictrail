# BAC-47 – Cloud KMS backend: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-17 — M10: KMS requests in production measured

**Who:** Samuel.

**Why:** M10 (R-13) was due one week after self-testing started and was the last open manual check.

**What changed:** Read from Cloud Monitoring (`serviceruntime.googleapis.com/api/request_count`, service `cloudkms.googleapis.com`, project `topictrail`), 2026-11-17 to 2026-12-16 UTC:

| | Requests |
|---|---|
| Total, 30 days | 3,105 (Decrypt 3,084, Encrypt 10, CreateCryptoKey 5, ListCryptoKeyVersions 4, DestroyCryptoKeyVersion 2) |
| Days with any request | 20 |
| Busiest day (2026-12-08, the BAC-18 test run) | 805 |

All answered `200`. This is well below the assumed 1.5 k a day per user, so `plan.md` §3 and `server/README.md` now call the $5 a month an upper estimate and give the figure for the busiest day. `validation.md`: M10 ticked. The metric has no user dimension, so there is no exact number per user.

**Backup:** Git history.

## 2026-11-23 — Review fixes: verified destruction, foreign key names fail loudly

**Who:** Habib (with Claude Code).

**Why:** Samuel's review of PR #53 (2026-11-23) found two ways a user's KMS key could stay alive while account deletion reported success: `destroy` trusted every `FailedPrecondition` as "already scheduled", and a key name outside the configured ring raised `UnknownKeyError`, which BAC-42 skips.

**What changed:**
- `gcp_kms.py` `destroy`: lists the versions again after scheduling and raises `KeyServiceUnavailableError` if any is still enabled or disabled (R-9).
- `gcp_kms.py` `check_user_key_name`: a name outside the ring or not `cryptoKeys/user-<uuid>` raises `KeyServiceUnavailableError`, logged without the name. `UnknownKeyError` now means only KMS `NOT_FOUND` (R-4).
- `google.auth` `GoogleAuthError` (e.g. a failed token refresh) counts as a configuration fault → `KeyServiceUnavailableError`, not retried (R-8; a non-blocking review follow-up).
- `requirement.md` R-4, R-8, R-9, §3 and the out-of-scope row on the stand-in; `plan.md` steps 1–2; `validation.md` rows for R-4, R-8, R-9 (two new destroy rows).
- `server/README.md`: verified deletion, `gcp-kms` only on a fresh or reset database, never set `GOOGLE_SDK_PYTHON_LOGGING_SCOPE` on Cloud Run.
- Tests: the race test now really schedules the version; new tests for `FailedPrecondition` leaving the version enabled, for a destroy call that changes nothing, for a renamed ring and stand-in names, and for `RefreshError`. `test_crypto_gcp_kms.py`: 73 passed. Full suite on Windows: only the 2 known Windows-only `test_crypto_kek.py` failures.

**Still open (review follow-ups, not blocking):** a DISABLED version on encrypt/decrypt is reported as `KeyDestroyedError`; retry deadlines can add up to about 20 s across the two decrypts in `open_user`; compare the key-name UUID with the user being opened; `main.py` lifespan calls `get_kek()` directly, bypassing test overrides.

**Backup:** Git history.

## 2026-11-18 — Definition of done: all items but the decisions ticked

**Who:** Habib (with Claude Code).

**Why:** Each item was checked against the evidence: test counts are in the step entries below, `server/README.md` has the backends, setup, role, period and cost, `notice-draft.md` has the bracketed deletion sentence, the changelogs and `OVERVIEW.md` are updated, and CI is green on `176aca0` (all 5 jobs).

**What changed:** `validation.md` §4: five more items ticked. Only "Decisions in `requirement.md` confirmed" is open; Decisions 3–6 await Samuel's review of PR #53 (asked on Slack on 2026-11-18). Full local run on Windows today: 214 passed, 34 skipped, 2 failed; the 2 failures are the Windows-only `test_crypto_kek.py` ones noted since step 1.

**Backup:** Git history.

## 2026-11-18 — M9 passed: destroyed test keys are gone for good

**Who:** Habib (with Claude Code; scheduled check).

**Why:** `validation.md` §3 M9: after the 24 h scheduled-destruction period, the key material must really be erased.

**What changed:** `gcloud kms keys versions list` on the two keys the live test destroyed on 2026-11-17 now shows `DESTROYED` for both. The M9 row in the 2026-11-17 entry is updated, and the M1–M9 box in `validation.md` §4 is ticked. Only M10 (request count after a week of self-testing) is left of the manual checks. The production ring will be created in the Firebase project `topictrail` in BAC-54, where billing is now on; `nomadic-raceway-515009-n8` only keeps the test ring.

**Backup:** Git history.

## 2026-11-17 — Live test and manual checks M1–M8 run against real Cloud KMS (all passed)

**Who:** Habib (with Claude Code).

**Why:** `validation.md` §3: only the live test and the manual checks prove behaviour against the real service.

**Where:** Google Cloud project `nomadic-raceway-515009-n8` (billing on), `europe-west1`. This is a separate project from the Firebase project `topictrail`, whose billing is off. Key rings `topictrail-test` and `topictrail-users`, the custom role `topictrailKeyUser`, and a test service account `topictrail-kms-test` that has the role on `topictrail-test` only. The IAM Credentials API is on so the live test can run as that account through ADC impersonation.

**Results:**

| # | Result |
|---|---|
| M1 | ✅ The role has exactly the five permissions (no `restore`, `update` or `setIamPolicy`). The service account has no project-level role. `topictrail-users` has no bindings. |
| M2 | ✅ `tests/test_crypto_gcp_kms_live.py`, run as the service account: 6 passed, 0 skipped, 12.5 s. |
| M3 | ✅ Both keys the test created are `DESTROY_SCHEDULED`, with `destroyTime` 2026-11-18 10:00:42Z and 10:00:46Z, 24 h after the test. |
| M4 | ✅ `gcloud kms keys versions restore` as the service account → `IAM_PERMISSION_DENIED` (`cloudkms.cryptoKeyVersions.restore`). |
| M5 | ✅ `gcloud kms keys create` in `topictrail-users` as the service account → `PERMISSION_DENIED` (`cloudkms.cryptoKeys.create`). The ring stays empty. |
| M6 | ✅ API run locally with `gcp-kms` and the test ring, plus a real Firebase sign-in: consent `201`, unpause `200`, upload `200`. `users.kms_key_name` is `…/keyRings/topictrail-test/cryptoKeys/user-<uuid>`, and the key is `ENABLED`, `SOFTWARE`, `GOOGLE_SYMMETRIC_ENCRYPTION`. In the database the title is only ciphertext (41 bytes). Through KMS, the title and the URL decrypt back to the uploaded values. |
| M7 | ✅ KMS made unreachable by starting the API with `grpc_proxy` pointing at a closed port. This breaks only the KMS gRPC client; Firebase uses HTTPS and kept working. It needs no admin rights, so we used it instead of the hosts-file edit. Upload → `503`, `code: UNAVAILABLE`, after 11.4 s (the 10 s retry window). The `users` row hash, item count and receipt count were unchanged. The log has two lines, `Cloud KMS decrypt failed: ServiceUnavailable` and `key service unavailable on POST /v1/sync/items`, and no key name and no mention of deletion. |
| M8 | ✅ `docker compose up --build` with no KMS variables: the container has no `TOPICTRAIL_*` variables, `get_kek()` returns `LocalKeyEncryptionKeys`, and migrations and `/health` work. |
| M9 | ✅ Checked 2026-11-18 11:36Z: both M3 keys (`user-07e4487d-…`, `user-91294e76-…`) are `DESTROYED`. The M6 key stays `ENABLED`, as expected. |

**Notes:**
- For M6 the API ran on the project-owner account's ADC, billed to `nomadic-raceway-515009-n8`. It needed one extra grant: **Firebase Authentication Viewer** on `topictrail`, because token verification checks revocation. Remove that grant after the checks; deployment (BAC-54) gives the Cloud Run service account its own access.
- Because KMS and Firebase now sit in different projects, BAC-54 must decide where the production ring lives. If it stays in `nomadic-raceway-515009-n8`, the Cloud Run service account needs the role there and Firebase access on `topictrail`.
- Test data only: the M6 user and item were synthetic and the local database was removed afterwards. The M6 user's key in `topictrail-test` is still active (about $0.06 a month).

**Backup:** Git history.

## 2026-11-15 — Step 6: documents

**Who:** Habib (with Claude Code).

**Why:** Plan step 6: every place that states the KMS design should agree with what was built.

**What changed:**
- `docs/proposals/bac30-privacy-notice/notice-draft.md`: the Decision 6 sentence goes into the deletion bracket, marked as proposed until BAC-42 is built and tested. A review note explains the 24 h period, says the server can't restore, and says the extension's queued data and Firebase sign-in data still need their own wording.
- **Found:** BAC-29 R-12 and its plan said the real adapter would disable the key version before scheduling destruction. Not needed (KMS refuses scheduled versions at once) and not allowed (no `update` permission in the role). BAC-29's spec now has a dated note and a changelog entry.
- `server/app/crypto/kek.py`: the module docstring names `CloudKmsKeyEncryptionKeys` instead of a future adapter.
- `OVERVIEW.md`: BAC-47 is in the specs list, plus a to-do for the KMS setup and the live checks. A top-level `CHANGELOG.md` entry was added.
- Left as they are: the BAC-29 and BAC-33 specs' "only a local KEK exists" lines, which describe the state when they were written. `openapi.yaml` (it names no period) and the report's `Solution.tex` (it says the key is destroyed after "Cloud KMS's scheduled-destruction period") are still correct.
- No class-diagram or schema change (R-17).

**Backup:** Git history.

## 2026-11-15 — Step 5: opt-in live test; `create_key` no longer needs `cryptoKeys.get`

**Who:** Habib (with Claude Code).

**Why:** Plan step 5 (R-16). Writing the live test raised a doubt about `create_key`. For an existing key, it chose between "same user, return it" and "destroyed" from the key's `primary` version. Whether real KMS still reports a primary once that version is scheduled for destruction is not something we have verified. If it doesn't, a destroyed user would get a 503 instead of `KeyDestroyedError`.

**What changed:**
- `app/crypto/gcp_kms.py`: `create_key` now decides from the listed versions. Any enabled version → return the key. All versions scheduled for destruction or destroyed → `KeyDestroyedError`. Anything else → unavailable. `destroy` shares the same `_versions` helper.
- The server no longer calls `get_crypto_key`, so `cloudkms.cryptoKeys.get` is gone from the role. It now has five permissions: R-11, README and plan updated, and M1 says five.
- 2 new unit tests (no `get_crypto_key` call; a disabled-only key counts as unavailable).
- New `tests/test_crypto_gcp_kms_live.py`:
  - 3 guard tests that always run and refuse rings whose id lacks `test`.
  - 3 live tests, skipped unless `TOPICTRAIL_KMS_TEST_KEY_RING` is set: the full flow and shredding (including the version settings and a `destroy_time` 24 h ahead), wrong associated data, and an unknown key.
  - Every key a test creates is destroyed afterwards.

**Checks:**
- `ruff check .` and `ruff format --check .` are clean.
- KMS unit tests: 77 passed. Live test file: 3 passed, 3 skipped (no test ring configured).
- **The live tests have not been run against real KMS yet.** They need a GCP project, the test ring and credentials (M2).

## 2026-11-15 — Step 4: setup and IAM documented

**Who:** Habib (with Claude Code).

**Why:** Plan step 4 (R-11, R-12, R-13). BAC-54 needs the exact commands, and the done-when list in BAC-47 asks for the config and the IAM roles in `server/README.md`.

**What changed:**
- `server/README.md`, *Encryption*: a new *Key backends* subsection (the two backends, the variables, EU locations, credentials, key names, the 24 h deletion period and what it means, the 503 on failure); a *One-time Cloud KMS setup* subsection (enable the API, a production and a test ring, the custom role `topictrailKeyUser` with the six permissions, the binding on the ring only, the Cloud Run variables, how to run the integration test); and a *Cost* subsection.
- The *Environment* line lists the new variables. Stale "Cloud KMS adapter comes with deployment" and "not built yet" wording is removed.
- **Found while writing:** project-level roles are inherited by the ring. If Cloud Run used the default Compute Engine service account, which often has Editor, that would undo the least-privilege role. R-11 now requires a dedicated service account with no project roles, and M1 checks it.
- The setup commands have not been run yet; they are checked in M1–M5.

**Backup:** Git history.

## 2026-11-15 — Step 3: backend choice, 503 answer, orphaned-key log

**Who:** Habib (with Claude Code).

**Why:** Plan step 3 (R-1, R-2, R-8), plus the gap found in step 2.

**What changed:**
- `server/app/config.py`: `TOPICTRAIL_KEK_BACKEND` = `local` (the default) or `gcp-kms`. With `gcp-kms`, `TOPICTRAIL_KMS_KEY_RING` is parsed and checked for the EU, and one backend and client are built per process. Any other value raises the new `ConfigError`; nothing falls back to local. New `clear_kek_cache()` for tests.
- `app/main.py`: `lifespan` calls `get_kek()`, so a bad configuration stops startup instead of failing the first request.
- `app/crypto/gcp_kms.py`: `new_client()`, the one place a real `KeyManagementServiceClient` is built (Application Default Credentials). Tests replace it.
- `app/problems.py`: `KeyServiceUnavailableError` → `503 UNAVAILABLE` problem+json. It logs the method and route only.
- `app/accounts.py`: both "unused key after a lost race" paths go through `_destroy_unused_key`. If KMS is down there, it logs "possible orphaned key <name>" (the same kind of line as the existing unknown-commit case) and answers 503.
- New `tests/test_config_kek.py`: 9 tests.

**Checks:**
- `ruff check .` and `ruff format --check .` are clean.
- `pytest`: 209 passed, 31 skipped, 2 failed. The 2 failures are the Windows-only `test_crypto_kek.py` ones from step 1.
- The PostgreSQL tests (`test_sync_pg.py`, which cover the real race paths) were skipped locally and run in CI.

## 2026-11-15 — Step 2: `CloudKmsKeyEncryptionKeys`

**Who:** Habib (with Claude Code).

**Why:** Plan step 2: the Cloud KMS backend itself (R-3 to R-10, R-14, R-15).

**What changed:**
- `server/app/crypto/gcp_kms.py`: `CloudKmsKeyEncryptionKeys` with `create_key`, `wrap`, `unwrap` and `destroy`.
  - Keys are software keys with no rotation and the fixed 24 h period (`DESTROY_SCHEDULED_DURATION`).
  - Wrap and unwrap send and check CRC32C checksums; a wrap also checks that the response came from this key.
  - It has its own retry loop, injectable clock and sleep, and the client's retries are off. Errors are mapped to the module's errors.
  - Failure logs carry only the method and error type.
- `app/crypto/errors.py`: new `KeyServiceUnavailableError`.
- `app/crypto/__init__.py`: exports the new class and error.
- `tests/test_crypto_gcp_kms.py`: 29 new tests (66 in the file).

**Found while building** (spec updated):
- KMS answers `FAILED_PRECONDITION` for a disabled version as well as a destroyed one. We never disable keys, so both count as destroyed (R-7).
- `INVALID_ARGUMENT` on encrypt can only be a request-checksum failure, so it counts as unavailable, not `DecryptionError` (R-7).
- A missing key ring at `create_key` is a setup fault, so it counts as unavailable, not "unknown key" (R-7).
- Responses that fail the integrity checks are retried like transient errors (R-6, R-8).
- `KeyDestroyedError` and `KeyServiceUnavailableError` raised inside Tink's `parse_encrypted` reach the caller unchanged; they aren't turned into `InvalidWrappedKeyError` (proven by `test_bac29_flow_and_shredding` and `test_outage_during_open_user_is_unavailable`).
- **Open for step 3:** in `accounts.py`, if destroying a race-loser key fails with `KeyServiceUnavailableError`, the request answers 503 but the unused key is not logged as orphaned. Step 3 adds that log line.

**Checks:**
- `ruff check .` and `ruff format --check .` are clean.
- `pytest`: 200 passed, 31 skipped, 2 failed. The 2 failures are the Windows-only `test_crypto_kek.py` ones from step 1.
- Mutation check: changing the destroyed-key mapping to `DecryptionError` and dropping `ServiceUnavailable` from the transient errors made 4 tests fail, as they should. The original was restored afterwards.
- Run locally on Windows 11, Python 3.14.7.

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
