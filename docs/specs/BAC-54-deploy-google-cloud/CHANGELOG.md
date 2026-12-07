# BAC-54 – Deploy to Google Cloud (EU): change log

## 2026-12-03 — Deploy: migrations failed on line endings

**Who:** Samuel.

**Why:** Deploying main (fcc5320) on 2026-12-03 stopped at the migrations job with "Applied migration has changed: 001_initial"; the service kept its revision. The earlier images were built from a Windows checkout, where `text=auto` turns the SQL files into CRLF, so production's ledger holds checksums of CRLF files. A build from a macOS checkout has LF files, which hash differently although the SQL is the same.

**What changed:**
- `server/app/migrate.py`: an applied migration matches its ledger checksum as it is, or with LF or CRLF line endings; any other change is still rejected. New ledger rows are written as before.
- `server/tests/test_migrations.py`: applying CRLF files and then checking LF files passes; a real edit still fails.
- `.gitattributes`: `server/migrations/*.sql` keep LF in every checkout.
- `server/README.md` and BAC-28 `validation.md` say the same. The OVERVIEW to-do that named this problem is removed.

**Deployed meanwhile (2026-12-03, 22:00 UTC):** so BAC-65 could go ahead, main (fcc5320) was deployed from a checkout with `core.eol=crlf`, which gives the migration files the same bytes as the earlier images (checked file by file against the 745616e build source). The tag of the first, LF-built image was removed so `deploy.sh` built again. Migrations 001 to 007 matched, 008 was applied, and revision `topictrail-api-00007-d4f` serves all traffic. `/health` answers 200; the hosting headers and the API's 404 are as in `dashboard/README.md`; `/v1/items` without a token answers 401. The dashboard was published from the same commit. A manual run of `topictrail-reconcile` finished with 0 deletions and 0 failures (M19), and the sweep and reconciler schedules are enabled. Later the same evening the Secret Manager secret `topictrail-signup-allowlist` was created (BAC-42 R-19, BAC-82) with the four Google accounts that had already signed up, Samuel's two and Habib's two, as Samuel decided. `deploy.sh` ran again with the same image, and revision `topictrail-api-00008-vl9` reads the list; `/health` answers 200. The addresses are only in the secret, not in this repository. The database wasn't changed by hand. Once this PR is merged, a normal checkout deploys again.

**Backup:** Git history.

## 2026-11-29 — BAC-79: run the deletion reconciler every hour (BAC-63 S-2)

**Who:** Samuel.

**Why:** BAC-63 finding S-2: nothing ran `python -m app.reconcile` in production, so an account deletion whose Firebase, KMS or database step failed would stay half-done. BAC-42 left the schedule to BAC-54.

**What changed:**
- BAC-54 `requirement.md`: new R-12b. `plan.md` (deploy step) and `validation.md` (manual check M19, definition of done) match.
- `server/deploy/deploy.sh`: after the service, creates or updates the Cloud Run job `topictrail-reconcile` (same image, `topictrail-api`, the service's Firebase and KMS settings, the database secret), grants `topictrail-tasks` `roles/run.invoker` on that job only, and creates or updates the Scheduler job `topictrail-reconcile` (hourly at half past) that starts it through the Cloud Run Admin API.
- `server/deploy/env`: `RECONCILE_JOB`, `RECONCILE_SCHEDULER_JOB`, `RECONCILE_SCHEDULE`.
- `server/README.md`: the reconciler in the resources table and the pause commands.

**Backup:** Git history.

## 2026-11-29 — Server dependencies installed from a lock file (BAC-63 S-7, BAC-83)

**Who:** Samuel.

**Why:** The image ran `pip install .` on version ranges with no lock file, so every build could resolve versions other than the audited ones (BAC-63 finding S-7). Open question 1 of BAC-63 asked whether to fix it now; this takes the fix the findings propose, and it can be dropped if Habib prefers to accept the risk.

**What changed:**
- `server/requirements.lock`: the 85 runtime packages (71 before BAC-57's topic packages from PR #102 were merged in) at exact versions with hashes, from `uv pip compile` for Linux x86-64 and Python 3.12. `pip-audit` finds no known vulnerability in them.
- `server/Dockerfile`: installs the lock with `--require-hashes`, then the app with `--no-deps`. `requirements-nodeps.txt` (`bertopic`, BAC-57 R-9a) now carries its PyPI hashes and is installed with `--require-hashes` too. `.gcloudignore` comment updated.
- CI (`server` job): installs the lock before the tests, checks that the regenerated lock equals the committed one, runs `pip-audit` on it.
- BAC-54 `requirement.md` R-3a, a `validation.md` row; `server/README.md` says how to update the lock.

**Backup:** Git history.

## 2026-11-28 — The API service account can delete Firebase users (BAC-63 S-1)

**Who:** Samuel.

**Why:** The BAC-63 security review read the deployed IAM policy. `topictrail-api` holds Firebase Authentication Viewer, which has `firebaseauth.users.get` but not `firebaseauth.users.delete`. `DELETE /v1/account` deletes the Firebase user as its first step (BAC-42 R-5a), so in production that step would be refused, the row would stay marked, and the user's KMS key would not be destroyed. No account has been deleted in production yet, so nothing is stuck.

**What changed:**
- `server/deploy/env` and `setup.sh`: a custom role `topictrailAuthDelete` with only `firebaseauth.users.delete`, granted to `topictrail-api` on the project. The Admin role was not used, because it also allows creating and updating users.
- `requirement.md` R-4 lists the role; `validation.md` has the new check M18 (delete a throwaway account end to end).
- `server/tests/test_deploy_iam.py` reads the two files and fails if the role, its single permission or the grant is missing.
- `server/README.md` says to run `setup.sh` again once to add the role.

**Still to do (owner):** run `bash server/deploy/setup.sh` against `topictrail`, then M18. The review changed no deployed configuration.

## 2026-11-17 — Open items handed over in Linear

**Who:** Habib (with Claude Code).

**What changed:**
- **M7's search half** (search text never in the logs) can't run until search exists, so it is now a done-when item in **BAC-55**, with the exact check.
- The 7-day backup retention of deleted items (R-10) must be stated in the privacy notice and the report. BAC-30 is already Done, so this became the new issue **BAC-74**.

BAC-54 stays In Progress until the PRs are merged, the service runs a `main` commit, and M12 passes.

## 2026-11-17 — Redeploy with BAC-41; M3 passes

**Who:** Habib (with Claude Code).

**What changed:** Habib merged the BAC-41 code (#57) into `habib/bac-54-integration` at `d64864c`, after BAC-43 (#50).
- **Checks before deploying:** ruff was clean. `pytest` against a throwaway PostgreSQL 16 gave 446 passed and 8 skipped, plus the 2 known Windows-only `test_crypto_kek.py` failures.
- **Deploy:** `deploy.sh` built `api:d64864cd6313` (1 min 36 s). The migrate execution `topictrail-migrate-jdm9x` applied `004_items_browse_index`, and revision `topictrail-api-00002-z2b` serves 100 %. The dashboard was unchanged, so it was not redeployed.

**M3 (item list): Pass.**
- Without a token, `GET /v1/items?limit=50` and `GET /v1/items/{id}` through Hosting return 401 problem+json; before this deploy, the list returned 404.
- Signed in on `https://topictrail.web.app`, Habib saw the two items captured earlier. The log shows `GET /v1/items 200` at 15:22:59Z and 15:23:50Z, with no query string.
- That completes M3. M7's search half (BAC-55) and M12 (Samuel, asked on #55) are still open.

## 2026-11-17 — Deploy access for Samuel (for M12)

**Who:** Habib (with Claude Code).

**What changed:** Samuel's Google account has the roles listed in `server/README.md` → "Access you need" on `topictrail`:
- Viewer, Cloud Run Developer, Cloud Build Editor, Artifact Registry Writer, Cloud Scheduler Admin, Service Usage Consumer, Firebase Hosting Admin and Storage Object Admin;
- Service Account User on `topictrail-api`, `topictrail-tasks` and the Compute Engine default account.

He has no Owner role, so he can't run `setup.sh`. M12 checks whether these roles are enough. Any missing role is added both here and in the README.

## 2026-11-17 — Step 7: deploy guides

**Who:** Habib (with Claude Code).

**Why:** R-23: the other person must be able to deploy, check and roll back without help.

**What changed:**
- `server/README.md` gains "Deploying (BAC-54)": resources and URLs, tools, the IAM roles a deployer needs, setup, deploy, how to check it worked, rollback (including that a later deploy gets no traffic while traffic is pinned), logs, costs and pausing, and "Database password". `setup.sh` already pointed to these sections.
- `dashboard/README.md`: the outdated "Hosting has no API rewrite" paragraph is replaced, and it gains build, `firebase deploy`, a headers check and a rollback.
- `extension/README.md`: production build with `.env.production.local`.
- `dashboard/.gitignore`: `.firebase` (the Firebase CLI's deploy cache).
- `OVERVIEW.md`: the trial-credit to-do is removed (billing is linked); the BAC-54 to-dos are replaced by the deployed state and what is still open.
- `plan.md`: steps 6 and 7 are marked done.

**Not yet proven:** the IAM role list is checked when Samuel deploys from the guide (M12).

## 2026-11-17 — Step 6: remaining manual checks

**Who:** Habib (with Claude Code). Also on 2026-11-17, BAC-41 (the list endpoint) was reassigned from Samuel to Habib.

- **M1:** `setup.sh` re-run against the live project: every section reported "exists" or re-applied the same grant, nothing was created, exit 0. **Pass.**
- **M2:** Cloud Run service and migrate job, Cloud SQL (`europe-west1`, zone `europe-west1-b`), Tasks queue, KMS ring, Artifact Registry, Scheduler job and the secret's single replica are all in `europe-west1`. **Pass.** Note: no `--backup-location` is set, so Cloud SQL keeps backups in its default multi-region for the instance (EU). No backup exists yet to show it; the first runs at 02:00.
- **M11:** at project level, `topictrail-api` has only `roles/cloudsql.client` and `roles/firebaseauth.viewer`, and `topictrail-tasks` has nothing. `topictrailKeyUser` holds exactly the 5 BAC-47 permissions and is bound on the ring only, so there's no `cloudkms.keyRings.create` anywhere. **Pass.** This was checked from the policy. "Create a ring as that account" was not tried, because a ring that got created can never be deleted.
- **M13:** on a throwaway branch with `999_m13_broken.up.sql` (`SELECT 1/0`), `deploy.sh` built `api:1a15f32926e9`. Execution `topictrail-migrate-svfhn` failed with `psycopg.errors.DivisionByZero`, and the script stopped with "migrations failed; the service was not changed" (exit 1). Afterwards, revision `topictrail-api-00001-ldh` still served 100 % on `api:0a1c1ba7667f`, and `/v1` through Hosting still answered. **Pass.** Cleanup: the migrate job was pointed back at `api:0a1c1ba7667f`, the broken image was deleted from Artifact Registry, and the branch was deleted.
- **M14:** budget `topictrail`, 186 DKK, filtered to project `864664110012`, thresholds 50/90/100 %. **Pass.** The billing account also has an older budget "TopicTrail" (1500 DKK, whole account) that BAC-54 didn't create; it is left as it is.
- **M15:**
  - The plain env vars are names and settings only, and `DATABASE_URL` is a `secretKeyRef` to `topictrail-database-url:latest`.
  - `docker history` of `api:0a1c1ba7667f` has no password, database URL or secret.
  - Inside the image there are no `.env*`, key or credentials files: the only `.pem` files are the system CA bundle. No `postgresql://user:pw@` string is present, and the environment holds no password or KEK.
  - **Pass.**

**Still open:** M12 (Samuel follows the guide, after step 7), M7's search half (BAC-55), and M3's item list (BAC-41). `dashboard/.firebase/` (the Firebase CLI's deploy cache) appeared untracked after the Hosting deploy; it is added to `.gitignore` in step 7.

## 2026-11-17 — Step 6: dashboard deployed; end-to-end checks

**Who:** Habib (with Claude Code). Dashboard deployed with `firebase deploy --only hosting` from `habib/bac-54-integration` at `ed9e104`. The extension was built with `WXT_API_BASE_URL=https://topictrail.web.app`, in a git-ignored `.env.production.local`, and loaded unpacked by Habib.

**Results:**
- **M10 (Hosting half):** `https://topictrail.web.app/v1/does-not-exist` → the API's 404 `application/problem+json` with `cache-control: private, no-store`. `/v1/settings` without a token → 401 `UNAUTHENTICATED`. The rewrite reaches Cloud Run. **Pass.**
- **M3 (headers):** `/` serves the BAC-27 CSP, HSTS, `nosniff`, Referrer-Policy and Permissions-Policy. **Pass.** The item list can't be shown yet (see below).
- **M16:** Firebase Auth authorised domains are `localhost`, `topictrail.firebaseapp.com` and `topictrail.web.app`. **Pass.**
- **M17:** Cloud Scheduler ran `topictrail-sweep` with its OIDC token at 12:38:45Z: `job=sweep outcome=done found=0 queued=0`. The hourly runs at 13:00 and 14:00 also succeeded. **Pass.**
- **M4 (upload):** the extension signed in, saved consent (`POST /v1/consent 201`, `PATCH /v1/settings 200`) and uploaded two items (`POST /v1/sync/items 200` at 14:23:13Z and 14:24:15Z). **Pass.**
- **M5:** each upload queued a Cloud Tasks job that reached the worker URL with its OIDC token: `job=embed_item outcome=done reason=stored`. The first took 14.4 s, loading the model on a fresh instance; the second took 163 ms. Queue state is `RUNNING`. **Pass.**
- **M6:** KMS key `user-a4ea1fa2-…` (ENCRYPT_DECRYPT, primary ENABLED) was created on the `topictrail-users` ring at the first upload. **Pass.**
- **M7 (part):**
  - The access log shows `GET /v1/items 404` with no query string.
  - No request-log entry for `/v1/items?limit=50` exists in the last hour, so the exclusion dropped it.
  - No log line since 12:00Z contains `q=`, `youtube.com` or `watch?v`.
  - Search text itself can't be tried until search exists (BAC-55).
- **M9:** an instance started from zero at 14:19:44Z; its startup probe passed at 14:19:50Z (about 6 s), and the first request was served. **Pass.**

**Found:** the dashboard shows no items. `GET /v1/items` returns 404 because the list endpoint doesn't exist yet. It is **BAC-41** (assignee Samuel, Todo), which no branch implements. This is not a deploy fault. M3's item list is re-checked after BAC-41 is merged and redeployed.

## 2026-11-17 — Step 6: first deploy (API live); budget corrected

**Who:** Habib (with Claude Code). Deployed from the local integration branch `habib/bac-54-integration` at `0a1c1ba` (steps 1–5 + #53 + #50/#49).

**`setup.sh` (third run, exit 0):** created Cloud SQL `topictrail-db` (POSTGRES_16, `db-f1-micro`, `europe-west1-b`, status RUNNABLE), database `topictrail`, user `topictrail_app`, secret `topictrail-database-url` (version 1), Cloud Tasks queue `topictrail-jobs`, log exclusion `run-requests-with-query` on `_Default`, and the budget. Existing resources were skipped, as designed (R-22).

**Budget found wrong and fixed:** the billing account is in **DKK**, so `BUDGET_AMOUNT=25` became 25 DKK (about €3.35). Updated the live budget to 186 DKK (`gcloud billing budgets update`); `env` now says `BUDGET_AMOUNT=186` with the currency noted. R-21 updated.

**`deploy.sh` (exit 0):** Cloud Build in `europe-west1` built `api:0a1c1ba7667f` in 1 min 43 s. The migrate job `topictrail-migrate` (execution `topictrail-migrate-khm94`) completed. Service revision `topictrail-api-00001-ldh` serves 100 % at `https://topictrail-api-864664110012.europe-west1.run.app` (the computed URL matched). Scheduler job `topictrail-sweep` created; `/health` answered.

**First live checks (direct to Cloud Run):**
- M10 (part): `GET /v1/does-not-exist` → 404 `application/problem+json`, `cache-control: private, no-store`. `GET /v1/settings` without a token → 401 `UNAUTHENTICATED` with `no-store`. `/health` → 200 with no `cache-control`. **Pass.** The Hosting half waits for the dashboard deploy.
- M8: `POST /internal/jobs/embed-item` and `/sweep-embeddings` without a token → 401; with a bogus bearer token → 401. **Pass.** (A POST with no body at all gets 411 from Google's front end before reaching the app.)
- R-15 in production: the access line reads `INFO:     POST /internal/jobs/sweep-embeddings 401`, with no client address.

## 2026-11-17 — Step 6: `setup.sh` stopped at Cloud SQL; point-in-time recovery turned off

**What happened:** The second `setup.sh` run created the APIs, the Artifact Registry repository (cleanup on, dry run off), both service accounts with their grants (`cloudsql.client`, `firebaseauth.viewer`, act-as on `topictrail-tasks`), the KMS ring `topictrail-users` and the role `topictrailKeyUser` (exactly the 5 BAC-47 permissions) bound on the ring. It then stopped at Cloud SQL: `--retained-transaction-log-days only valid when transaction logs are enabled ... use --enable-point-in-time-recovery for Postgres`.

**Decision:** point-in-time recovery stays off (`--no-enable-point-in-time-recovery`). Daily backups (7 kept) are enough for two testers, and fewer copies of deleted data exist. `BACKUP_LOG_DAYS` is removed and R-10 updated.

## 2026-11-17 — Step 6: first `setup.sh` run stopped at its first check; fixed

**Who:** Habib (with Claude Code).

**What happened:** `setup.sh` stopped at once with "gcloud is not signed in", although it was. Nothing was created.

**Cause (observed):** `lib.sh` exported `MSYS_NO_PATHCONV=1`. gcloud's own Git Bash wrapper relies on path conversion, and with it off, Python failed with "can't open file 'C:\c\Users\...\gcloud.py'". So every gcloud call failed, and the account check read an empty value. A second problem showed up at the same time: under Git Bash, gcloud ends its lines with CRLF, so a captured value such as the project number would carry a `
` into the Cloud Run URL.

**Fix:** removed the export (none of our arguments start with `/`), and `g()` strips `
` from gcloud's output (`pipefail` keeps gcloud's exit status). Checked read-only: the account, `service_url` (`https://topictrail-api-864664110012.europe-west1.run.app`, no `
`) and the billing account read correctly. `shellcheck` is clean.

## 2026-11-17 — Backup retention set explicitly (from BAC-43)

**Who:** Habib (with Claude Code).

**Why:** Merging the BAC-43 branch for the first deploy surfaced its note for BAC-54: deleted items stay in Cloud SQL backups until those expire, so retention must be a known, stated value.

**What changed:** `setup.sh` creates the instance with `--retained-backups-count=7` and `--retained-transaction-log-days=7` (new `BACKUP_COUNT` and `BACKUP_LOG_DAYS` in `env`). R-10 now states the 7-day bound. It also notes that the report and privacy text (BAC-30) must say it. `shellcheck` is clean.

**Integration branch for the first deploy** (local only, Decision 6): `habib/bac-54-integration` = this branch + #53 (BAC-47 KMS) + #50/#49 (BAC-43 delete endpoints). The conflicts were in `main.py` (both start-up calls kept, KMS check first; both routers kept), `pyproject.toml` (both dependency sets), `test_migrations.py`, `CHANGELOG.md` and `OVERVIEW.md` (both sides kept). #52 (BAC-42 account endpoints) conflicts in 10 files with #43 and #47, so it's left out, and the first deploy has no `GET /v1/me` or `DELETE /v1/account` yet.

## 2026-11-17 — Step 5: deploy scripts (written, not yet run)

**Who:** Habib (with Claude Code).

**Why:** Every resource has to be created the same way for both of us, and safe to re-run (R-22).

**What changed:**
- New `server/deploy/env` (names and sizes only), `lib.sh` (helpers; every `gcloud` call is pinned to the project and runs `--quiet`), `setup.sh` (8 one-time sections, each creating its resource only if missing) and `deploy.sh` (clean-tree check → Cloud Build in `europe-west1` → migrate job with `--wait` → service → Scheduler sweep → `/health`). New `server/.gcloudignore`. New CI step: `shellcheck` on the scripts.
- `setup.sh` generates the database password with `openssl rand -hex 24`, passes it once to `gcloud sql users create`, and pipes the full `DATABASE_URL` into Secret Manager. It never prints it. If the user exists but the secret doesn't, it stops instead of making a second password.
- The IAM grants follow R-4. Only `cloudsql.client` and `firebaseauth.viewer` are at project level, because they can't be scoped further. The KMS role is on the ring, the enqueuer role on the queue, the secret accessor on the secret, and "act as" on the tasks account.

**Found while writing:**
- PostgreSQL 16 on Cloud SQL defaults to the Enterprise Plus edition, which has no shared-core tiers, so the script passes `--edition=ENTERPRISE`. Without it, `db-f1-micro` would be refused.
- The app reads `TOPICTRAIL_WORKER_URL`, `TOPICTRAIL_TASKS_QUEUE` and `TOPICTRAIL_TASKS_SERVICE_ACCOUNT` (BAC-45 `cloud_tasks.py`), and the audience defaults to the worker URL. The spec had named only `TOPICTRAIL_TASKS_AUDIENCE`, so R-5 is corrected.
- Cloud Run URLs are deterministic (`https://<service>-<project number>.<region>.run.app`). The worker URL is computed before the first deploy, so no second pass is needed, and `deploy.sh` stops if the service doesn't report that URL.
- The production sweep needs a caller: BAC-45 left Cloud Scheduler to BAC-54. New R-12a and check M17.
- Budget emails go only to the billing account's admins, so R-21 now says Habib forwards alerts to Samuel. The amount is in the billing account's currency.
- `gcloud artifacts repositories set-cleanup-policies` has no `--no-dry-run` (found by checking every flag against `--help` on Cloud SDK 593.0.0). Leaving out `--dry-run` means the policy really deletes.
- Cloud Build stages the uploaded source in a US bucket by default. That's source code only, so it doesn't affect R-1; noted in requirement section 2.

**Results:** `shellcheck` clean (koalaman/shellcheck:stable). `bash -n` OK on both scripts. All 52 gcloud flags used were found in `--help`. `gcloud meta list-files-for-upload server` lists only the app, migrations, scripts, Dockerfile, `logging.json`, `pyproject.toml` and the README. **Nothing has been run against Google Cloud yet;** that is step 6.

## 2026-11-17 — Steps 3 and 4: Hosting rewrite; PostgreSQL 16

**Who:** Habib (with Claude Code).

**Why:** The dashboard reaches the API through the same-origin `/v1` route agreed in BAC-27 (R-13). Cloud SQL will run PostgreSQL 16, so tests have to run on 16 too (Decision 4).

**What changed:**
- `dashboard/firebase.json`: one rewrite, `/v1/**` → Cloud Run `topictrail-api` in `europe-west1`. The BAC-27 headers are unchanged. The dashboard has no client-side router, so no SPA fallback is needed, and an unknown path outside `/v1` stays a Hosting 404.
- New `dashboard/.firebaserc` (default project `topictrail`).
- New `dashboard/src/hostingConfig.test.ts` (3 tests). It reads `firebase.json` through Vite's `?raw` import, so no Node types are needed in the app tsconfig.
- `compose.yaml` and the CI `server` service moved from `postgres:14` to `postgres:16`. The `compose-smoke` job uses `compose.yaml`, so it follows.
- Found: Compose keeps data in the named volume `topictrail_pg`, and PostgreSQL 16 refuses to start on a version-14 data directory. `server/README.md` now says to reset it once with `docker compose down --volumes` (local synthetic data only). Neither of our local volumes was touched.
- `docs/specs/BAC-28-backend-database/validation.md`: the "PostgreSQL 14 integration tests" sentence now notes the move to 16. The BAC-33 and BAC-45 records that name 14 are kept as history. No design document names a version.

**Results:**
- Dashboard: `npm run lint` clean, `npm test` 7 passed (3 files), `npm run build` OK.
- Server, against a throwaway `postgres:16` container (16.16), run as CI runs it: `pytest` 266 passed, 5 skipped, 2 failed. The 2 failures are the same Windows-only `test_crypto_kek.py` ones as in step 1. The Postgres-backed tests that step 1 and step 2 skipped all ran and passed on 16.

## 2026-11-17 — Step 2: `no-store` on `/v1`

**Who:** Habib (with Claude Code).

**Why:** The dashboard will reach the API through the Firebase Hosting rewrite, and Hosting's CDN can cache Cloud Run responses that allow it. API responses hold one user's data (R-14a).

**What changed:**
- New `server/app/no_store.py`: a plain ASGI middleware, so it also covers error responses from exception handlers. It sets `Cache-Control: private, no-store` on `/v1` and `/v1/…` only, replacing any existing value. It's registered in `app/main.py`.
- New `server/tests/test_no_store.py` (4 tests): refused request, 422, unknown `/v1` path, and `/health` and `/v1x` left alone.
- Known gap: an unhandled 500 is built by Starlette's outermost layer, so it has no header. Hosting doesn't cache a response without `Cache-Control`, so no change is needed. This is noted in the module docstring.

**Results:** `pytest` 210 passed, 61 skipped (Postgres), 2 failed (the same Windows-only `test_crypto_kek.py` failures as in step 1). `ruff check` and `ruff format --check` are clean.

## 2026-11-17 — Step 1: access log without query strings

**Who:** Habib (with Claude Code).

**Why:** Search text travels in `GET /v1/items?q=…`, and uvicorn's default access line prints the full path with the query, plus the client address. On Cloud Run that line goes to Cloud Logging (R-15).

**What changed:**
- New `server/app/access_log.py` (`AccessFormatter`), which rebuilds the line as `METHOD path status` from uvicorn's access record. It drops the query string and client address, and logs a fixed line if the record has an unexpected shape. `server/logging.json` uses it.
- New `server/tests/test_access_log.py` (4 tests). One starts a real uvicorn with `logging.json` in a subprocess and checks that the search words, an `Authorization` token, a request body title and the client IP are all absent.
- Found while building: `logging.Formatter.format` merges the arguments before `formatMessage` runs, so overriding `formatMessage` crashed on a malformed record. The formatter overrides `format` instead.
- R-15 drops "duration", because uvicorn's access record has none (Cloud Run's request log has latency), and adds "client address". `plan.md` and `validation.md` are updated to match.
- This code branch is stacked on PR #48 (BAC-45), where `logging.json` was introduced.

**Results:** `pytest` 206 passed, 61 skipped (Postgres tests; no local database), 2 failed. The 2 failures are `test_crypto_kek.py` file-permission tests, and they fail the same way on the base branch on Windows; this change doesn't touch them. `ruff check` and `ruff format --check` are clean.

## 2026-11-17 — Project changed to `topictrail`; billing linked

**Who:** Habib decided and granted the access; Claude Code linked billing and updated the spec.

**Why:** `nomadic-raceway-515009-n8` had been picked only because billing was already on it. Keeping the server apart from Firebase meant CORS, a CSP change and a cross-project grant. Moving Firebase there would have meant setting up sign-in again. Linking the same trial billing account to `topictrail` keeps the free credits and avoids both.

**What changed:**
- Google Cloud: Habib gave his second Google account (the owner of the trial billing account) Owner on `topictrail`. Then `gcloud billing projects link topictrail --billing-account=01C2DD-3ABDC8-16BE0A` ran, and `billingEnabled: true` was confirmed. Firebase is now on the Blaze plan.
- Spec: Decision 1 is now `topictrail` for everything. R-2 and R-13 go back to the same-origin `/v1` Hosting rewrite. R-13a (CORS) and the dashboard API-base setting are removed. R-14 keeps the BAC-27 CSP unchanged. R-6a is now R-14a. R-4 has no cross-project grant. R-18 uses `https://topictrail.web.app`.
- `plan.md`: 8 steps, 13 h. `validation.md`: CORS tests replaced by a `no-store` test and a `firebase.json` rewrite test; M3, M10 and M11 back to the single-project form.

## 2026-11-17 — Decisions agreed

**Who:** Habib decided; Claude Code updated the spec.

**Why:** The scripts create billed resources, so project, billing, Postgres version and timing had to be settled first.

**What changed:**
- Project: `nomadic-raceway-515009-n8` for the server (it has billing and KMS); Firebase Auth and Hosting stay in `topictrail`. This replaced the proposed same-origin Hosting rewrite with cross-origin calls. New R-13 (dashboard API base URL), R-13a (CORS allow-list), R-6a (`no-store` moved from Hosting into the API); R-14 now adds the Cloud Run origin to the CSP. R-4 gains Firebase Authentication Viewer on `topictrail`. R-2 and R-18 updated.
- Billing: existing account, €25 per month budget.
- PostgreSQL 16 in Cloud SQL, CI and docker-compose.
- Deploy now from a local integration branch with the open server PRs; redeploy from `main` after #48 and #53 merge.
- Defaults taken without separate questions: Cloud SQL connector over a public IP with no authorised networks; search text kept out of logs by our logging, not by an API change.
- `plan.md` rewritten to 8 steps (15 h); `validation.md` gains CORS and dashboard API-base tests, and M3, M10 and M11 are changed for the two-project setup.

## 2026-11-17 — Spec first written

**Who:** Habib (with Claude Code).

**Why:** BAC-54 needs a deployed system for BAC-63 and BAC-65. Several choices (project, billing, database networking, Postgres version, search text in logs) must be agreed before scripts create real, billed resources.

**What changed:** New `requirement.md` (R-1 to R-24, 6 decisions to confirm, 6 points the issue missed: search text in request logs, Hosting needs the same project, public Cloud Run service, Postgres 14 end of life, port 8000, the 60 s Hosting limit), `plan.md` (7 steps, 14 h), `validation.md` (automated tests for the access log and Hosting config, manual checks M1 to M16).

Google Cloud state at the time of writing: Firebase project `topictrail` has no billing linked; `nomadic-raceway-515009-n8` has billing and Cloud KMS (BAC-47 live tests); `topictrail-515009` is unused.
