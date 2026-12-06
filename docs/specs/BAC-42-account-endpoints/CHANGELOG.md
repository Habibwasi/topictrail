# BAC-42 – Account endpoints: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-03 — BAC-82: the allow-list in production

**Who:** Samuel.

**Why:** After the deploy of main, production let nobody new sign up, because the secret didn't exist (R-19). Samuel decided the list holds the four Google accounts that had already signed up, so either of us can delete an account and sign up again during testing.

**What changed:** Secret Manager secret `topictrail-signup-allowlist` (EU, user-managed replication) with those four addresses, created with the commands in `server/README.md`, "Who can sign up". `deploy.sh` ran again; revision `topictrail-api-00008-vl9` reads it as `TOPICTRAIL_SIGNUP_ALLOWLIST`. No code change. The addresses stay out of this public repository.

**Backup:** Git history.

## 2026-12-02 — BAC-82: the extension says when sign-up is closed

**Who:** Samuel.

**Why:** With the sign-up allow-list (BAC-42 R-19), a Google account that isn't on the list gets `401 SIGNUP_CLOSED`. The extension treated every second `401` as an expired session, so that user was told "Your session has ended. Sign in again." and would loop through sign-in without learning why. The dashboard already shows its own message for this code.

**What changed:**
- BAC-42 `requirement.md` R-19, `plan.md` step 9, `validation.md` (extension tests); BAC-32 `requirement.md` R-10 and its `validation.md` row: the exception for `SIGNUP_CLOSED`.
- `extension/lib/syncClient.ts`: a second `401` whose code is `SIGNUP_CLOSED` fails with that code instead of `SESSION_EXPIRED`.
- `extension/lib/syncScheduler.ts`, `auth.ts`: it signs out like an expired session (no retry, the queue is kept) and leaves the notice `SIGNUP_CLOSED`.
- `extension/entrypoints/popup/SignInScreen.tsx`, `MainScreen.tsx`: "This Google account isn't allowed to use TopicTrail yet."
- `extension/lib/types.ts`, `apiTypes.ts`, `extensionStorage.ts`: the new code and the `SignInNotice` type.

**Backup:** Git history.

## 2026-11-29 — BAC-82: only allowed emails can sign up (BAC-63 S-5)

**Who:** Samuel.

**Why:** BAC-63 finding S-5: any Google account that got past the OAuth consent screen got an account and a KMS key. The consent screen in Testing mode is the only barrier, and it is a console setting that is easy to change. A second barrier belongs in the server.

**What changed:**
- BAC-42 `requirement.md`: new R-19. `plan.md` step 9, `validation.md` (`tests/test_signup.py`, manual check M7).
- `app/config.py`: `signup_allowed(email)` reads `TOPICTRAIL_SIGNUP_ALLOWLIST` (emails, or `*`). Unset, it allows anyone with the local key backend and nobody with Cloud KMS.
- `app/accounts.py`: a first request whose email isn't allowed gets `401 SIGNUP_CLOSED` before a key is made. Existing accounts are never refused. `app/problems.py`: the title.
- `openapi.yaml`: `SIGNUP_CLOSED` in the `Problem` codes and the `401` text.
- `server/deploy/deploy.sh` and `env`: the list comes from the Secret Manager secret `topictrail-signup-allowlist` if it exists (the repository is public, so the emails stay out of it); without it, nobody new can sign up.
- `server/README.md`: "Who can sign up".
- `dashboard/src/api.ts`: `SIGNUP_CLOSED` shows "This Google account isn't allowed to use TopicTrail yet." instead of "session expired".

**Backup:** Git history.

## 2026-11-28 — Step 8: `ACCOUNT_DELETED` for a deleted account (code)

**Who:** Habib.

**Why:** R-17 and R-18 (spec in PR #99).

**What changed:**
- `app/repo/users.py`: `account_gone()` answers `401 ACCOUNT_DELETED`; `app/problems.py` has its title.
- `app/auth.py`: `UserNotFoundError` from `verify_id_token` raises `FirebaseAccountGone` (a subclass of `InvalidFirebaseToken`), which `require_firebase_identity` turns into `401 ACCOUNT_DELETED`. Revoked and invalid tokens and disabled users stay `UNAUTHENTICATED`.
- Tests: `test_auth.py` (each SDK error, and the problem code at the HTTP level); `test_account_pg.py` checks `ACCOUNT_DELETED` for a marked account on every route, a tombstone, and a row deleted mid-request (R-10); `test_sync_pg.py` checks that an unverified email and an email of another account stay `UNAUTHENTICATED`.
- `docs/design/api/openapi.yaml`: `ACCOUNT_DELETED` in the `Problem` codes and enum, in the `Unauthenticated` response, `getMe` and `deleteAccount` (R-18). `server/README.md`: the deletion paragraph names the code.
- Checks: `ruff check`, `ruff format --check` and `pytest` (556 passed against Docker PostgreSQL 16; the two `test_crypto_kek.py` file-mode tests fail on Windows on the base branch too, and pass on the Linux CI). Redocly lint passes. Not yet run: M3 against the real Firebase project.

**Backup:** Git history.

---

## 2026-11-28 — R-17, R-18: `ACCOUNT_DELETED` for a deleted account (spec)

**Who:** Habib.

**Why:** Review of PR #82 (BAC-59 export and account deletion). Every `401` had the code `UNAUTHENTICATED`, so the dashboard treated any `401` from `DELETE /v1/account` as "deleted". A token the server rejects for another reason (e.g. a clock more than 10 s off) would show "Your account was deleted." and sign the user out while the account still exists. After step (a) the Firebase user is gone, so the usual answer is `UserNotFoundError` in `verify_id_token`, not `account_gone()`: both paths need the code.

**What changed:** `requirement.md`: new section with R-17 (which `401`s carry `ACCOUNT_DELETED`, which stay `UNAUTHENTICATED`) and R-18 (contract; the extension needs no change). `plan.md`: step 8. `validation.md`: three rows in `test_account_pg.py`, a new `test_auth.py` table, M3 checks the code. Code and `openapi.yaml` follow in a separate pull request.

**Backup:** Git history.

---

## 2026-11-24 — BAC-42: merged `main` again, migration renumbered to 006

**Who:** Habib (with Claude Code).

**Why:** PR #52 conflicted with `main` after BAC-41 (PR #57, migration `005_items_browse_index`) and BAC-47 (PR #53, Cloud KMS backend) landed.

**What changed:** The tombstone migration is now `006_account_deletion`; its test steps down by name (`down_through`). Conflicts resolved keeping both sides: `app/config.py` (KMS backend choice and the identity pepper), `app/accounts.py` (BAC-47's logged destruction of unused keys is also used when a tombstone stops account creation), `server/README.md` (one environment line, both sections), `notice-draft.md` (BAC-47's bracketed deletion sentence followed by BAC-42's tombstone sentence), `test_migrations.py` and this file. A KMS outage during deletion is a failed step: the request still answers `202` and the reconciler finishes it. Spec `plan.md` and `validation.md` name `006`.

**Backup:** Git history.

---

## 2026-11-23 — Review fixes: identity lock against the resurrection race, Firebase timeout, merge of `main`

**Who:** Habib (with Claude Code).

**Why:** Samuel's review of PR #52 (2026-11-23). Blocking: an identity's first request could find no row and no tombstone (both read before a deletion committed) and then insert a new account after the row was gone, leaving a key nothing reconciles and an email that blocks signing up again. Also: the Firebase call inside the deletion transaction had no timeout, and `get_me` used `assert`.

**What changed:**
- `repo/deleted_identities.py`: `lock(conn, digest)`, a `pg_advisory_xact_lock` on the identity hash. `accounts.py` takes it in the insert transaction and checks the tombstone again (a hit rolls back, destroys the provisioned key and answers `401`); `privacy_service.finish_deletion` takes it before writing the tombstone (R-9).
- `auth.py`: the Firebase Admin app uses `httpTimeout` 10 s (R-5a). `routes.py` `get_me`: an explicit `raise` instead of `assert`.
- Tests: `test_first_request_racing_a_finished_deletion_creates_nothing` and `test_creation_waits_for_a_deletion_holding_the_identity_lock`; both fail without the fix. `test_auth.py` expects the timeout option.
- Merged `main`. `main` now has migrations `003_content_chunks` and `004_embedding_skipped`, so ours is renamed `005_account_deletion` (the deployed database already has 003 and 004); the BAC-45 migration tests step down once more. `privacy_service.py`, `repo/users.py`, `routes.py` and `conftest.py` keep both BAC-43/45 and BAC-42 code.
- `requirement.md` R-5, R-9; `plan.md` steps 1–3; `validation.md` R-9 rows.
- Full server suite against PostgreSQL 16 in Docker: 349 passed, 6 skipped, 2 failed (the known Windows-only `test_crypto_kek.py` ones).

**Still open (review follow-ups, before real users):** schedule the reconciler (BAC-54 blocker) and alert on "account deletion step failed"; a retried DELETE after a finished deletion answers `401`, not `202` (openapi text and R-7 test overstate it); refuse to start without the pepper on Cloud Run; with BAC-47 merged, account deletion must stop skipping `UnknownKeyError` for names outside the ring (BAC-47 now raises `KeyServiceUnavailableError` for those).

**Backup:** Git history.

## 2026-11-17 — Manual checks M1–M6: all passed

**Who:** Habib (with Claude Code).

**Why:** The last open item in `validation.md` section 4. The automated tests replace Firebase with a fake; these checks use the real project `topictrail`.

**Setup:** Docker PostgreSQL 14 (migrations 001–003), the API run locally with Application Default Credentials, the dashboard and a dev build of the extension. Account A (deleted) and account B (bystander) were two real Google accounts.

**Results:**
- **M1:** A's first `GET /v1/me` → `200` with A's email; the row and key were created on that request.
- **M2:** A consented, resumed tracking and uploaded one YouTube item (1 item, 1 event, 1 consent). `DELETE /v1/account` → `202 {deletionRequestedAt}`. Afterwards: no rows for A in any table, 1 tombstone, A's key file replaced by `.destroyed`, A not found in Firebase, B still there.
- **M3:** A's token from before M2 → `401` on `GET /v1/me` and `GET /v1/settings`; no account or key was recreated.
- **M4:** A signed in again with the same Google account: new Firebase UID, new `id`, new key; the old key stayed destroyed.
- **M5:** With the mark set by hand on A's new account, `GET /v1/me` → `401` "This account has been deleted". `python -m app.reconcile`: "1 deletions finished, 0 failed", exit 0; row, key and Firebase account gone, tombstone written. A second run: "0 deletions finished". M5 in `validation.md` now describes this method in place of a breakpoint: setting the mark by hand leaves the same state as a crash after step 1 and is easier to repeat.
- **M6:** B's `GET /v1/me` and `GET /v1/settings` responses were identical to those saved before M2; B's key file is untouched.

**Found on the way:** locally, the Firebase revocation check (`check_revoked=True`) fails with `503` when ADC comes from `gcloud auth application-default login`, because the Identity Toolkit API needs a quota project. Setting `GOOGLE_CLOUD_QUOTA_PROJECT=topictrail` for the API and the reconcile command fixes it; `server/README.md` now says so. Cloud Run's service account doesn't need it.

**Open:** nothing in the spec; the PR needs review.

## 2026-11-17 — Privacy notice: the 24 h identity tombstone

**Who:** Habib (with Claude Code).

**Why:** R-9 keeps a hashed identity for 24 h after deletion, and the BAC-30 notice (merged in #29) did not say so.

**What changed:** `docs/proposals/bac30-privacy-notice/notice-draft.md`, "Your choices and rights": one paragraph on the hashed identifier, why it is kept and for how long, with a bracketed note to confirm the removal schedule once BAC-54 runs the reconciler. `main` merged into the branch; only the top-level `CHANGELOG.md` conflicted, and both sets of entries are kept.

**Open:** manual checks M1–M6.

## 2026-11-15 — CI run on PR #52

**Who:** Habib (with Claude Code).

**Why:** The PostgreSQL tests could not run locally; CI is their first run.

**What changed:** Nothing in the code. Results of CI run 43729683052 (postgres:14): server job `ruff check`, `ruff format --check` clean; `pytest` 191 passed, 0 skipped, 0 failed, including the 19 tests in `test_account_pg.py` and the new migration test. The api-spec, extension, dashboard and compose-smoke jobs also passed.

**Open:** manual checks M1–M6; the privacy notice wording (BAC-30).

## 2026-11-15 — Code written (PostgreSQL tests not yet run)

**Who:** Habib (with Claude Code).

**Why:** Build the agreed spec (plan steps 1 to 6).

**What changed:**
- `server/migrations/003_account_deletion`: the `deleted_identities` table (32-byte HMAC, `deleted_at`) and a partial index on marked `users` rows.
- `app/repo/users.py`: `UserRow` gains `email`, `created_at` and `deletion_requested_at`. `lock_settings` refuses a marked or deleted account with `401` (R-4, R-10). That check is a separate statement after the lock is granted: a join would be re-checked against the old `users` row under READ COMMITTED and could miss the mark. New: `mark_for_deletion`, `claim_marked` (`SKIP LOCKED`), `marked_ids`, `delete_user`. `insert_user` returns `created_at`.
- `app/repo/deleted_identities.py`, `app/firebase_accounts.py`, `app/reconcile.py`: new, as in the plan.
- `app/accounts.py`: marked accounts get `401`, except through `current_user_for_deletion` (R-7); a tombstoned identity isn't recreated (R-9). The race where an account was deleted between the insert and the read-back now answers `401` instead of `503`.
- `app/services/privacy_service.py`: `delete_account` and `finish_deletion`. A missing key (`UnknownKeyError`) is logged and counts as done.
- `app/api/routes.py`: `GET /v1/me`, `DELETE /v1/account`.
- Tests: `tests/test_account_pg.py` (19 PostgreSQL tests), `tests/test_firebase_accounts.py` (4), one migration test; the `api` fixture gets a fake Firebase.
- Docs: `openapi.yaml` (the mark, the retry and re-sign-up behaviour), the data schema (`deleted_identities`, storage-only), `server/README.md`. `plan.md` and `validation.md` now list the CI commands: ruff and pytest, with no mypy, since CI doesn't run it.

**Checks run:** `ruff check` and `ruff format --check` are clean. `pytest` on Windows, without PostgreSQL: 138 passed, 51 skipped (the PostgreSQL tests, which CI runs), 2 failed. The 2 failures are existing BAC-29 tests in `test_crypto_kek.py` (Unix file modes, and removing a temporary file while it is open), which fail on Windows only; this change doesn't touch them. The PostgreSQL tests and the manual checks M1–M6 have **not** been run yet.

**Open:** the CI run; manual checks M1–M6; when BAC-30 fills in the privacy notice, it must say that a hashed identifier is kept for 24 h after account deletion.

## 2026-11-15 — Decisions agreed

**Who:** Habib.

**Why:** The spec is agreed before code (AGENTS.md).

**What changed:** All five proposals in `requirement.md` section 6 were accepted as written: synchronous steps that still answer `202`; the order Firebase account, key, rows; a hashed 24 h identity tombstone; orphaned creation keys left to BAC-47; the reconciler run as a command only. The section is retitled "Decisions (agreed 2026-11-15)".

## 2026-11-15 — Spec first written

**Who:** Habib (with Claude Code).

**Why:** BAC-42 needs an agreed spec before code (AGENTS.md, spec-driven). The account deletion is the core NFR-6 guarantee, and the BAC-28 rules for it (serialise creation and deletion, never destroy a committed account's key, reconcile after crashes) were never turned into requirements.

**What changed:** New `requirement.md` (R-1 to R-16, 5 decisions to confirm), `plan.md` (7 steps, 12 h), `validation.md` (automated tests, manual checks M1–M6). Found while reading the code: an in-flight request could recreate a deleted account (R-9, identity tombstone); the marked `users` row must stay as the to-do record until the last step (R-5); a retried delete would get `401` (R-7).
