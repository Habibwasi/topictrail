# Server

The API and background jobs: receives uploads from the extension, stores them encrypted, and computes embeddings, topics and summaries.

**Stack:** Python FastAPI on Cloud Run (EU region), Cloud SQL PostgreSQL, Firebase Authentication, Cloud KMS + Tink (one KMS key per user), Cloud Tasks, CPU embeddings, an open-weight LLM on a managed Hugging Face Inference Endpoint on Google Cloud, operated under our own account (planned, not yet deployed), and BERTopic (k-means as baseline). NFR-6: captured content is never sent to a third-party AI service; the model runs under our control on our cloud boundary.

Design: `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio` (database) and `SyncService` and related classes in the v3 class diagram. The API it implements is specified in `docs/design/api/openapi.yaml`. So far it is a starter project: one `GET /health` endpoint.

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
