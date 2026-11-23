# Server

The API and background jobs: receives uploads from the extension, stores them encrypted, and computes embeddings, topics and summaries.

**Stack:** Python FastAPI on Cloud Run (EU region), Cloud SQL PostgreSQL, Firebase Authentication, Cloud KMS + Tink (one KMS key per user), Cloud Tasks, CPU embeddings, an open-weight LLM on a managed Hugging Face Inference Endpoint on Google Cloud, operated under our own account (planned, not yet deployed), and BERTopic (k-means as baseline). NFR-6: captured content is never sent to a third-party AI service; the model runs under our control on our cloud boundary.

Design: `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio` (database) and `SyncService` and related classes in the v3 class diagram. The API it implements is specified in `docs/design/api/openapi.yaml`. Implemented so far: `GET /health`, the sync endpoints below (BAC-33), and the chunking and embeddings job (BAC-45).

## Sync endpoints (BAC-33)

`GET`/`PATCH /v1/settings`, `GET`/`POST`/`DELETE /v1/consent` and `POST /v1/sync/items`, as in the contract. Spec: `docs/specs/BAC-33-sync-endpoints/`.

## Delete endpoints (BAC-43)

`DELETE /v1/items/{itemId}` and `POST /v1/items/delete` (`ids`, a date range `from`/`to`, or `all: true`), as in the contract. Each delete raises `archiveGeneration`, so uploads queued before it are rejected as `STALE_GENERATION`. Routes are in `app/api/privacy_routes.py`; `app/services/derived.py` is the hook where topics (BAC-57) and summaries (BAC-58) get marked stale. Spec: `docs/specs/BAC-43-delete-endpoints/`.

- **First request creates the user** (`app/accounts.py`): looked up by verified issuer and Firebase UID, never by email. On the first request the server provisions a key, then inserts the `users` row and the default settings (paused, the 24 default excluded sites) in one transaction. A key whose insert lost a race is destroyed; a key whose commit outcome is unknown is kept and logged by name.
- **One transaction per write, behind the settings-row lock** (`app/repo/users.py: lock_settings`). Uploads, settings changes and consent changes for one user run one at a time, so an upload sees one `archiveGeneration` throughout. Any later code that raises the generation (deletions) must take the same lock.
- **Upload** (`app/services/sync_service.py`): 403 without consent, 409 while paused; then for each item: a known `clientItemId` is accepted again with no change, otherwise stale generation, content type and excluded site are checked in that order. The URL is normalized again on the server, `url_hash` is the user's HMAC, and URL, title and description are encrypted per row and field. The response is built only after the commit.
- **Errors** (`app/problems.py`) are `application/problem+json` with the contract's `code`. Validation errors give the location, never the value; unexpected errors are logged by type and route only (NFR-6). Bodies over 5 MB get 413.
- **Rules without I/O** live in `app/sync/` (URL normalization, exclusion, checks, defaults) and are unit-tested; a test makes sure that folder never imports the database or web framework.

Environment: `DATABASE_URL`, `FIREBASE_PROJECT_ID`, and `TOPICTRAIL_LOCAL_KEK_DIR` (local key directory, default `.keys`; synthetic data only until the Cloud KMS adapter exists).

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

Protected FastAPI routes can use `app.auth.require_firebase_identity` to verify a Firebase ID token with the Firebase Admin SDK. Set `FIREBASE_PROJECT_ID` to the intended Firebase project ID and provide Google Application Default Credentials through the runtime; no credential file belongs in this repository. The Admin SDK checks the token against that project and checks revocation. Missing project configuration or unavailable verification service fails closed.

The dependency returns the verified Firebase `uid` and `iss`; a request body cannot select its identity. The BAC-33 routes use it; creating the `users` row and key on the first verified request is BAC-33's `app/accounts.py`. Deletion coordination is not built yet. Do not use real user data.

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

The Compose configuration at the repository root provides PostgreSQL 14 and the API starter. Choose a development-only database password and set `POSTGRES_PASSWORD`. Set `DATABASE_URL` to a PostgreSQL connection URL for database `topictrail`, user `topictrail`, host `db`, port `5432`, using the same password. URL-encode special characters. Keep both values out of Git and shell history. The database uses a Docker-managed named volume and binds its host port to localhost.

```sh
docker compose up --build -d
docker compose run --rm api python -m app.migrate up
curl http://localhost:8000/health
```

The migration command uses SQL files in the checkout (or the Docker image); a standalone wheel does not yet include them. `up` is repeatable and verifies applied checksums. `down` reverses the most recent migration and **deletes its tables and their data**; use it only on a disposable database. Migrations and their ledger changes run in one transaction with an advisory lock.

For real PostgreSQL integration tests, set `BAC28_TEST_DATABASE_URL` to a **dedicated disposable database whose name starts with `bac28_test`**, then run `pytest` from `server/`. Each test creates and removes a temporary schema. Without this variable the database tests are skipped. This includes `tests/test_sync_pg.py` (BAC-33), which runs the real app against such a schema with Firebase replaced by test tokens.

These are development scaffolding: the API health endpoint does not check the database. The sync endpoints use token verification, key provisioning and encryption, with isolation by filtering every query on the verified user. Row-level security, the Cloud KMS adapter and account deletion are not built yet. Do not use real user data. CI runs the Compose startup and migration smoke test; local Docker startup was not tested.
