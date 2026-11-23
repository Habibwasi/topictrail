# Server

The API and background jobs: receives uploads from the extension, stores them encrypted, and computes embeddings, topics and summaries.

**Stack:** Python FastAPI on Cloud Run (EU region), Cloud SQL PostgreSQL, Firebase Authentication, Cloud KMS + Tink (one KMS key per user), Cloud Tasks, CPU embeddings, an open-weight LLM on a managed Hugging Face Inference Endpoint on Google Cloud, operated under our own account (planned, not yet deployed), and BERTopic (k-means as baseline). NFR-6: captured content is never sent to a third-party AI service; the model runs under our control on our cloud boundary.

Design: `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio` (database) and `SyncService` and related classes in the v3 class diagram. The API it implements is specified in `docs/design/api/openapi.yaml`. Implemented so far: `GET /health`, and the sync endpoints below (BAC-33).

## Sync endpoints (BAC-33)

`GET`/`PATCH /v1/settings`, `GET`/`POST`/`DELETE /v1/consent` and `POST /v1/sync/items`, as in the contract. Spec: `docs/specs/BAC-33-sync-endpoints/`.

- **First request creates the user** (`app/accounts.py`): looked up by verified issuer and Firebase UID, never by email. On the first request the server provisions a key, then inserts the `users` row and the default settings (paused, the 24 default excluded sites) in one transaction. A key whose insert lost a race is destroyed; a key whose commit outcome is unknown is kept and logged by name.
- **One transaction per write, behind the settings-row lock** (`app/repo/users.py: lock_settings`). Uploads, settings changes and consent changes for one user run one at a time, so an upload sees one `archiveGeneration` throughout. Any later code that raises the generation (deletions) must take the same lock.
- **Upload** (`app/services/sync_service.py`): 403 without consent, 409 while paused; then for each item: a known `clientItemId` is accepted again with no change, otherwise stale generation, content type and excluded site are checked in that order. The URL is normalized again on the server, `url_hash` is the user's HMAC, and URL, title and description are encrypted per row and field. The response is built only after the commit.
- **Errors** (`app/problems.py`) are `application/problem+json` with the contract's `code`. Validation errors give the location, never the value; unexpected errors are logged by type and route only (NFR-6). Bodies over 5 MB get 413.
- **Rules without I/O** live in `app/sync/` (URL normalization, exclusion, checks, defaults) and are unit-tested; a test makes sure that folder never imports the database or web framework.

Environment: `DATABASE_URL`, `FIREBASE_PROJECT_ID`, and the key backend (see *Encryption*): `TOPICTRAIL_KEK_BACKEND` (`local`, the default, or `gcp-kms`), `TOPICTRAIL_KMS_KEY_RING` for `gcp-kms`, and `TOPICTRAIL_LOCAL_KEK_DIR` for `local` (default `.keys`; synthetic data only).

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

### Key backends (BAC-47)

The app picks the key-encryption keys in `app/config.py: get_kek()` from `TOPICTRAIL_KEK_BACKEND`. A bad value stops startup; nothing silently falls back to local.

| `TOPICTRAIL_KEK_BACKEND` | Backend | Use |
|---|---|---|
| `local` (default) | `LocalKeyEncryptionKeys`: each user's key unencrypted in `TOPICTRAIL_LOCAL_KEK_DIR` (default `.keys/`, git-ignored) | Development, Docker, CI, tests. **Synthetic data only.** |
| `gcp-kms` | `CloudKmsKeyEncryptionKeys` (`app/crypto/gcp_kms.py`): one Cloud KMS key per user in the ring `TOPICTRAIL_KMS_KEY_RING` | Deployment, and local runs against the test ring |

`TOPICTRAIL_KMS_KEY_RING` is the full ring name, e.g. `projects/<project>/locations/europe-west1/keyRings/topictrail-users`. Only EU locations are accepted (`europe`, `europe-<region>`, `eur<n>`). Credentials come from Application Default Credentials: the service account on Cloud Run, `gcloud auth application-default login` on a laptop. No key file belongs in the repository.

How the KMS backend behaves:

- **Keys.** Each user's key is `<ring>/cryptoKeys/user-<uuid>`: a software key (`GOOGLE_SYMMETRIC_ENCRYPTION`) with no rotation. Key names can never be deleted from Cloud KMS, so they hold only the internal user UUID. The server refuses any `kmsKeyName` outside the configured ring with `503`, never as "no such key", so a changed ring setting can't make account deletion skip a real key.
- **Deletion.** `destroy_user_key` schedules destruction of every version of the user's key. From that moment KMS refuses to use it, so the user's data and every backup are unreadable at once. After the **scheduled-destruction period of 24 hours** the key material is erased for good. The period is fixed for each key when the key is created (KMS allows 24 h to 120 days). During those 24 hours only an operator with restore rights could undo it; the server has no such right.
- **Deletion is verified.** `destroy` lists the versions again after scheduling them and only returns when none is still usable; otherwise it answers `503` and the deletion is retried.
- **Fresh database only.** Keys made by the local stand-in can't be opened under `gcp-kms` (other key names, other ciphertext format). Switch a database to `gcp-kms` only when it is new or reset; old stand-in rows would answer `503`.
- **Never set `GOOGLE_SDK_PYTHON_LOGGING_SCOPE` on Cloud Run.** It turns on Google client request logging, which can write decrypt responses, i.e. plaintext data keys, to the logs.
- **Failures.** If KMS is down, slow, over quota or refuses our credentials, the request answers `503 UNAVAILABLE`. That never means the account is deleted. Transient errors are retried for up to 10 s. Every KMS request and response is CRC32C-checked.

### One-time Cloud KMS setup

The app creates keys inside an existing ring but never creates rings or changes permissions. Run this once per project (BAC-54 runs it for deployment). Key rings can't be deleted, so keep the test ring separate from the production ring.

```sh
PROJECT=<project id>
REGION=europe-west1                                    # same EU region as Cloud Run
RUN_SA=topictrail-api@$PROJECT.iam.gserviceaccount.com # dedicated service account

gcloud services enable cloudkms.googleapis.com --project $PROJECT
gcloud kms keyrings create topictrail-users --location $REGION --project $PROJECT
gcloud kms keyrings create topictrail-test  --location $REGION --project $PROJECT  # integration tests only

# Exactly what the server needs, nothing more: no restore, update, setIamPolicy or ring rights.
gcloud iam roles create topictrailKeyUser --project $PROJECT \
  --title "TopicTrail per-user key user" --stage GA \
  --permissions cloudkms.cryptoKeys.create,cloudkms.cryptoKeyVersions.list,cloudkms.cryptoKeyVersions.destroy,cloudkms.cryptoKeyVersions.useToEncrypt,cloudkms.cryptoKeyVersions.useToDecrypt

# Granted on the ring only, never on the project.
gcloud kms keyrings add-iam-policy-binding topictrail-users --location $REGION --project $PROJECT \
  --member serviceAccount:$RUN_SA --role projects/$PROJECT/roles/topictrailKeyUser
```

Then set on the Cloud Run service: `TOPICTRAIL_KEK_BACKEND=gcp-kms` and `TOPICTRAIL_KMS_KEY_RING=projects/$PROJECT/locations/$REGION/keyRings/topictrail-users`.

Use a **dedicated** service account with no project-level roles. The default Compute Engine service account often has the project-wide Editor role. Project roles are inherited by the ring, so they would give the server KMS rights beyond this role.

For the integration test, bind the same role on `topictrail-test` to the account you test with. The test is skipped unless `TOPICTRAIL_KMS_TEST_KEY_RING` is set, and it refuses a ring whose id doesn't contain `test`:

```sh
TOPICTRAIL_KMS_TEST_KEY_RING=projects/$PROJECT/locations/$REGION/keyRings/topictrail-test pytest tests/test_crypto_gcp_kms_live.py
```

### Cost

Prices read 2026-11-15: a software key version costs $0.06 a month while it is active. Disabled and scheduled-for-destruction versions also count as active; destroyed versions are free. Operations cost $0.03 per 10,000. With 25 test users and an estimated 1.5 k operations a day each, that is about $1.50 for keys and $3.40 for operations, about **$5 a month**. Each deleted account is billed for another 24 hours at most. Details and assumptions: `docs/specs/BAC-47-cloud-kms-backend/plan.md` §3.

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

These are development scaffolding: the API health endpoint does not check the database. The sync endpoints use token verification, key provisioning and encryption, with isolation by filtering every query on the verified user. Row-level security and account deletion are not built yet. Compose uses the local key backend, so it is for synthetic data only. Do not use real user data. CI runs the Compose startup and migration smoke test; local Docker startup was not tested.
