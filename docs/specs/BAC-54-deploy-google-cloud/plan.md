# BAC-54 – Deploy to Google Cloud (EU): plan

Requirements: `requirement.md` (R-1 … R-24). Proof: `validation.md`.
Estimate: 15 h (Linear: 8 points). Each step ends with lint, type-check and tests green.
Decisions agreed 2026-11-17 (`requirement.md` section 6). Server resources go in `nomadic-raceway-515009-n8`; Firebase Auth and Hosting stay in `topictrail`. The region is `europe-west1`.

## 1. Target layout

```
server/
  deploy/
    env              # PROJECT, FIREBASE_PROJECT, REGION, names; no secrets (R-1, R-2, R-22)
    setup.sh         # one-time: APIs, accounts, IAM, SQL, KMS ring, queue, secrets, budget, log exclusion (R-1, R-4, R-7, R-8, R-10, R-11, R-12, R-16, R-20, R-21)
    deploy.sh        # each release: build, migrate job, service revision (R-3, R-5, R-6, R-9)
    lib.sh           # shared helpers: exists-checks, clean-tree check
  .gcloudignore      # keep .venv, tests, caches out of the Cloud Build upload
  logging.json       # access log without query string (R-15)
  app/access_log.py  # formatter: method, path, status, duration (R-15)
  app/main.py        # CORS middleware from TOPICTRAIL_CORS_ORIGINS; no-store on /v1 (R-6a, R-13a)
  app/config.py      # cors_origins() (R-13a)
  tests/test_access_log.py, tests/test_cors.py
  README.md          # deploy guide (R-23)
dashboard/
  src/api/…          # base URL from VITE_API_BASE_URL (R-13)
  firebase.json      # CSP connect-src + API origin (R-14)
  .firebaserc        # default project topictrail
  .env.example       # VITE_API_BASE_URL
  README.md          # deploy guide (R-23)
extension/README.md  # production build and load unpacked (R-18)
.github/workflows/ci.yml, docker-compose.yml  # postgres:16 (Decision 4); shellcheck (R-24)
```

## 2. Steps

### Step 1 – Query-free access log, test first (1.5 h)
Test: a request `GET /v1/items?q=secret+topic&limit=5` produces one access line containing `GET /v1/items 200` and not `secret`, `topic` or `?`. Implement a uvicorn access formatter that rebuilds the line from method, path (no query) and status. Point `logging.json` at it. (R-15)

### Step 2 – CORS and no-store, test first (1.5 h)
`config.cors_origins()` parses the comma-separated `TOPICTRAIL_CORS_ORIGINS` (empty by default; only `https://` origins, plus `http://localhost:*` for dev; anything else refused at start-up). Starlette `CORSMiddleware` with those origins, methods `GET, POST, PUT, DELETE`, header `Authorization, Content-Type`, `allow_credentials=False`. A small middleware sets `Cache-Control: private, no-store` on `/v1` responses. Tests: allowed origin gets ACAO; unlisted origin and `/internal/jobs/*` don't; preflight works; no-store present. (R-6a, R-13a)

### Step 3 – Dashboard API base and CSP (1 h)
The dashboard's API client prefixes requests with `import.meta.env.VITE_API_BASE_URL ?? ""`, so empty keeps the dev proxy. Tests for both cases. Production `firebase.json` CSP `connect-src` gains the Cloud Run origin, filled in after the first deploy prints the URL. A test checks that the origin is exact and has no wildcard. Add `.firebaserc` with `topictrail`. (R-13, R-14)

### Step 4 – Postgres 16 (0.5 h)
Move CI and docker-compose to `postgres:16` and run the full server suite against it. (Decision 4, R-7)

### Step 5 – Deploy scripts (3 h)
`server/deploy/env`, `lib.sh`, `setup.sh`, `deploy.sh`, `.gcloudignore`. Each resource is created only if `describe` fails, so re-running is harmless. `setup.sh` order:
1. Check that billing is linked; enable APIs (run, sqladmin, cloudtasks, cloudkms, secretmanager, artifactregistry, cloudbuild, logging, billingbudgets).
2. Artifact Registry Docker repository in the region.
3. Service accounts `topictrail-api`, `topictrail-tasks`; IAM as in R-4 and R-12, resource-level where possible. Grant `roles/firebaseauth.viewer` on project `topictrail` to `topictrail-api`.
4. KMS ring `topictrail-users`, custom role `topictrailKeyUser` (exists if BAC-47 made it), grant on the ring (commands from the BAC-47 README).
5. Cloud SQL `POSTGRES_16`, `db-f1-micro`, database `topictrail`, user `topictrail_app` with a generated password. `DATABASE_URL` (Unix-socket form `postgresql://topictrail_app:<pw>@/topictrail?host=/cloudsql/<conn>`) is piped straight into Secret Manager and never echoed. Deletion protection and backups on.
6. Cloud Tasks queue `topictrail-jobs` with the retry policy.
7. Log exclusion on `_Default`: `resource.type="cloud_run_revision" AND logName:"run.googleapis.com%2Frequests" AND httpRequest.requestUrl:"?"`.
8. Budget, €25 per month, 50/90/100 %.

`deploy.sh`: refuse a dirty tree. Run `gcloud builds submit server --tag europe-west1-docker.pkg.dev/<p>/topictrail/api:<sha>`. Create or update the Cloud Run job `topictrail-migrate` with that image, and execute it with `--wait`, stopping on failure. Then `gcloud run deploy topictrail-api` with the image, service account, `--port 8000`, Cloud SQL instance, env vars and secret references, `--allow-unauthenticated`, and the sizes from R-6. On first deploy, set `TOPICTRAIL_TASKS_AUDIENCE` to the service URL. Run `shellcheck` on all scripts. (R-1 to R-12, R-16, R-20 to R-22)

### Step 6 – First deploy from an integration branch (3 h)
Create local branch `habib/bac-54-integration` = this branch + PR #48 + PR #53 (+ #49, #50, #52 if they merge cleanly). Run the full CI checks there. Then run `setup.sh` and `deploy.sh`. Put the Cloud Run URL into `firebase.json` and the production env files. Build the dashboard and run `firebase deploy --only hosting --project topictrail`. Check that the Hosting domains are in Firebase Auth's authorised domains. Build the extension with `WXT_API_BASE_URL=<run URL>` and load it unpacked. Redeploy from `main` once #48 and #53 are merged. (R-13, R-18, R-19, Decision 6)

### Step 7 – Docs (2 h)
Write the deploy guide in `server/README.md` (setup, deploy, rollback with `gcloud run services update-traffic --to-revisions`, logs, costs, how to pause: scale to zero and stop Cloud SQL) and `dashboard/README.md` (build with `VITE_API_BASE_URL`, `firebase deploy`, headers check). Add the extension production build to `extension/README.md`. Update `OVERVIEW.md`: billing to-do done, deployed URLs, the two-project layout. The design documents that say "same-origin `/v1`" or name the region get the cross-origin setup; search for the old wording. (R-23)

### Step 8 – Manual checks in the real runtime (3 h)
Run `validation.md` section 3 (M1 to M16) and record the results in `CHANGELOG.md`. Give Samuel IAM access (Cloud Run Developer, Cloud Build Editor, Artifact Registry Writer, Service Account User on `topictrail-api`, Cloud SQL Viewer, Logs Viewer on `nomadic-raceway`; Firebase Hosting Admin on `topictrail`) and let him follow the guide (M12).

## 3. Risks

| Risk | Handling |
|---|---|
| Cold start with a 490 MB model and Python imports is slow | Measure in M9. If it's over about 20 s, set min instances 1 for the test period and note the cost |
| Cloud Build upload is slow or large | `.gcloudignore` excludes `.venv`, `tests`, caches; the model is fetched inside the build, not uploaded |
| `db-f1-micro` runs out of connections or memory | The pool size stays small (max instances × pool ≤ 20); move up one tier if M5 fails |
| The log exclusion filter is wrong and drops nothing, or everything | M7 checks both a query and a non-query request |
| The cross-project Firebase grant is missing, so revocation checks fail and every request gets 401 | `setup.sh` grants it; M3 and M4 would show it at once |
| The Cloud Run URL changes | It's stable per service name and region; only a delete and recreate changes it |
| The integration branch drifts from the PRs under review | Used only for deploying; redeploy from `main` after merging (Decision 6) |
| Billing credit runs out during the evaluation | Budget alert (R-21); the README documents how to pause |
| Samuel's machine differs (macOS bash 3.2) | Scripts avoid bash 4 features; `shellcheck --shell=bash` |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, the other person has deployed once from the guide, the service runs a `main` commit, and the documents are consistent.
