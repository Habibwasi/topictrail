# Server

The API and background jobs: receives uploads from the extension, stores them encrypted, and computes embeddings, topics and summaries.

**Stack:** Python FastAPI on Cloud Run (EU region), Cloud SQL PostgreSQL, Firebase Authentication, Cloud KMS + Tink (one KMS key per user), Cloud Tasks, CPU embeddings, an open-weight LLM on a managed Hugging Face Inference Endpoint on Google Cloud, operated under our own account (planned, not yet deployed), and BERTopic (k-means as baseline). NFR-6: captured content is never sent to a third-party AI service; the model runs under our control on our cloud boundary.

Design: `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio` (database) and `SyncService` and related classes in the v3 class diagram. The API it implements is specified in `docs/design/api/openapi.yaml`. Implemented so far: `GET /health`, the sync endpoints (BAC-33) and the account endpoints (BAC-42) below, and the chunking and embeddings job (BAC-45).

## Sync endpoints (BAC-33)

`GET`/`PATCH /v1/settings`, `GET`/`POST`/`DELETE /v1/consent` and `POST /v1/sync/items`, as in the contract. Spec: `docs/specs/BAC-33-sync-endpoints/`.

## Delete endpoints (BAC-43)

`DELETE /v1/items/{itemId}` and `POST /v1/items/delete` (`ids`, a date range `from`/`to`, or `all: true`), as in the contract. Each delete raises `archiveGeneration`, so uploads queued before it are rejected as `STALE_GENERATION`. Routes are in `app/api/privacy_routes.py`; `app/services/derived.py` is the hook where topics (BAC-57) and summaries (BAC-58) get marked stale. Spec: `docs/specs/BAC-43-delete-endpoints/`.

- **First request creates the user** (`app/accounts.py`): looked up by verified issuer and Firebase UID, never by email. On the first request the server provisions a key, then inserts the `users` row and the default settings (paused, the 24 default excluded sites) in one transaction. A key whose insert lost a race is destroyed; a key whose commit outcome is unknown is kept and logged by name.
- **One transaction per write, behind the settings-row lock** (`app/repo/users.py: lock_settings`). Uploads, settings changes and consent changes for one user run one at a time, so an upload sees one `archiveGeneration` throughout. Any later code that raises the generation (deletions) must take the same lock.
- **Upload** (`app/services/sync_service.py`): 403 without consent, 409 while paused; then for each item: a known `clientItemId` is accepted again with no change, otherwise stale generation, content type and excluded site are checked in that order. The URL is normalized again on the server, `url_hash` is the user's HMAC, and URL, title and description are encrypted per row and field. The response is built only after the commit.
- **Errors** (`app/problems.py`) are `application/problem+json` with the contract's `code`. Validation errors give the location, never the value; unexpected errors are logged by type and route only (NFR-6). Bodies over 5 MB get 413.
- **Rules without I/O** live in `app/sync/` (URL normalization, exclusion, checks, defaults) and are unit-tested; a test makes sure that folder never imports the database or web framework.

Environment: `DATABASE_URL`, `FIREBASE_PROJECT_ID`, `TOPICTRAIL_IDENTITY_PEPPER` (BAC-42) and `TOPICTRAIL_LOCAL_KEK_DIR` (local key directory, default `.keys`; synthetic data only until the Cloud KMS adapter exists).

## Account endpoints (BAC-42)

`GET /v1/me` and `DELETE /v1/account`, as in the contract. Spec: `docs/specs/BAC-42-account-endpoints/`.

- **Deletion runs in steps, and each one is safe to repeat** (`app/services/privacy_service.py`). (1) Under the settings-row lock, mark `users.deletion_requested_at`; from then on every route except `DELETE /v1/account` answers 401, and every write path checks the mark again after taking the lock. (2) Delete the Firebase account, so every token stops working. (3) Destroy the user's key. (4) In one transaction, write a tombstone and delete the `users` row (the delete cascades). The marked row stays until step 4, so it records that the deletion isn't finished yet.
- **A failed step still answers 202.** The account is already unusable, and the reconciler finishes the deletion: `python -m app.reconcile` (needs `DATABASE_URL`). It is safe to run repeatedly and in parallel (`FOR UPDATE SKIP LOCKED`) and exits with 1 if any deletion still failed. It also removes tombstones older than 24 h. Until BAC-54 schedules it, run it by hand.
- **Tombstones** (`deleted_identities`) hold an HMAC of the Firebase issuer and UID under `TOPICTRAIL_IDENTITY_PEPPER`, never the UID itself. They stop a request whose token was verified just before the deletion from recreating the account. Set the pepper in every deployment. Without it, a development pepper is used and a warning is logged. Losing or changing it only matters for deletions in the last 24 h.
- **Firebase calls** live only in `app/firebase_accounts.py`; tests replace it with a fake (`tests/conftest.py`).

## Chunks and embeddings (BAC-45)

After an upload commits, each newly inserted item gets one `embed_item` job. The job splits the title and description into chunks of at most 256 model tokens with a 32-token overlap, embeds them on the CPU with `intfloat/multilingual-e5-small`, and stores the text, the embedding and a 1-bit copy, all encrypted, in `content_chunks`. Spec: `docs/specs/BAC-45-chunking-and-embeddings/`.

- **The model** (`app/embedding/model.py`, the only module that imports ONNX Runtime) runs on ONNX Runtime with the `tokenizers` library. It adds e5's `passage: `/`query: ` prefixes itself; BAC-56 must use `embed_query` for search text. The Docker image downloads the pinned revision at build time and checks each file's SHA-256 (`scripts/fetch_model.py`). Nothing is downloaded at run time. One process with the model loaded needs about 1 GB of memory.
- **The job** (`app/jobs/embed_item.py`) is idempotent: if the stored chunks already match, it changes nothing. Otherwise it replaces them in one transaction that locks the item. Missing rows, a destroyed key or an undecryptable item end the job without a retry; database or model trouble ends it with a retry. Logs carry the job name, the outcome, a fixed reason and the duration only.
- **The queue** (`TOPICTRAIL_JOB_QUEUE`):
  - `local` (the default, used by Compose) runs jobs on one background thread and runs the sweep once at start-up.
- **Logs:** the image starts uvicorn with `logging.json`, which prints the app's `topictrail.*` loggers at INFO (for example `INFO topictrail.jobs job=sweep outcome=done found=1 queued=1`). Job logs hold only job names, outcomes, counts and durations, never content or IDs (R-17).
  - `cloudtasks` creates Cloud Tasks HTTP tasks, and mounts `POST /internal/jobs/embed-item` and `POST /internal/jobs/sweep-embeddings`. Both accept only a Google OIDC token for the tasks service account.
- **The sweep** (`app/jobs/sweep.py`) queues items that have no chunks of the current model version. That covers lost jobs, items stored before BAC-45, and model changes.
- **Pure rules** (`app/embedding/chunker.py`, `vectors.py`, `fingerprint.py`, `version.py`) import no database, network or model library; a test checks this. CI tests use `FakeEmbedder`.

| Variable | Meaning |
|---|---|
| `TOPICTRAIL_JOB_QUEUE` | `local` (default) or `cloudtasks` |
| `TOPICTRAIL_MODEL_DIR` | Folder holding `onnx/model.onnx` and `onnx/tokenizer.json`; set in the Docker image |
| `TOPICTRAIL_MODEL_THREADS` | ONNX Runtime threads (default: all cores) |
| `TOPICTRAIL_TASKS_QUEUE` | `cloudtasks` only: `projects/…/locations/…/queues/…` |
| `TOPICTRAIL_WORKER_URL` | `cloudtasks` only: this service's `https://` base URL |
| `TOPICTRAIL_TASKS_SERVICE_ACCOUNT` | `cloudtasks` only: the account Cloud Tasks signs its tokens as |
| `TOPICTRAIL_TASKS_AUDIENCE` | `cloudtasks` only, optional: the token audience (default: the worker URL) |

To run the real-model tests outside Docker, download the files once with `python scripts/fetch_model.py <folder>` (about 490 MB), then set `TOPICTRAIL_MODEL_DIR=<folder>` and run `pytest -m model`.

## Firebase token verification (BAC-31 candidate)

Protected FastAPI routes can use `app.auth.require_firebase_identity` to verify a Firebase ID token with the Firebase Admin SDK. Set `FIREBASE_PROJECT_ID` to the intended Firebase project ID and provide Google Application Default Credentials through the runtime; no credential file belongs in this repository. The Admin SDK checks the token against that project and checks revocation. Missing project configuration or unavailable verification service fails closed. Locally, with ADC from `gcloud auth application-default login`, also set `GOOGLE_CLOUD_QUOTA_PROJECT=topictrail`: the revocation check calls the Identity Toolkit API, which refuses user credentials without a quota project, and every request then gets `503`. The same applies to `python -m app.reconcile`, which deletes Firebase accounts.

The dependency returns the verified Firebase `uid` and `iss`; a request body cannot select its identity. The BAC-33 routes use it; creating the `users` row and key on the first verified request is BAC-33's `app/accounts.py`. Account deletion is BAC-42's `DELETE /v1/account` (above). Do not use real user data.

## Encryption

`app/crypto/` (BAC-29) encrypts each user's captured content with their own keys. Each user has a key-encryption key (a Cloud KMS key in production) that wraps their two data keys: AES-256-GCM for the encrypted fields and HMAC-SHA256 for `urlHash`. The wrapped data keys go in `users.wrappedDataKey` and the key name in `users.kmsKeyName`. Every ciphertext is bound to its user, table, row and field. Destroying the key-encryption key blocks future unwrapping of data keys from both the database and its backups (`tests/test_crypto_shredding.py`). A request that already holds a cipher can use it until that request ends. Callers must drop the cipher at the end of each request.

```python
from app.crypto import LocalKeyEncryptionKeys, provision_user, open_user, destroy_user_key

kek = LocalKeyEncryptionKeys(".keys")
key_name, wrapped = provision_user(kek, user_id)  # store both in the users row
cipher = open_user(kek, user_id, key_name, wrapped)
title = cipher.encrypt_str("...", table="content_items", row_id=item_id, field="title")
url_hash = cipher.url_hash(normalized_url)
destroy_user_key(kek, key_name)  # account deletion
```

`LocalKeyEncryptionKeys` is a stand-in for Cloud KMS for development and tests only: it keeps each user's key unencrypted in `.keys/` (git-ignored). Never use it with real user data. The Cloud KMS adapter comes with deployment.

## Commands

Needs Python 3.12 or newer.

```sh
python -m venv .venv
.venv/Scripts/activate              # Windows (macOS/Linux: source .venv/bin/activate)
pip install -e ".[dev]"             # once, and after pulling dependency changes

uvicorn app.main:app --reload       # API at http://localhost:8000 (docs at /docs)
ruff check .                        # lint
ruff format .                       # format (CI runs: ruff format --check .)
pytest                              # tests
```

CI runs ruff and pytest on every pull request (Python 3.12).

## Local database development

The Compose configuration at the repository root provides PostgreSQL 16 (the version Cloud SQL runs, BAC-54) and the API starter. If your local volume was created with PostgreSQL 14 (before 2026-11-17), PostgreSQL 16 refuses to start on it. Reset it once with `docker compose down --volumes`, which deletes the local synthetic data, then run the migrations again. Choose a development-only database password and set `POSTGRES_PASSWORD`. Set `DATABASE_URL` to a PostgreSQL connection URL for database `topictrail`, user `topictrail`, host `db`, port `5432`, using the same password. URL-encode special characters. Keep both values out of Git and shell history. The database uses a Docker-managed named volume and binds its host port to localhost.

```sh
docker compose up --build -d
docker compose run --rm api python -m app.migrate up
curl http://localhost:8000/health
```

The migration command uses SQL files in the checkout (or the Docker image); a standalone wheel does not yet include them. `up` is repeatable and verifies applied checksums. `down` reverses the most recent migration and **deletes its tables and their data**; use it only on a disposable database. Migrations and their ledger changes run in one transaction with an advisory lock.

For real PostgreSQL integration tests, set `BAC28_TEST_DATABASE_URL` to a **dedicated disposable database whose name starts with `bac28_test`**, then run `pytest` from `server/`. Each test creates and removes a temporary schema. Without this variable the database tests are skipped. This includes `tests/test_sync_pg.py` (BAC-33), which runs the real app against such a schema with Firebase replaced by test tokens.

These are development scaffolding: the API health endpoint does not check the database. The sync endpoints use token verification, key provisioning and encryption, with isolation by filtering every query on the verified user. Row-level security, the Cloud KMS adapter and account deletion are not built yet. Do not use real user data. CI runs the Compose startup and migration smoke test; local Docker startup was not tested.

## Deploying (BAC-54)

Everything runs in the Google Cloud project **`topictrail`** (the Firebase project), region **`europe-west1`**. Spec: `docs/specs/BAC-54-deploy-google-cloud/`.

| What | Where |
|---|---|
| Dashboard and API for users | `https://topictrail.web.app` (Firebase Hosting sends `/v1/**` to Cloud Run) |
| API directly | `https://topictrail-api-864664110012.europe-west1.run.app` (also what Cloud Tasks and Scheduler call) |
| Cloud Run | service `topictrail-api`, migrate job `topictrail-migrate` |
| Database | Cloud SQL `topictrail-db`, PostgreSQL 16, `db-f1-micro`, 7 daily backups, no point-in-time recovery |
| Jobs | Cloud Tasks queue `topictrail-jobs`; Scheduler job `topictrail-sweep` (hourly) |
| Keys | KMS ring `topictrail-users` (one key per user); the database URL in Secret Manager `topictrail-database-url` |

All names and sizes are in `deploy/env`. No password or key is in the repository: the database URL exists only in Secret Manager.

### Tools

- **bash**: Git Bash on Windows, or the system bash on macOS or Linux. The scripts also run on macOS's bash 3.2.
- **Google Cloud CLI** (`gcloud`): sign in with `gcloud auth login`, using the Google account that has access to `topictrail`.
- **Firebase CLI** for the dashboard: `npm install -g firebase-tools`, then `firebase login`. If the terminal can't open a browser, run `firebase login --no-localhost`, open the link, and run `firebase login <code>` with the code it shows.
- `git`, `curl` and `openssl`. Git Bash includes all three.

### Access you need

`setup.sh` needs **Owner** on `topictrail`; Habib runs it. To deploy only, ask Habib for these roles on `topictrail`:

- Project-level roles: Viewer, Cloud Run Developer, Cloud Build Editor, Artifact Registry Writer, Cloud Scheduler Admin, Service Usage Consumer, Firebase Hosting Admin and Storage Object Admin. The last one lets Cloud Build upload the source to its staging bucket.
- Service Account User on three accounts:
  - `topictrail-api`, which the service runs as;
  - `topictrail-tasks`, which Scheduler signs its calls as;
  - `864664110012-compute@developer.gserviceaccount.com`, which Cloud Build runs as.

### One-time setup

Habib already ran this on 2026-11-17. It is safe to run again: it creates only what is missing.

```sh
bash server/deploy/setup.sh
```

The project needs a billing account linked first. The script then:
- turns on the APIs;
- creates the Artifact Registry repository, which keeps the 5 newest images;
- creates the two service accounts and their grants;
- creates the KMS ring and its narrow key role;
- creates the Cloud SQL instance, database, user and the database URL secret (the first run takes about 10 minutes);
- creates the Cloud Tasks queue;
- adds a log exclusion that drops request logs with a query string, because search text is in the query;
- sets a budget of 186 DKK a month (about €25), with alerts at 50, 90 and 100 % to the billing account's admins.

### Deploy

Deploy from a clean checkout of the commit you want live, normally an up-to-date `main`:

```sh
git checkout main && git pull
bash server/deploy/deploy.sh
```

The script runs these steps in order:

1. It refuses to run if `server/` has uncommitted changes, so every image matches a commit. The image tag is the commit's first 12 characters.
2. Cloud Build builds the image in `europe-west1`, which takes about 2 minutes. The build also fetches the embedding model. If that commit's image already exists, it is reused.
3. The migrate job runs `python -m app.migrate up` against Cloud SQL. **If a migration fails, the script stops and the service keeps its current revision.** Each migration runs in one transaction, so a failed one changes nothing.
4. A new Cloud Run revision is rolled out with 100 % of traffic.
5. The Scheduler job is created or updated, and `/health` is checked.

**Check it worked:**

```sh
curl -i https://topictrail.web.app/v1/does-not-exist   # 404, application/problem+json, cache-control: private, no-store
curl -i https://topictrail.web.app/v1/settings          # 401 UNAUTHENTICATED without a token
gcloud run services describe topictrail-api --region=europe-west1 --project=topictrail \
  --format='value(status.traffic[0].revisionName,status.traffic[0].percent)'
```

Then sign in on the dashboard, and upload one item with the production extension build (`extension/README.md`).

### Roll back

List the revisions, then send all traffic to the one before:

```sh
gcloud run revisions list --service=topictrail-api --region=europe-west1 --project=topictrail
gcloud run services update-traffic topictrail-api --region=europe-west1 --project=topictrail \
  --to-revisions=<previous-revision>=100
```

Two things to know:
- A rollback changes the code, **not the database**. The older revision must still work with the newer schema, so migrations only add things and never rename or drop them in the same release as the code that stops using them.
- While traffic is pinned to one revision, a later `deploy.sh` creates a new revision but gives it no traffic. After fixing the problem, run `gcloud run services update-traffic topictrail-api --region=europe-west1 --project=topictrail --to-latest`.

### Logs

```sh
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="topictrail-api"' \
  --project=topictrail --limit=50 --format='value(timestamp,severity,textPayload)'
gcloud run jobs executions list --job=topictrail-migrate --region=europe-west1 --project=topictrail
```

Here is what the API logs:
- **Access lines:** the method, the path without its query, and the status, for example `INFO:     GET /v1/items 200`. There is no client address, query string, header or body.
- **Job lines:** the job name, outcome, counts and duration.

Captured content and search text are never logged. Keep it that way when adding log lines.

### Costs and pausing

Cloud Run scales to zero when idle (`MIN_INSTANCES=0`), so it costs almost nothing between tests. The fixed cost is Cloud SQL `db-f1-micro` plus its 10 GB of storage. Our estimate is about 10 USD a month, but Billing → Reports has the real figures. KMS keys, Secret Manager, Cloud Tasks and Scheduler cost cents at our volume. Everything is paid from the trial credit, and the budget alerts by email.

To pause between test rounds, run the commands below. Storage and backups are still billed while paused.

```sh
gcloud sql instances patch topictrail-db --activation-policy=NEVER --project=topictrail   # stop the database
gcloud scheduler jobs pause topictrail-sweep --location=europe-west1 --project=topictrail
```

While paused, the API answers with errors. To resume, run the same two commands with `--activation-policy=ALWAYS` and `resume`.

### Database password

The app's database user is `topictrail_app`. Its password exists only inside the URL in Secret Manager; nobody needs to know it. To change it, or to recover when `setup.sh` reports that the user exists but the secret doesn't, run the following in bash. It never prints the password.

```sh
password="$(openssl rand -hex 24)"
gcloud sql users set-password topictrail_app --instance=topictrail-db --project=topictrail --password="$password"
# If the secret is missing, first: gcloud secrets create topictrail-database-url --replication-policy=user-managed --locations=europe-west1 --project=topictrail
printf '%s' "postgresql://topictrail_app:$password@/topictrail?host=/cloudsql/topictrail:europe-west1:topictrail-db" |
  gcloud secrets versions add topictrail-database-url --data-file=- --project=topictrail
unset password
bash server/deploy/setup.sh    # re-applies the secret grant, if the secret was new
# A new revision reads the new secret version; changing a label forces one without a rebuild.
gcloud run services update topictrail-api --region=europe-west1 --project=topictrail \
  --update-labels=db-password="$(date +%Y%m%d%H%M)"
```

Running instances keep the old URL until they are replaced, and the old password stops working at once. So expect database errors for the minute until the new revision serves. The migrate job reads the secret each time it runs, so it needs nothing. Afterwards, disable the old version with `gcloud secrets versions disable <n> --secret=topictrail-database-url --project=topictrail`.
