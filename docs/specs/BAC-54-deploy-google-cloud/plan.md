# BAC-54 – Deploy to Google Cloud (EU): plan

Requirements: `requirement.md` (R-1 … R-24). Proof: `validation.md`.
Estimate: 13 h (Linear: 8 points). Each step ends with lint, type-check and tests green.
Decisions agreed 2026-11-17 (`requirement.md` section 6). Everything goes in the Firebase project `topictrail`, region `europe-west1`.

## 1. Target layout

```
server/
  deploy/
    env              # PROJECT, REGION, names; no secrets (R-1, R-2, R-22)
    setup.sh         # one-time: APIs, accounts, IAM, SQL, KMS ring, queue, secrets, budget, log exclusion (R-1, R-4, R-7, R-8, R-10, R-11, R-12, R-16, R-20, R-21)
    deploy.sh        # each release: build, migrate job, service revision (R-3, R-5, R-6, R-9)
    lib.sh           # shared helpers: exists-checks, clean-tree check
  .gcloudignore      # keep .venv, tests, caches out of the Cloud Build upload
  logging.json       # access log without query string (R-15)
  app/access_log.py  # formatter: method, path, status (R-15)
  app/main.py        # no-store on /v1 (R-14a)
  tests/test_access_log.py, tests/test_no_store.py
  README.md          # deploy guide (R-23)
dashboard/
  firebase.json      # /v1/** → Cloud Run rewrite (R-13)
  .firebaserc        # default project topictrail (R-2)
  README.md          # deploy guide (R-23)
extension/README.md  # production build and load unpacked (R-18)
.github/workflows/ci.yml, docker-compose.yml  # postgres:16 (Decision 4); shellcheck (R-24)
```

## 2. Steps

### Step 1 – Query-free access log, test first (1.5 h)
Test: a request `GET /v1/items?q=secret+topic&limit=5` produces one access line containing `GET /v1/items 200` and not `secret`, `topic` or `?`. Implement a uvicorn access formatter that rebuilds the line from method, path (no query) and status. Point `logging.json` at it. (R-15)

### Step 2 – `no-store` on `/v1`, test first (0.5 h)
A small middleware sets `Cache-Control: private, no-store` on every `/v1` response, including errors. `/health` is not affected. (R-14a)

### Step 3 – Hosting rewrite (0.5 h)
Add `"rewrites": [{"source": "/v1/**", "run": {"serviceId": "topictrail-api", "region": "europe-west1"}}]` to `dashboard/firebase.json`; add `.firebaserc` with `topictrail`. Check that the dashboard doesn't need a SPA fallback. If it does, add one that excludes `/v1/**`. The CSP stays as it is. A test reads `firebase.json` and checks the rewrite. (R-13, R-14)

### Step 4 – Postgres 16 (0.5 h)
Move CI and docker-compose to `postgres:16` and run the full server suite against it. (Decision 4, R-7)

### Step 5 – Deploy scripts (3 h)
`server/deploy/env`, `lib.sh`, `setup.sh`, `deploy.sh`, `.gcloudignore`. Each resource is created only if `describe` fails, so re-running is harmless. `setup.sh` order:
1. Check that billing is linked (it is, since 2026-11-17); enable APIs (run, sqladmin, cloudtasks, cloudkms, secretmanager, artifactregistry, cloudbuild, logging, billingbudgets).
2. Artifact Registry Docker repository in the region.
3. Service accounts `topictrail-api`, `topictrail-tasks`; IAM as in R-4 and R-12, resource-level where possible.
4. KMS ring `topictrail-users`, custom role `topictrailKeyUser`, grant on the ring (commands from the BAC-47 README).
5. Cloud SQL `POSTGRES_16`, `db-f1-micro`, database `topictrail`, user `topictrail_app` with a generated password. `DATABASE_URL` (Unix-socket form `postgresql://topictrail_app:<pw>@/topictrail?host=/cloudsql/<conn>`) is piped straight into Secret Manager and never echoed. Deletion protection and backups on.
6. Cloud Tasks queue `topictrail-jobs` with the retry policy.
7. Log exclusion on `_Default`: `resource.type="cloud_run_revision" AND logName:"run.googleapis.com%2Frequests" AND httpRequest.requestUrl:"?"`.
8. Budget, €25 per month, 50/90/100 %.

`deploy.sh`: refuse uncommitted or untracked changes under `server/`. Run `gcloud builds submit server --tag europe-west1-docker.pkg.dev/topictrail/topictrail/api:<sha> --region europe-west1`, skipped if that image already exists. Create or update the Cloud Run job `topictrail-migrate` with that image, and execute it with `--wait`, stopping on failure. Then `gcloud run deploy topictrail-api` with the image, service account, `--port 8000`, Cloud SQL instance, env vars and secret references, `--allow-unauthenticated`, and the sizes from R-6. `TOPICTRAIL_WORKER_URL` is computed from the project number (Cloud Run's deterministic URL), so the first deploy needs no second pass, and the script checks that the service really has that URL. Create or update the Cloud Scheduler job for the sweep (R-12a). Create or update the Cloud Run job `topictrail-reconcile` with the same image and the service's identity, key settings and database secret, grant `topictrail-tasks` `roles/run.invoker` on it, and create or update its hourly Scheduler job, which calls the Cloud Run Admin API with an OAuth token (R-12b). Finish with a `/health` call. Run `shellcheck` on all scripts. (R-1 to R-12b, R-16, R-20 to R-22)

**Done 2026-11-17.** Also `server/.gcloudignore` and a shellcheck step in CI. Artifact Registry keeps the 5 most recent images. Findings while writing it: PostgreSQL 16 defaults to the Enterprise Plus edition, which has no `db-f1-micro`, so `--edition=ENTERPRISE`. The app reads `TOPICTRAIL_WORKER_URL`, `TOPICTRAIL_TASKS_QUEUE` and `TOPICTRAIL_TASKS_SERVICE_ACCOUNT`, and the audience defaults to the worker URL (R-5 corrected). The sweep needed a scheduler (R-12a). Budget emails reach only the billing account's admins (R-21 corrected).

### Step 6 – First deploy from an integration branch (3 h)
Create local branch `habib/bac-54-integration` = this branch + PR #48 + PR #53 (+ #49, #50, #52 if they merge cleanly). Run the full CI checks there. Then run `setup.sh` and `deploy.sh`. Build the dashboard and run `firebase deploy --only hosting --project topictrail`. Check that the Hosting domains are in Firebase Auth's authorised domains. Build the extension with `WXT_API_BASE_URL=https://topictrail.web.app` and load it unpacked. Redeploy from `main` once #48 and #53 are merged. (R-13, R-18, R-19, Decision 6)

### Step 7 – Docs (2 h)
Write the deploy guide in `server/README.md` (setup, deploy, rollback with `gcloud run services update-traffic --to-revisions`, logs, costs, how to pause: scale to zero and stop Cloud SQL) and `dashboard/README.md` (build, `firebase deploy`, headers check). Add the extension production build to `extension/README.md`. Update `OVERVIEW.md`: the billing to-do is done, plus the deployed URLs. If a design document states the region or Postgres version differently, update it; search for the old wording. (R-23)

**Step 6 done 2026-11-17** (deployed from the integration branch; results in `CHANGELOG.md`). **Step 7 done 2026-11-17.** The guides went into the three READMEs, and `OVERVIEW.md` is updated. Additions not in this plan:
- The guide lists the deployer's IAM roles. Cloud Build needs Storage Object Admin, and act-as on the Compute Engine default account it runs as. Scheduler needs act-as on `topictrail-tasks`.
- Pausing stops Cloud SQL with `--activation-policy=NEVER`; Cloud Run already scales to zero.
- Rotating the database password forces a new revision with a label change.
- `dashboard/.firebase/` is git-ignored.

No design document states another region or PostgreSQL version. The PostgreSQL 14 mentions left in the BAC-33 and BAC-45 changelogs record past runs.

### Step 8 – Manual checks in the real runtime (2.5 h)
Run `validation.md` section 3 (M1 to M17) and record the results in `CHANGELOG.md`. Give Samuel IAM access on `topictrail` (Cloud Run Developer, Cloud Build Editor, Artifact Registry Writer, Service Account User on `topictrail-api`, Cloud SQL Viewer, Logs Viewer, Firebase Hosting Admin) and let him follow the guide (M12).

## 3. Risks

| Risk | Handling |
|---|---|
| Cold start with a 490 MB model and Python imports is slow, so the first request times out through Hosting (60 s) | Measure in M9. If it's over about 20 s, set min instances 1 for the test period and note the cost |
| Cloud Build upload is slow or large | `.gcloudignore` excludes `.venv`, `tests`, caches; the model is fetched inside the build, not uploaded |
| `db-f1-micro` runs out of connections or memory | The pool size stays small (max instances × pool ≤ 20); move up one tier if M5 fails |
| The log exclusion filter is wrong and drops nothing, or everything | M7 checks both a query and a non-query request |
| Blaze plan usage above Firebase's free quotas | It comes out of the same trial credit; budget alert (R-21) |
| The integration branch drifts from the PRs under review | Used only for deploying; redeploy from `main` after merging (Decision 6) |
| Trial credit runs out or expires during the evaluation | Budget alert (R-21); the README documents how to pause |
| Samuel's machine differs (macOS bash 3.2) | Scripts avoid bash 4 features; `shellcheck --shell=bash` |
| Firebase popup sign-in breaks under the CSP on the real domain | M3 is run in a clean browser profile |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, the other person has deployed once from the guide, the service runs a `main` commit, and the documents are consistent.
