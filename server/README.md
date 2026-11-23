# Server

The API and background jobs: receives uploads from the extension, stores them encrypted, and computes embeddings, topics and summaries.

**Stack:** Python FastAPI on Cloud Run (EU region), Cloud SQL PostgreSQL, Firebase Authentication, Cloud KMS + Tink (one KMS key per user), Cloud Tasks, CPU embeddings, an open-weight LLM on a managed Hugging Face Inference Endpoint on Google Cloud, operated under our own account (planned, not yet deployed), and BERTopic (k-means as baseline). NFR-6: captured content is never sent to a third-party AI service; the model runs under our control on our cloud boundary.

Design: `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio` (database) and `SyncService` and related classes in the v3 class diagram. The API it implements is specified in `docs/design/api/openapi.yaml`. Implemented so far: `GET /health`, the sync endpoints (BAC-33), the delete endpoints (BAC-43) and the data export (BAC-44) below.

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

## Data export (BAC-44)

`GET /v1/export`: everything stored about the caller, decrypted, as one JSON file (GDPR Art. 15 and 20): account email and creation date, settings, the full consent history, and every item with its description and engagement events. `formatVersion` is `1`; `topics` and `summaries` are empty until BAC-57 and BAC-58. Keys, `url_hash`, `client_item_id`, upload receipts, embeddings and the sign-in identity are left out on purpose (listed in the contract).

- **One read-only snapshot** (`app/services/privacy_service.py: export_data`): `REPEATABLE READ, READ ONLY`, no settings lock, no writes, so it never blocks an upload or delete and never raises `archiveGeneration`. It works without active consent and while paused.
- **Built first, then streamed** (`app/api/privacy_routes.py`): every item is decrypted (key opened once, and only if there is an item) and the whole document encoded before the first byte goes out, so a row that fails to decrypt is a clean `500 INTERNAL`. The bytes are then sent in 1 MiB chunks, past Cloud Run's 32 MiB cap on non-streamed responses. The document shape is in `app/api/export_json.py`, the shared item decryption in `app/services/item_crypto.py`.
- **Download headers:** `Content-Disposition: attachment; filename="topictrail-export-YYYY-MM-DD.json"` (UTC date) and `Cache-Control: private, no-store`. The log line holds counts only: `outcome=exported items=… events=… bytes=… ms=…`.

```
curl -sS -D headers.txt -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8000/v1/export -o export.json
```

Spec: `docs/specs/BAC-44-data-export/`.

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
