# BAC-54 – Deploy to Google Cloud (EU): requirements

Builds on: BAC-27 (dashboard, Firebase Hosting CSP), BAC-31 (Firebase token verification), BAC-28/BAC-33 (database, migrations, sync), BAC-45 (Cloud Tasks job runner, baked embedding model; PR #48), BAC-47 (Cloud KMS backend; PR #53, blocks this issue).
Needed by: BAC-63 (security review), BAC-65 (team self-testing), BAC-34 flow on the deployed system.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

TopicTrail runs on Google Cloud in an EU region, not only in Docker on our laptops. Both of us can sign in from the dashboard and the extension, capture items, and see them in the deployed dashboard. Background jobs run through Cloud Tasks, and per-user keys live in Cloud KMS. The other person can redeploy by following the README.

Must never happen:
- A resource that stores or processes captured content runs outside the EU.
- Captured content, or a search query, appears in a log line (Cloud Run request log, app log, Cloud Tasks payload).
- A secret (database password, extension key, `.env.local` values) is committed or baked into an image.
- The API's service account can do more than the app needs, e.g. create key rings, change IAM or read other projects.
- The local KEK stand-in is used in production.
- Spending runs on with nobody warned.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-54 | Cloud Run API in an EU region; Cloud SQL PostgreSQL, migrations on deploy; Cloud Tasks queue; Secret Manager; least-privilege service account; KMS backend on; dashboard on Firebase Hosting with the BAC-27 CSP and same-origin API route; production extension build against the deployed API (same extension ID, "load unpacked"); Firebase authorised domains; no captured content in logs; budget alert. Done when: deploy guide, BAC-34 flow works deployed, all resources in EU, changelog entries. |
| Tech stack decision (Decision section) | Stack B: Cloud Run (EU), Cloud SQL PostgreSQL, Cloud KMS + Tink, one key per user, Cloud Tasks, CPU embeddings. NFR-6: captured content never goes to a third-party AI service. |
| BAC-27 (`dashboard/firebase.json`, plan step 4) | CSP with `connect-src 'self'` plus Firebase Auth hosts. The client calls same-origin `/v1`. A `/v1` rewrite was deliberately left out "while no service name, region or implemented endpoint is available". No catch-all rewrite that returns HTML to API calls. |
| BAC-31 (`app/auth.py`) | `FIREBASE_PROJECT_ID`; Admin SDK verifies tokens and checks revocation with Application Default Credentials. Fails closed. |
| BAC-45 (PR #48, `app/jobs/`) | `TOPICTRAIL_JOB_QUEUE=cloudtasks`; Cloud Tasks POSTs to `/internal/jobs/embed-item` and `/internal/jobs/sweep-embeddings` with an OIDC token for a tasks service account; audience `TOPICTRAIL_TASKS_AUDIENCE`. Payloads carry IDs only. The image bakes a ~490 MB model; `HF_HUB_OFFLINE=1`. `logging.json` sets the uvicorn access format `"%(request_line)s"`, which includes the query string. |
| BAC-47 (PR #53, `app/crypto/gcp_kms.py`, server README) | `TOPICTRAIL_KEK_BACKEND=gcp-kms`, `TOPICTRAIL_KMS_KEY_RING=projects/<p>/locations/europe-west1/keyRings/topictrail-users`; only EU locations accepted. The ring, the custom role `topictrailKeyUser` and the grant on the ring are created once per project "by BAC-54". Separate `topictrail-test` ring for integration tests. |
| `openapi.yaml` | `GET /v1/items` takes `q` (search text), `from`, `to`, `topicId` as query parameters. |
| `app/migrate.py` | `python -m app.migrate up` with `DATABASE_URL`; advisory lock, so two runs can't collide. |
| Google Cloud state (2026-11-17) | Firebase project `topictrail`: billing linked on 2026-11-17 to the trial billing account `01C2DD-3ABDC8-16BE0A` (free credits), which is owned by a second Google account of Habib's. That account was given Owner on `topictrail` for this. Project `nomadic-raceway-515009-n8` keeps the BAC-47 test ring (integration tests only). `topictrail-515009` is unused. `gcloud` is installed; the `firebase` CLI is not. |
| CI (`.github/workflows/ci.yml`) | Tests run on `postgres:14`. |

### What the request missed

1. **Search text in logs.** `GET /v1/items?q=…` puts the user's search query in the URL. The app's access log prints the full request line, and Cloud Run's request log records `httpRequest.requestUrl` with the query string. Both would store search queries in Cloud Logging. See R-15 to R-17.
2. **Hosting rewrites need the same project.** A Firebase Hosting rewrite to Cloud Run only reaches a service in the Hosting project, so the server goes in `topictrail` (Decision 1).
3. **The rewrite needs a public service.** Hosting can't call an IAM-protected Cloud Run service, so the service allows unauthenticated invocation. Protection is the app's own Firebase token check, plus the OIDC check on `/internal/jobs/*`. Both already fail closed.
4. **PostgreSQL 14 reaches community end of life in November 2026.** Cloud SQL charges for extended support on versions past their end of standard support. See Decision 4.
5. **Port.** The image listens on 8000; Cloud Run defaults to 8080. Deploy with `--port 8000`.
6. **Hosting has a 60 s limit for requests to Cloud Run.** This is fine for the current endpoints. Jobs don't pass through Hosting.
7. **Linking billing moves Firebase to the Blaze plan.** Free quotas still apply; usage above them is charged to the same trial credit and is covered by the budget alert (R-21).
8. **The sweep needs a scheduler.** BAC-45 runs the embedding sweep at start-up locally. In production it expects BAC-54 to call `/internal/jobs/sweep-embeddings` from Cloud Scheduler (R-12a).
9. **Cloud Build stages the uploaded source in a US bucket by default.** It holds our source code only, with no captured content, so R-1 isn't affected. The build itself runs in `europe-west1`.

## 3. In scope

- One-time setup script and per-deploy script under `server/deploy/`, plus a deploy guide in `server/README.md` and `dashboard/README.md`.
- In project `topictrail`: APIs, Artifact Registry, Cloud SQL, Cloud Run service, Cloud Run job for migrations, Cloud Tasks queue, KMS ring, Secret Manager, service accounts, budget alert, log exclusion.
- `/v1` rewrite in `dashboard/firebase.json`; dashboard deployed to Firebase Hosting.
- Query-free access log in `server/logging.json`.
- Production extension build (`WXT_API_BASE_URL` set to the Hosting origin), loaded unpacked; Firebase authorised domains.
- EU-region and log checks recorded in the feature changelog.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Chrome Web Store release | Never for this project (BAC-64 canceled; we load it unpacked) |
| LLM endpoint on Hugging Face | BAC-58 (summaries) / its own deployment step |
| Topic and summary job queues | Use the same queue; their own issues (BAC-57, BAC-58) add their routes |
| CI/CD auto-deploy on merge | Later, if time allows; manual scripts are enough for two testers |
| Custom domain | Never; `topictrail.web.app` is enough |
| Threat model, dependency audit | BAC-63 |
| Cleaning up `topictrail-515009` (unused) | Later; it has no billing and holds nothing |
| Moving the BAC-47 test ring out of `nomadic-raceway-515009-n8` | Not needed; it serves integration tests only |
| Firebase Auth storing accounts in the US | Already disclosed in the PRD (BAC-30) |

## 5. Requirements

### Region and project

- **R-1** Every regional resource that stores or processes captured content is in `europe-west1`, the region of the BAC-47 rings: Cloud Run service and job, Cloud SQL, Cloud Tasks queue, KMS key ring, Artifact Registry repository. Secret Manager secrets use user-managed replication in that region.
- **R-2** All production resources live in the Firebase project `topictrail` (Decision 1), so the Hosting rewrite and token verification work without cross-project grants.

### API on Cloud Run

- **R-3** The API image is built from `server/Dockerfile` (the model baked in) and stored in Artifact Registry, tagged with the git commit SHA. The deploy refuses a dirty working tree, so every running image matches a commit.
- **R-3a** (added 2026-11-29, BAC-63 S-7) The image installs the server's runtime dependencies from `server/requirements.lock`: every package, including indirect ones, at an exact version with its hashes (`pip install --require-hashes`), then the app with `--no-deps`, and `requirements-nodeps.txt` (BAC-57 R-9a) also with its hashes. So each build installs the versions that were audited, and a changed download is refused. CI installs the same lock before the tests, fails if the lock no longer matches `pyproject.toml`, and runs `pip-audit` on it. Development tools (`.[dev]`) stay unpinned: they are not in the image.
- **R-4** The Cloud Run service runs as a dedicated service account `topictrail-api` with only: Cloud SQL Client, Secret Manager accessor on its own secrets, the BAC-47 `topictrailKeyUser` role on the `topictrail-users` ring only, Cloud Tasks enqueuer on the queue, permission to act as the tasks service account (to sign task OIDC tokens), Firebase Authentication Viewer (token revocation check, BAC-31), and the custom role `topictrailAuthDelete`, which holds only `firebaseauth.users.delete` (account deletion removes the Firebase user, BAC-42 R-5a; added after the BAC-63 security review, finding S-1). It has no Editor or Owner role.
- **R-5** The service is configured with `TOPICTRAIL_KEK_BACKEND=gcp-kms` and `TOPICTRAIL_KMS_KEY_RING` (the production ring), `TOPICTRAIL_JOB_QUEUE=cloudtasks`, `TOPICTRAIL_TASKS_QUEUE` (full queue name), `TOPICTRAIL_WORKER_URL` (the service's own `https://<service>-<project number>.<region>.run.app` URL, which is also the token audience), `TOPICTRAIL_TASKS_SERVICE_ACCOUNT`, `FIREBASE_PROJECT_ID=topictrail`, and `DATABASE_URL` from Secret Manager. The local KEK directory is never set.
- **R-6** Container port 8000; size *proposed* 1 vCPU, 2 GiB, min instances 0, max instances 2, concurrency 20. Revised from the BAC-45 throughput numbers and the cold-start check (M9).

### Database

- **R-7** Cloud SQL for PostgreSQL 16, smallest shared-core tier (*proposed* `db-f1-micro`), with no public authorised networks. Cloud Run connects through the built-in Cloud SQL connector (Unix socket) (Decision 3).
- **R-8** The app connects as a dedicated database user, not `postgres`. Its password is generated, stored only in Secret Manager, and never printed by the scripts.
- **R-9** Migrations run on every deploy as a Cloud Run job (`python -m app.migrate up`) with the same image, before the service gets the new revision. If the migration fails, the service is not updated.
- **R-10** Automated daily backups are on, with retention set explicitly to 7 backups. Point-in-time recovery is off, so no transaction logs are kept beyond the backups. Deletion protection is on. A deleted item stays in backups for at most about 7 days. Its contents are encrypted with the user's KMS key, and deleting an account destroys that key at once (BAC-47). The report and privacy text must state the 7 days (from the BAC-43 spec; the wording goes to BAC-30 and the report).

### Background jobs

- **R-11** One Cloud Tasks queue `topictrail-jobs` in the region, with a bounded retry policy (*proposed* max 5 attempts, back-off 10 s to 5 min).
- **R-12** Tasks call the service with an OIDC token for a separate service account `topictrail-tasks`, the only identity allowed by the BAC-45 OIDC check. A request to `/internal/jobs/*` without that token gets 401 in production.
- **R-12a** A Cloud Scheduler job `topictrail-sweep` in the region calls `POST /internal/jobs/sweep-embeddings` with an OIDC token for `topictrail-tasks`, *proposed* hourly. BAC-45 left this wiring to BAC-54 (`app/jobs/sweep.py`); without it, jobs lost between a commit and the queue call are never retried.
- **R-12b** A Cloud Run job `topictrail-reconcile` runs `python -m app.reconcile` (BAC-42 R-8) with the deployed image, as `topictrail-api`, with the service's `FIREBASE_PROJECT_ID`, KMS settings and `DATABASE_URL` secret, no retries and a 10-minute timeout. A Cloud Scheduler job `topictrail-reconcile` in the region starts it *proposed* hourly at half past, through the Cloud Run Admin API (`jobs/topictrail-reconcile:run`) with an OAuth token for `topictrail-tasks`. That account gets `roles/run.invoker` on this job only. `deploy.sh` updates both on every release, so the job always runs the service's code. Without it, a deletion whose Firebase, KMS or database step failed stays half-done (BAC-63 S-2). A run with a failed account exits 1, so it shows as a failed execution. `TOPICTRAIL_IDENTITY_PEPPER` (BAC-80) must reach the service and this job together, or they write different tombstone hashes. M18 is added by PR #95.

### Dashboard and API route

- **R-13** `dashboard/firebase.json` rewrites `/v1/**` to the Cloud Run service `topictrail-api` in `europe-west1`. There is still no catch-all HTML rewrite, so an unknown `/v1` path returns the API's JSON 404, not `index.html`. `/internal/**` and `/docs` are not routed through Hosting.
- **R-14** The deployed dashboard serves the BAC-27 headers (CSP, `nosniff`, referrer and permissions policy), checked on the live response. The CSP stays `connect-src 'self'` plus the Firebase Auth hosts.
- **R-14a** API responses under `/v1` carry `Cache-Control: private, no-store`, set by the API, so the Hosting CDN never caches them.

### Logs

- **R-15** The app's access log records method, path without query string, and status. It never records query strings, headers, bodies or the client address. If uvicorn's access record has an unexpected shape, a fixed line is logged instead of its arguments. (Latency is in Cloud Run's request log; uvicorn's access record carries none.)
- **R-16** Cloud Run request-log entries whose URL has a query string are dropped by a log exclusion on the `_Default` sink, so search text is never stored. Entries without a query string are kept.
- **R-17** A live check finds no captured title, description or search text anywhere in Cloud Logging for the project after a capture-and-search session (M7).

### Clients

- **R-18** The production extension build uses `WXT_API_BASE_URL=https://topictrail.web.app`, keeps the fixed extension ID from BAC-32, and requests host permission only for that origin. It is loaded unpacked; the build output is not committed.
- **R-19** Firebase Authentication's authorised domains include the Hosting domains. The OAuth consent screen stays in Testing mode with only the two of us as test users.

### Secrets and spending

- **R-20** No secret appears in the repository, the image, the scripts' output, or Cloud Run's plain environment variables. Secrets come from Secret Manager references.
- **R-21** A budget filtered to project `topictrail` sends an email at 50 %, 90 % and 100 % of 186 DKK a month (about €25; the billing account is in DKK). Budget emails go to the billing account's admins, i.e. Habib's billing account. Samuel isn't on it, so Habib forwards any alert to him.

### Guide and scripts

- **R-22** `server/deploy/setup.sh` (one-time) and `server/deploy/deploy.sh` (each release) run in Git Bash and macOS bash, read the project and region from `server/deploy/env` (committed, no secrets), and can be re-run without harm: they skip what already exists.
- **R-23** `server/README.md` and `dashboard/README.md` contain a deploy guide the other person can follow from a fresh laptop: tools to install, IAM roles they need, the commands, how to check it worked, and how to roll back to the previous revision.
- **R-24** Lint, type-check, tests and build pass for all three folders, and `shellcheck` passes on the deploy scripts.

## 6. Decisions (agreed 2026-11-17, Habib)

1. **Project: `topictrail` for everything.** The trial billing account (free credits) was linked to it on 2026-11-17. That account belongs to Habib's second Google account, which was given Owner on `topictrail`. One project keeps the BAC-27 same-origin `/v1` route and needs no cross-project grants. The project was first agreed as `nomadic-raceway-515009-n8` and changed the same day; see `CHANGELOG.md`. Rejected: `nomadic-raceway-515009-n8` for the server (needs CORS, a CSP change and a cross-project grant), and moving Firebase into `nomadic-raceway-515009-n8` (Firebase can't be moved; sign-in would have to be set up again).
2. **Billing: the existing trial billing account**, with a €25 per month budget alert (R-21). Rejected: waiting for education credits, which would put the 2026-11-28 prototype date at risk.
3. **Database connection: Cloud Run's built-in Cloud SQL connector** to an instance with a public IP and no authorised networks (default taken; not raised separately). Rejected: private IP with Direct VPC egress (more setup, no gain for two testers).
4. **PostgreSQL 16 everywhere.** Cloud SQL, CI and docker-compose all move to 16 in this work. Rejected: 14 (end of life November 2026, extended-support charges).
5. **Search text in logs: fixed in our logging** (R-15, R-16), API contract unchanged (default taken). Rejected: changing search to `POST`.
6. **Deploy now from an integration branch** that merges the open server PRs (#48 jobs, #53 KMS, and the others if they merge cleanly). Redeploy from `main` once they are merged. The integration branch is only for deploying, and nothing is merged to `main` from it.
