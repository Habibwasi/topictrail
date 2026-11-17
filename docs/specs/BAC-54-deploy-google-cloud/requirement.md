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
| Current Google Cloud state (checked 2026-11-17) | Firebase project `topictrail`: no billing linked. Project `nomadic-raceway-515009-n8` ("TopicTrail"): billing account linked, Cloud KMS enabled (BAC-47 live tests). Project `topictrail-515009`: no billing. One open billing account. `gcloud` installed and signed in; `firebase` CLI not installed. |
| CI (`.github/workflows/ci.yml`) | Tests run on `postgres:14`. |

### What the request missed

1. **Search text in logs.** `GET /v1/items?q=…` puts the user's search query in the URL. The app's access log prints the full request line, and Cloud Run's request log records `httpRequest.requestUrl` with the query string. Both would store search queries in Cloud Logging. See R-15 to R-17.
2. **Hosting rewrites need the same project.** A Firebase Hosting rewrite to Cloud Run only reaches a service in the Hosting project. The API runs in `nomadic-raceway-515009-n8` and Hosting stays in `topictrail` (Decision 1). So the BAC-27 "same-origin `/v1`" route can't be used: the dashboard calls the Cloud Run URL cross-origin, which needs CORS and a CSP change. The API also needs a cross-project grant to check token revocation in `topictrail`. See R-13, R-13a, R-14.
3. **The service must be public.** Browsers and the extension can't present a Google IAM identity, so the service allows unauthenticated invocation. Protection is the app's own Firebase token check, plus the OIDC check on `/internal/jobs/*`. Both already fail closed.
4. **PostgreSQL 14 reaches community end of life in November 2026.** Cloud SQL charges for extended support on versions past their end of standard support. See Decision 4.
5. **Port.** The image listens on 8000; Cloud Run defaults to 8080. Deploy with `--port 8000`.
6. **The extension doesn't need CORS.** An extension page with host permission for the API origin isn't subject to CORS, so the allow-list only needs the dashboard origins.

## 3. In scope

- One-time setup script and per-deploy script under `server/deploy/`, plus a deploy guide in `server/README.md` and `dashboard/README.md`.
- Google Cloud project with billing, APIs, Artifact Registry, Cloud SQL, Cloud Run service, Cloud Run job for migrations, Cloud Tasks queue, KMS ring, Secret Manager, service accounts, budget alert, log exclusion.
- Dashboard API base URL setting, CORS allow-list in the API, CSP `connect-src` for the API origin; dashboard deployed to Firebase Hosting in `topictrail`.
- Query-free access log in `server/logging.json`.
- Production extension build (`WXT_API_BASE_URL` set to the deployed origin), loaded unpacked; Firebase authorised domains.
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
| Cleaning up the unused project `topictrail-515009` | Later; it has no billing and holds nothing |
| Moving everything into one project (same-origin `/v1` through Hosting) | Never in this project, unless cross-origin causes real problems (Decision 1) |
| Firebase Auth storing accounts in the US | Already disclosed in the PRD (BAC-30) |

## 5. Requirements

### Region and project

- **R-1** Every regional resource that stores or processes captured content is in `europe-west1`, the region of the BAC-47 rings: Cloud Run service and job, Cloud SQL, Cloud Tasks queue, KMS key ring, Artifact Registry repository. Secret Manager secrets use user-managed replication in that region.
- **R-2** Server resources live in `nomadic-raceway-515009-n8`, which has billing and the BAC-47 test ring (Decision 1). Firebase Authentication and Hosting stay in `topictrail`. The production ring `topictrail-users` is separate from the test ring `topictrail-test`.

### API on Cloud Run

- **R-3** The API image is built from `server/Dockerfile` (the model baked in) and stored in Artifact Registry, tagged with the git commit SHA. The deploy refuses a dirty working tree, so every running image matches a commit.
- **R-4** The Cloud Run service runs as a dedicated service account `topictrail-api` with only: Cloud SQL Client, Secret Manager accessor on its own secrets, the BAC-47 `topictrailKeyUser` role on the `topictrail-users` ring only, Cloud Tasks enqueuer on the queue, permission to act as the tasks service account (to sign task OIDC tokens), and Firebase Authentication Viewer on the `topictrail` project (token revocation check, BAC-31). It has no Editor or Owner role in either project.
- **R-5** The service is configured with `TOPICTRAIL_KEK_BACKEND=gcp-kms` and the production ring, `TOPICTRAIL_JOB_QUEUE=cloudtasks`, `FIREBASE_PROJECT_ID=topictrail`, `TOPICTRAIL_TASKS_AUDIENCE` set to the service URL, `TOPICTRAIL_CORS_ORIGINS`, and `DATABASE_URL` from Secret Manager. The local KEK directory is never set.
- **R-6** Container port 8000; size *proposed* 1 vCPU, 2 GiB, min instances 0, max instances 2, concurrency 20. Revised from the BAC-45 throughput numbers and the cold-start check (M9).
- **R-6a** API responses under `/v1` carry `Cache-Control: private, no-store`.

### Database

- **R-7** Cloud SQL for PostgreSQL, smallest shared-core tier (*proposed* `db-f1-micro`), the major version from Decision 4, no public authorised networks. Cloud Run connects through the built-in Cloud SQL connector (Unix socket) (Decision 3).
- **R-8** The app connects as a dedicated database user, not `postgres`. Its password is generated, stored only in Secret Manager, and never printed by the scripts.
- **R-9** Migrations run on every deploy as a Cloud Run job (`python -m app.migrate up`) with the same image, before the service gets the new revision. If the migration fails, the service is not updated.
- **R-10** Automated daily backups are on (default retention). Deletion protection is on.

### Background jobs

- **R-11** One Cloud Tasks queue `topictrail-jobs` in the region, with a bounded retry policy (*proposed* max 5 attempts, back-off 10 s to 5 min).
- **R-12** Tasks call the service with an OIDC token for a separate service account `topictrail-tasks`, the only identity allowed by the BAC-45 OIDC check. A request to `/internal/jobs/*` without that token gets 401 in production.

### Dashboard and API route

- **R-13** The dashboard reads its API base from `VITE_API_BASE_URL`. Empty means same-origin `/v1`, which keeps the local dev proxy working; the production build sets it to the Cloud Run URL.
- **R-13a** The API allows CORS only for origins listed in `TOPICTRAIL_CORS_ORIGINS` (production: `https://topictrail.web.app`, `https://topictrail.firebaseapp.com`), only for `/v1`, with no credentials mode (the token travels in the `Authorization` header). An unlisted origin gets no `Access-Control-Allow-Origin`. `/internal/**` never gets CORS headers. The default is an empty list.
- **R-14** The deployed dashboard serves the BAC-27 headers (CSP, `nosniff`, referrer and permissions policy), checked on the live response. The CSP `connect-src` adds exactly the Cloud Run origin, no wildcard.

### Logs

- **R-15** The app's access log records method, path without query string, status and duration. It never records query strings, headers, or bodies.
- **R-16** Cloud Run request-log entries whose URL has a query string are dropped by a log exclusion on the `_Default` sink, so search text is never stored. Entries without a query string are kept.
- **R-17** A live check finds no captured title, description or search text anywhere in Cloud Logging for the project after a capture-and-search session (M7).

### Clients

- **R-18** The production extension build uses `WXT_API_BASE_URL` set to the Cloud Run URL, keeps the fixed extension ID from BAC-32, and requests host permission only for that origin. It is loaded unpacked; the build output is not committed.
- **R-19** Firebase Authentication's authorised domains include the Hosting domains. The OAuth consent screen stays in Testing mode with only the two of us as test users.

### Secrets and spending

- **R-20** No secret appears in the repository, the image, the scripts' output, or Cloud Run's plain environment variables. Secrets come from Secret Manager references.
- **R-21** A budget on the billing account warns both of us by email at 50 %, 90 % and 100 % of a *proposed* €25 per month (Decision 2).

### Guide and scripts

- **R-22** `server/deploy/setup.sh` (one-time) and `server/deploy/deploy.sh` (each release) run in Git Bash and macOS bash, read the project and region from `server/deploy/env` (committed, no secrets), and can be re-run without harm: they skip what already exists.
- **R-23** `server/README.md` and `dashboard/README.md` contain a deploy guide the other person can follow from a fresh laptop: tools to install, IAM roles they need, the commands, how to check it worked, and how to roll back to the previous revision.
- **R-24** Lint, type-check, tests and build pass for all three folders, and `shellcheck` passes on the deploy scripts.

## 6. Decisions (agreed 2026-11-17, Habib)

1. **Project: `nomadic-raceway-515009-n8`** for all server resources. It already has billing and Cloud KMS. Firebase Auth and Hosting stay in `topictrail`. Consequences: cross-origin API calls (R-13, R-13a, R-14) and a cross-project Firebase grant (R-4). Rejected: the Firebase project `topictrail` with a same-origin Hosting rewrite (needs billing on `topictrail`).
2. **Billing: the existing billing account** (already linked to the project), with a €25 per month budget alert (R-21). Rejected: waiting for education credits, which would put the 2026-11-28 prototype date at risk.
3. **Database connection: Cloud Run's built-in Cloud SQL connector** to an instance with a public IP and no authorised networks (default taken; not raised separately). Rejected: private IP with Direct VPC egress (more setup, no gain for two testers).
4. **PostgreSQL 16 everywhere.** Cloud SQL, CI and docker-compose all move to 16 in this work. Rejected: 14 (end of life November 2026, extended-support charges).
5. **Search text in logs: fixed in our logging** (R-15, R-16), API contract unchanged (default taken). Rejected: changing search to `POST`.
6. **Deploy now from an integration branch** that merges the open server PRs (#48 jobs, #53 KMS, and the others if they merge cleanly). Redeploy from `main` once they are merged. The integration branch is only for deploying, and nothing is merged to `main` from it.
