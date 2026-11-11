# BAC-33 – Sync endpoints: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-10 — Fix: concurrent first sign-in could return 401

**Who:** Habib (with Claude Code).

**Why:** CI on PR #30 (run 42826529876) failed `test_concurrent_first_requests_create_one_user`: one of 10 concurrent first requests got 401. `insert_user` uses `ON CONFLICT (oauth_provider, oauth_subject) DO NOTHING`, but `users.email` is unique too. When two first requests for the same identity race, PostgreSQL can report the clash on the email index, which `ON CONFLICT` doesn't cover. The resulting `UniqueViolation` was answered as "this email already belongs to another account". This breaks R-2 (concurrent first requests create exactly one user, and all of them get it). The test passed in earlier runs because the race is timing-dependent.

**What changed:** `app/accounts.py`: after a `UniqueViolation`, destroy the unused key as before, then look the identity up again. If the account now exists, the request lost the race, and it gets that account. Only otherwise does it return the 401. New test `test_race_lost_on_the_email_index_returns_the_winner` triggers the email-index case every time. `validation.md` has a new R-2 row. Locally: ruff clean; the PostgreSQL tests run only in CI.

**Backup:** Git history.

## 2026-11-10 — Brought up to date with `main` after #18 and #28 merged

**Who:** Habib (with Claude Code).

**Why:** The blockers BAC-28 (#18) and BAC-31 (#28) are merged, so the code PR (#34) moves from Samuel's branch onto `main` (Decision 5).

**What changed:** Merged `samuel/bac-31-token-verification` (its #37 problem+json fix) and then `main` into the branch. `app/problems.py`: kept this branch's version, which covers #37 and adds what BAC-33 needs; Samuel's new auth tests call `problems.install`. Spec files: kept this branch's versions (with the build-time updates); R-3 and the "what the request missed" list no longer say #11, #18 and #28 are unmerged; plan step 0 and the validation checklist record the merge. Diagrams: merged token by token, keeping both #11/#16's changes (`signOut`, `continuationTimeSec`, `updateSettings`, `failedItems`, `description` in signatures) and this branch's `description` attribute. The defaults test now compares `continuationTimeSec` with the contract directly, since #11 put the default 5 in `openapi.yaml`. `server/README.md`: the BAC-31 section no longer says no route uses the token check.

**Backup:** Git history.

## 2026-11-10 — PostgreSQL tests run in CI (draft PR #34)

**Who:** Habib (with Claude Code).

**Why:** No PostgreSQL on the development machine, so the database tests ran for the first time in CI on draft PR #34 (agreed with Habib).

**What changed:** First run: 163 passed, 1 failed. The failure was in the test, not the code: `test_article_score_is_best_scroll_depth` checked the `description` column of an item uploaded without a description, so `NULL` was the correct value. The test now sends a description. The concurrency, retry, merge, encryption, isolation and failed-commit tests all passed on the first run. Re-run (CI run 42802211316, Ubuntu, Python 3.12, PostgreSQL 14): `ruff` clean, `pytest` **164 passed, 0 skipped, 0 failed**; all five CI jobs green. Still open: manual checks M1–M9 and the code PR (after #18 and #28 merge).

**Backup:** Git history.

## 2026-11-10 — Code written (PostgreSQL tests not yet run)

**Who:** Habib (with Claude Code).

**Why:** Plan steps 0–7, built on `samuel/bac-31-token-verification` (Decision 5).

**What changed:** `app/sync/` (rules), `app/problems.py`, `app/db.py`, `app/config.py`, `app/accounts.py`, `app/repo/`, `app/services/`, `app/api/`, migration 002, `email`/`email_verified` added to `FirebaseIdentity`. Tests: `test_sync_urls.py`, `test_sync_checks.py`, `test_problems.py`, `test_sync_pg.py`, `pg`/`api` fixtures in `conftest.py`. `openapi.yaml` (403 on `PATCH /v1/settings`, `engagementScore` wording, merge rules), the data schema and the class diagram (`text` → `description`) and `server/README.md` updated.

Found while building, spec updated to match:
- An email can already belong to another Firebase identity (`users.email` is unique). The answer is 401 with no account, and the new key is destroyed (R-1). BAC-28 had already flagged that this unique constraint needs revisiting.
- Queued captures can arrive out of order, so a merge keeps the earliest `capturedAt` as well as the latest `lastCapturedAt` (R-17, contract).
- The same `clientItemId` twice in one request is handled and reported once (R-20, contract).
- Starlette re-raises after a catch-all `Exception` handler, so the server would log the full traceback with its message. That would leak content, so a middleware catches unexpected errors and logs only the type and route instead (R-25).
- The BAC-28 migration tests assumed exactly one migration; they now count the migrations.
- `continuationTimeSec` default 5 is in BAC-39's PR #11, not yet in `main`'s contract; the defaults test compares once it is.
- Plan layout simplified: one `routes.py`, consent and settings in `privacy_service.py` (they share the lock, which also makes the planned consent retry unnecessary), one `test_sync_pg.py`.

Results (Windows, Python 3.14): `ruff check` and `ruff format --check` clean; OpenAPI lint valid; `pytest`: 132 passed, 30 skipped (all PostgreSQL tests: no PostgreSQL or Docker on this machine), 2 failed. The 2 failures are `test_crypto_kek.py` umask/file-permission tests that also fail on `main` on Windows; they're unrelated to BAC-33. **Open:** the PostgreSQL tests (`test_sync_pg.py`, adapted `test_migrations.py`) and manual checks M1–M9 haven't run yet.

**Backup:** Git history.

## 2026-11-10 — Decisions agreed

**Who:** Habib (with Claude Code); Samuel reviews in the pull request.

**Why:** The five decisions in section 6 of the draft needed answers before the code.

**What changed:** All five agreed as proposed. (1) Habib builds user provisioning in BAC-33, adding `email` to `FirebaseIdentity`. (2) `text` is renamed to `description` in migration 002, the data schema and the class diagram. (3) Article `engagementScore` is the best scroll depth, *proposed* until BAC-9. (4) `PATCH /v1/settings` refuses `trackingPaused: false` without consent (403). (5) The spec goes in its own PR; the code builds on `samuel/bac-31-token-verification`, and its PR opens after #18 and #28 are merged. Section 6 retitled "Decisions (agreed 2026-11-10)", the plan's risk table and the validation checklist updated to match.

**Backup:** Git history.

## 2026-11-10 — First draft of the spec

**Who:** Habib (drafted with Claude Code); review by Samuel pending.

**Why:** Spec-driven rule: the spec is written and agreed before the code. BAC-33 is next in the sprint; its blockers BAC-28 (PR #18) and BAC-31 (PR #28) are in review.

**What changed:** New `requirement.md` (R-1 to R-28, 5 decisions to confirm), `plan.md` (9 steps, 10 h), `validation.md` (unit, PostgreSQL integration and contract tests; manual checks M1–M9). Findings beyond the Linear text: no issue creates the user and key on first sign-in, and `FirebaseIdentity` has no email (Decision 1); the API says `description` but the schema and class diagram say `text` (Decision 2); `engagementScore` isn't defined for articles (Decision 3); the server must fill in the defaults for `continuationTimeSec` and `excludedSites`; FastAPI's default 422 body echoes captured values (R-25).

**Backup:** Git history.
