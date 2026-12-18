# Server

The API and background jobs: receives uploads from the extension, stores them encrypted, and computes embeddings, topics and summaries.

**Stack:** Python FastAPI on Cloud Run (EU region), Cloud SQL PostgreSQL, Firebase Authentication, Cloud KMS + Tink (one KMS key per user), Cloud Tasks, CPU embeddings, an open-weight LLM on a managed Hugging Face Inference Endpoint on AWS in the EU (Ireland, `eu-west-1`), operated under our own account (planned, not yet deployed), and BERTopic (k-means as baseline). NFR-6: captured content is never sent to a third-party AI service; the model runs on an endpoint operated under our own account. No Hugging Face DPA for the prototype, so summaries are for the team's own self-testing only.

Design: `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio` (database) and `SyncService` and related classes in the v3 class diagram. The API it implements is specified in `docs/design/api/openapi.yaml`. Implemented so far: `GET /health`, the sync endpoints (BAC-33), the delete endpoints (BAC-43), the account endpoints (BAC-42) and the data export (BAC-44) below, the chunking and embeddings job (BAC-45), topics (BAC-57) and summaries (BAC-58).

## Sync endpoints (BAC-33)

`GET`/`PATCH /v1/settings`, `GET`/`POST`/`DELETE /v1/consent` and `POST /v1/sync/items`, as in the contract. Spec: `docs/specs/BAC-33-sync-endpoints/`.

## Delete endpoints (BAC-43)

`DELETE /v1/items/{itemId}` and `POST /v1/items/delete` (`ids`, a date range `from`/`to`, or `all: true`), as in the contract. Each delete raises `archiveGeneration`, so uploads queued before it are rejected as `STALE_GENERATION`. Routes are in `app/api/privacy_routes.py`; `app/services/derived.py` is the hook where topics (BAC-57) get marked stale and summaries (BAC-58) get deleted. Spec: `docs/specs/BAC-43-delete-endpoints/`.

- **First request creates the user** (`app/accounts.py`): looked up by verified issuer and Firebase UID, never by email. On the first request the server provisions a key, then inserts the `users` row and the default settings (paused, the 24 default excluded sites) in one transaction. A key whose insert lost a race is destroyed; a key whose commit outcome is unknown is kept and logged by name.
- **One transaction per write, behind the settings-row lock** (`app/repo/users.py: lock_settings`). Uploads, settings changes and consent changes for one user run one at a time, so an upload sees one `archiveGeneration` throughout. Any later code that raises the generation (deletions) must take the same lock.
- **Upload** (`app/services/sync_service.py`): 403 without consent, 409 while paused; then for each item: a known `clientItemId` is accepted again with no change, otherwise stale generation, content type and excluded site are checked in that order. The URL is normalized again on the server, `url_hash` is the user's HMAC, and URL, title and description are encrypted per row and field. The response is built only after the commit.
- **Errors** (`app/problems.py`) are `application/problem+json` with the contract's `code`. Validation errors give the location, never the value; unexpected errors are logged by type and route only (NFR-6). Bodies over 5 MB get 413.
- **Rules without I/O** live in `app/sync/` (URL normalization, exclusion, checks, defaults) and are unit-tested; a test makes sure that folder never imports the database or web framework.

Environment: `DATABASE_URL`, `FIREBASE_PROJECT_ID`, `TOPICTRAIL_IDENTITY_PEPPER` (BAC-42), and the key backend (see *Encryption*): `TOPICTRAIL_KEK_BACKEND` (`local`, the default, or `gcp-kms`), `TOPICTRAIL_KMS_KEY_RING` for `gcp-kms`, and `TOPICTRAIL_LOCAL_KEK_DIR` for `local` (default `.keys`; synthetic data only).

## Account endpoints (BAC-42)

`GET /v1/me` and `DELETE /v1/account`, as in the contract. Spec: `docs/specs/BAC-42-account-endpoints/`.

- **Deletion runs in steps, and each one is safe to repeat** (`app/services/privacy_service.py`). (1) Under the settings-row lock, mark `users.deletion_requested_at`; from then on every route except `DELETE /v1/account` answers 401 with code `ACCOUNT_DELETED` (as does any token whose Firebase account is gone; other 401s stay `UNAUTHENTICATED`, BAC-42 R-17), and every write path checks the mark again after taking the lock. (2) Delete the Firebase account, so every token stops working. (3) Destroy the user's key. (4) In one transaction, write a tombstone and delete the `users` row (the delete cascades). The marked row stays until step 4, so it records that the deletion isn't finished yet.
- **A failed step still answers 202.** The account is already unusable, and the reconciler finishes the deletion: `python -m app.reconcile` (needs `DATABASE_URL`). It is safe to run repeatedly and in parallel (`FOR UPDATE SKIP LOCKED`) and exits with 1 if any deletion still failed. It also removes tombstones older than 24 h. In production it runs every hour as the Cloud Run job `topictrail-reconcile`; once the identity pepper is set (below), run it by hand only with `gcloud run jobs execute topictrail-reconcile --region=europe-west1 --project=topictrail`, never with only `DATABASE_URL`, which would write tombstones under the development pepper (BAC-80 R-3).
- **Tombstones** (`deleted_identities`) hold an HMAC of the Firebase issuer and UID under `TOPICTRAIL_IDENTITY_PEPPER`, never the UID itself. They stop a request whose token was verified just before the deletion from recreating the account. Set the pepper in every deployment. Without it, a development pepper is used and a warning is logged. Losing or changing it only matters for deletions in the last 24 h. Production: see "Identity pepper (BAC-80)".
- **Firebase calls** live only in `app/firebase_accounts.py`; tests replace it with a fake (`tests/conftest.py`).

## Browse endpoints (BAC-41)

`GET /v1/items` (the caller's items, newest first by first capture, a page at a time) and `GET /v1/items/{itemId}` (one item with its description), as in the contract. Routes in `app/api/browse_routes.py`, rules in `app/services/search_service.py`, the page cursor in `app/browse_cursor.py`. Spec: `docs/specs/BAC-41-browse-endpoints/`.

- **Filters:** `from`/`to` match the first capture (`capturedAt`) only, half-open `[from, to)`, the same rule as deleting a range; `contentType`; `limit` 1 to 100 (default 25). `topicId` answers `422` until topics (BAC-57) exist. `q` searches (BAC-56, below).
- **Paging:** follow `nextCursor` until it is `null`. Ordered by `captured_at` then `id`, served by the index from migration `005`.
- **Decryption:** the user's key is opened once per request, and only if there is a row to decrypt. A row that fails to decrypt answers `500` and logs only its item ID. Another user's item ID answers `404`, the same as an unknown one.

```bash
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8000/v1/items?limit=5"
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8000/v1/items?limit=5&cursor=<nextCursor>"
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8000/v1/items/<id>"
```

## Semantic search (BAC-56)

`GET /v1/items?q=…&mode=SEMANTIC` returns the caller's items ranked by meaning, each with a `score` and the `matchedChunk` (position, title or description, a snippet of at most 300 characters). `mode=KEYWORD` ranks by the words of `q`, and `mode=HYBRID` (the default, also used when `mode` is missing) fuses both. Specs: `docs/specs/BAC-56-semantic-hybrid-search/`, `docs/specs/BAC-55-keyword-search/`.

- **Keyword ranking** (`keyword_rank`, `app/search/keyword.py`): BM25 (`k1` 1.2, `b` 0.75) over the decrypted title (counted twice) and description, per request, in memory. Terms: NFKC, casefold, accents dropped (`å` → `a`; `æ`, `ø` stay), split on anything that isn't a letter or digit, one-letter words dropped unless they are digits; no stemming, no stop words. Every item is a candidate from upload on, embedded or not. Items without a query term are not results; keyword hits carry no `matchedChunk`. Nothing about the words is stored.
- **Keyword cap:** keyword search first counts the candidates (after `from`, `to`, `contentType`); above `KEYWORD_MAX_CANDIDATES` (`app/services/search_service.py`), `KEYWORD` and `HYBRID` answer a fixed `422` that suggests a date range or `mode=SEMANTIC`. Texts are read and decrypted in batches of 500 and dropped once counted. `validation.md` §4 of BAC-55 records the latency and memory that set the cap.
- **Hybrid:** embeds the query first (so a model failure is `503` before any text is read), then fuses keyword and semantic rankings by RRF (`k` = 60). Items found only by keyword have no `matchedChunk`. While embedding jobs finish, the ranking can change between pages.

- **How it ranks** (`semantic_rank` in `app/services/search_service.py`): the query is embedded in this process with `embed_query` and binarized with the model's centre vector. Step 1 decrypts the 1-bit copy of every current chunk of the caller's items that pass the filters and keeps the `K` nearest by Hamming distance. Step 2 decrypts those chunks' float embeddings and scores them by cosine. An item scores its best chunk. Only chunks of the running model version are searched, so items appear once their embedding job has run.
- **Paging:** at most 100 results. Each page re-runs the search; the cursor (`s1.…`) holds only the offset. A list cursor with `q`, or a search cursor without `q`, is `422`.
- **Modes:** every mode goes through `search_service.search`, which builds the candidates, pages and decrypts the same way, so only the ranker differs (`RANKERS`). `RANKERS` maps `KEYWORD` to `keyword_rank`, `SEMANTIC` to `semantic_rank` and `HYBRID` to `hybrid_rank` (Reciprocal Rank Fusion, `app/search/rank.py: fuse_rrf`).
- **Model loading:** the first semantic search loads the model if no embedding job has yet. List requests and `/health` never do. If the model can't be loaded, search answers `503 UNAVAILABLE` and listing still works.
- **Privacy:** the query text and vector are never logged, stored or sent anywhere; the access log drops the query string (BAC-54). Chunk text is decrypted only for the items on the returned page. The pure ranking helpers in `app/search/` import no database, network or model library (a test checks this).
- **Measuring:** `scripts/eval_search.py` runs every available mode on the labelled set in `tests/fixtures/search_eval/` and prints recall@10, MRR and nDCG@10 (FR-5). `scripts/bench_search.py` measures the two-step search's recall against a full float search and its latency for several `K` and corpus sizes; with `--mode KEYWORD` or `--mode HYBRID` it measures keyword and hybrid latency and the memory increase under concurrent searches, one process per size. Both need `BAC28_TEST_DATABASE_URL` and `TOPICTRAIL_MODEL_DIR` (or `--fake` for a smoke run).

```bash
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8000/v1/items?q=rust%20ownership&mode=SEMANTIC&limit=10"
```

| Variable | Meaning |
|---|---|
| `TOPICTRAIL_SEARCH_CANDIDATES` | `K`: chunks the Hamming step keeps for the cosine step (default 400) |

## Topics (BAC-57)

`GET /v1/topics` lists the caller's topics, largest first: `{ id, name, itemCount, isStale, hasSummary, updatedAt }`. `GET /v1/items?topicId=…` lists one topic's items (also with `q`), and every item carries `topicIds`. Spec: `docs/specs/BAC-57-topic-grouping/`.

- **Grouping** (`app/topics/`, pure): an item's vector is the mean of its current chunk embeddings. BERTopic (UMAP to 5 dimensions, HDBSCAN) groups them in production; k-means with `k` by silhouette is the baseline. BERTopic gets our vectors and placeholder documents, never captured text, and no embedding model, so PyTorch is not installed. Names are the top three c-TF-IDF keywords of the members' titles and descriptions (`rust · borrow · ownership`), computed here for both algorithms; no language model.
- **The job** (`app/jobs/regroup_topics.py`) runs per user. It is queued 60 s after an embedding job stored chunks or a delete removed items, one run per burst. It skips work when its input fingerprint is unchanged, clusters outside any transaction, and writes under a per-user advisory lock after checking again. Topic IDs survive a rebuild when the members overlap (Jaccard ≥ 0.5). Under 10 items there are no topics; items that fit no topic, and items beyond the newest 5 000, have `topicIds: []`. One regroup runs at a time per process; a second answers retry.
- **Deletes:** the topics that lost a member are marked stale and lose their name in the delete transaction (`name: null` until the rebuild), so a deleted item's words never outlive it. "Clear all data" deletes every topic.
- **Dependencies:** `pip install --no-deps -r requirements-nodeps.txt` after `pip install -e ".[dev]"` installs `bertopic` without PyTorch. The Docker image compiles numba's code once at build time (`python -m app.topics.warm`), because the first import of UMAP takes about 34 s on one CPU.
- **Privacy:** names are encrypted like other content; logs carry only counts, outcomes and durations.

```bash
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8000/v1/topics"
curl -H "Authorization: Bearer $TOKEN" "http://localhost:8000/v1/items?topicId=<id>"
```

| Variable | Meaning |
|---|---|
| `TOPICTRAIL_TOPIC_ALGORITHM` | `bertopic` (default) or `kmeans` |
| `TOPICTRAIL_REGROUP_DELAY` | Seconds a regroup waits after its first trigger (default 60) |

## Summaries (BAC-58)

`GET`, `POST` and `POST …/expand` on `/v1/topics/{topicId}/summary`, as in the contract. Prompt, output and checks follow `docs/specs/BAC-17-summarization-design/`; storage, job, endpoints and limits follow `docs/specs/BAC-58-summaries/`.

- **Off by default.** Only with `TOPICTRAIL_SUMMARIES_ENABLED=true`, and only for the Firebase UIDs in `TOPICTRAIL_SUMMARY_ALLOWLIST` (comma-separated). Everyone else gets `403 SUMMARIES_DISABLED` on all three routes before anything is read, and the job checks again. There is no Hugging Face DPA, so keep the list to the team's self-testing accounts.
- **Endpoint:** `TOPICTRAIL_SUMMARY_ENDPOINT_URL` (our protected Hugging Face endpoint, `https` only), `TOPICTRAIL_SUMMARY_TOKEN` (Secret Manager in production), `TOPICTRAIL_SUMMARY_MODEL` (`org/model@revision`, which goes into `modelVersion`). With summaries on and any of them missing, the server doesn't start. `app/summary/endpoint.py` is the only code that sends anything out; errors and logs carry the HTTP status and timing only.
- **Request (`POST`):** sets `topics.summary_requested_at` and queues one `summarize_topic` job unless one is pending (a request pending for over 30 minutes counts as lost). `202` either way. 10 per hour per user; expand 60 per minute (in process memory).
- **The job** (`app/jobs/summarize_topic.py`): reads the topic's members' titles and descriptions only (no URLs, IDs or engagement data), segments them, calls the model per segment and once more for the overview, checks every output (one retry), and stores the summary encrypted under the topic lock if the topic is still fresh and has the same members. One job at a time per process; a stale topic waits for its regroup. A waking endpoint (`503`, `429`, timeout) is retried; two invalid outputs, a rejected request or the 270 s budget end the job and keep the old summary.
- **Expand** returns the stored detail tier; it never calls the model.
- **Deleting** an item deletes the summary of its topic in the same transaction, cited or not (BAC-17 R-14a); the regroup that follows queues the rebuild. A regroup that only adds items keeps the summary with `isStale: true`.
- **Mock endpoint:** `python scripts/mock_llm.py --port 8080` answers like the real endpoint with fixed text that passes the checks (`MOCK_LLM_MODE=invalid|cold|error` for the failure paths). `compose.yaml` runs it as `mock-llm`; set `TOPICTRAIL_SUMMARIES_ENABLED=true` and `TOPICTRAIL_SUMMARY_ALLOWLIST=<your dev UID>` to try summaries locally. Tests use `FakeModel`, which builds the same answers.

## Chunks and embeddings (BAC-45)

After an upload commits, each newly inserted item gets one `embed_item` job. The job splits the title and description into chunks of at most 256 model tokens with a 32-token overlap, embeds them on the CPU with `intfloat/multilingual-e5-small`, and stores the text, the embedding and a 1-bit copy, all encrypted, in `content_chunks`. Spec: `docs/specs/BAC-45-chunking-and-embeddings/`.

- **The model** (`app/embedding/model.py`, the only module that imports ONNX Runtime) runs on ONNX Runtime with the `tokenizers` library. It adds e5's `passage: `/`query: ` prefixes itself; BAC-56 must use `embed_query` for search text. The Docker image downloads the pinned revision at build time and checks each file's SHA-256 (`scripts/fetch_model.py`). Nothing is downloaded at run time. One process with the model loaded needs about 1 GB of memory.
- **The job** (`app/jobs/embed_item.py`) is idempotent: if the stored chunks already match, it changes nothing. Otherwise it replaces them in one transaction that locks the item. Missing rows, a destroyed key or an undecryptable item end the job without a retry; database or model trouble ends it with a retry. Logs carry the job name, the outcome, a fixed reason and the duration only.
- **The queue** (`TOPICTRAIL_JOB_QUEUE`):
  - `local` (the default, used by Compose) runs jobs on one background thread and runs the sweep once at start-up.
- **Logs:** the image starts uvicorn with `logging.json`, which prints the app's `topictrail.*` loggers at INFO (for example `INFO topictrail.jobs job=sweep outcome=done found=1 queued=1`). Job logs hold only job names, outcomes, counts and durations, never content or IDs (R-17).
  - `cloudtasks` creates Cloud Tasks HTTP tasks, and mounts `POST /internal/jobs/embed-item`, `POST /internal/jobs/regroup-topics` (BAC-57) and `POST /internal/jobs/sweep-embeddings`. All accept only a Google OIDC token for the tasks service account.
- **The sweep** (`app/jobs/sweep.py`) queues items that have no chunks of the current model version. That covers lost jobs, items stored before BAC-45, and model changes. It also queues a regroup for users whose topics were never built or stayed stale for over 10 minutes (BAC-57).
- **Clearing wrong descriptions** (`app/clear_descriptions.py`, BAC-97) is a one-off job for videos the extension saved with another video's description. It clears the descriptions of confirmed items and deletes their chunks, so the sweep embeds them again. Without `--apply` it only counts. How to run it: `docs/specs/BAC-97-wrong-youtube-description/plan.md`, step 7.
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

Prices read 2026-11-15: a software key version costs $0.06 a month while it is active. Disabled and scheduled-for-destruction versions also count as active; destroyed versions are free. Operations cost $0.03 per 10,000. With 25 test users and an estimated 1.5 k operations a day each, that is about $1.50 for keys and $3.40 for operations, about **$5 a month**. Measured in production, the busiest day had 805 operations over all accounts (M10, 2026-12-17), so this is an upper estimate. Each deleted account is billed for another 24 hours at most. Details and assumptions: `docs/specs/BAC-47-cloud-kms-backend/plan.md` §3.

## Rate limits (BAC-81)

Per user and per route, counted in each instance's memory (`app/rate_limit.py`): 60 uploads a minute, 30 searches (`GET /v1/items` with `q`) a minute, 10 exports an hour. Over a limit the API answers `429 RATE_LIMITED` with `Retry-After`. With `MAX_INSTANCES=2` a user can reach twice a limit. Tests start with empty counters (`conftest.py`).

## Commands

Needs Python 3.12 or newer.

```sh
python -m venv .venv
.venv/Scripts/activate              # Windows (macOS/Linux: source .venv/bin/activate)
pip install -e ".[dev]"             # once, and after pulling dependency changes
pip install --no-deps -r requirements-nodeps.txt   # bertopic without PyTorch (BAC-57)

uvicorn app.main:app --reload       # API at http://localhost:8000 (docs at /docs)
ruff check .                        # lint
ruff format .                       # format (CI runs: ruff format --check .)
pytest                              # tests
```

CI runs ruff and pytest on every pull request (Python 3.12).

### Dependency lock

The image installs the runtime dependencies from `requirements.lock`: exact versions with their hashes, resolved for the image (Linux x86-64, Python 3.12). After changing `dependencies` in `pyproject.toml`, regenerate it and commit both files:

```sh
uv pip compile pyproject.toml --generate-hashes --python-version 3.12 --python-platform x86_64-manylinux_2_28 --no-header -o requirements.lock
```

The command keeps the versions already in the lock where they still fit. To take newer versions, add `--upgrade` (or `--upgrade-package <name>`). CI fails if the lock doesn't match `pyproject.toml`, and runs `pip-audit` on it. `requirements-nodeps.txt` (`bertopic`) is pinned by hand: when its version changes, copy the new file hashes from the PyPI page.

## Local database development

The Compose configuration at the repository root provides PostgreSQL 16 (the version Cloud SQL runs, BAC-54) and the API starter. If your local volume was created with PostgreSQL 14 (before 2026-11-17), PostgreSQL 16 refuses to start on it. Reset it once with `docker compose down --volumes`, which deletes the local synthetic data, then run the migrations again. Choose a development-only database password and set `POSTGRES_PASSWORD`. Set `DATABASE_URL` to a PostgreSQL connection URL for database `topictrail`, user `topictrail`, host `db`, port `5432`, using the same password. URL-encode special characters. Keep both values out of Git and shell history. The database uses a Docker-managed named volume and binds its host port to localhost.

```sh
docker compose up --build -d
docker compose run --rm api python -m app.migrate up
curl http://localhost:8000/health
```

The migration command uses SQL files in the checkout (or the Docker image); a standalone wheel does not yet include them. `up` is repeatable and verifies applied checksums; a file that differs only in line endings (LF or CRLF) counts as unchanged. `down` reverses the most recent migration and **deletes its tables and their data**; use it only on a disposable database. Migrations and their ledger changes run in one transaction with an advisory lock.

For real PostgreSQL integration tests, set `BAC28_TEST_DATABASE_URL` to a **dedicated disposable database whose name starts with `bac28_test`**, then run `pytest` from `server/`. Each test creates and removes a temporary schema. Without this variable the database tests are skipped. This includes `tests/test_sync_pg.py` (BAC-33), which runs the real app against such a schema with Firebase replaced by test tokens.

These are development scaffolding: the API health endpoint does not check the database. The sync endpoints use token verification, key provisioning and encryption, with isolation by filtering every query on the verified user. Row-level security and account deletion are not built yet. Compose uses the local key backend, so it is for synthetic data only. Do not use real user data. CI runs the Compose startup and migration smoke test; local Docker startup was not tested.

## Deploying (BAC-54)

Everything runs in the Google Cloud project **`topictrail`** (the Firebase project), region **`europe-west1`**. Spec: `docs/specs/BAC-54-deploy-google-cloud/`.

| What | Where |
|---|---|
| Dashboard and API for users | `https://topictrail.web.app` (Firebase Hosting sends `/v1/**` to Cloud Run) |
| API directly | `https://topictrail-api-864664110012.europe-west1.run.app` (also what Cloud Tasks and Scheduler call) |
| Cloud Run | service `topictrail-api`, migrate job `topictrail-migrate`, deletion reconciler job `topictrail-reconcile` |
| Database | Cloud SQL `topictrail-db`, PostgreSQL 16, `db-f1-micro`, 7 daily backups, no point-in-time recovery |
| Jobs | Cloud Tasks queue `topictrail-jobs`; Scheduler jobs `topictrail-sweep` (hourly) and `topictrail-reconcile` (hourly at half past; finishes half-done account deletions, BAC-42 R-8) |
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
  - `864664110012-compute@developer.gserviceaccount.com`, which Cloud Build runs as (see "Project IAM (BAC-85)").

### One-time setup

Habib already ran this on 2026-11-17. It is safe to run again: it creates only what is missing.

```sh
bash server/deploy/setup.sh
```

The project needs a billing account linked first. The script then:
- turns on the APIs;
- creates the Artifact Registry repository, which keeps the 5 newest images;
- creates the two service accounts and their grants, including `topictrailAuthDelete`, the one-permission role that lets the API delete a Firebase user when an account is deleted (run the script again once to add it to an existing project);
- gives the Cloud Build account the builder role, and warns while it still holds Editor (BAC-85; run the script again once, or use the grant in "Project IAM (BAC-85)");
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
gcloud scheduler jobs pause topictrail-reconcile --location=europe-west1 --project=topictrail
```

While paused, the API answers with errors. To resume, run the same commands with `--activation-policy=ALWAYS` and `resume`.

### Who can sign up

A first sign-in creates an account only if its verified email is in `TOPICTRAIL_SIGNUP_ALLOWLIST` (comma-separated, any case; `*` lets anyone in). List the address exactly as the Google account shows it: Gmail dot and `+` variants are not matched. Without the setting, Docker, CI and tests (the local key backend) let anyone in, and production (Cloud KMS) lets nobody in. Accounts that already exist keep working whatever the list says.

In production the list is the Secret Manager secret `topictrail-signup-allowlist`, so the emails stay out of this public repository. `deploy.sh` uses it if it exists. To create it or change it, then run `deploy.sh` again:

```sh
gcloud secrets create topictrail-signup-allowlist --replication-policy=user-managed --locations=europe-west1 --project=topictrail   # first time only
printf '%s' 'first@example.com,second@example.com' |
  gcloud secrets versions add topictrail-signup-allowlist --data-file=- --project=topictrail
```

The OAuth consent screen in Testing mode (BAC-54 R-19) is the first barrier; this list is the second.

### Identity pepper (BAC-80)

Deleted-identity tombstones are keyed with `TOPICTRAIL_IDENTITY_PEPPER`. In production it is the Secret Manager secret `topictrail-identity-pepper`, and `deploy.sh` passes the same secret to the service and the reconciler job. Until the secret exists, the deploy says so and the development pepper stays in use. Once the service has the pepper, a deploy that can't read the secret stops instead of switching back.

The switch reopens the 24-hour race window once, so do it only when the reconciler reports no account waiting for deletion and no tombstone from the last 24 hours. The value is never printed:

```sh
# 0. Deploy once before the secret exists, so the reconciler job logs the counts.
bash server/deploy/deploy.sh
# 1. The gate: the run must log 0 waiting and 0 tombstones in the last 24 h.
gcloud run jobs execute topictrail-reconcile --region=europe-west1 --project=topictrail --wait
gcloud logging read 'resource.type="cloud_run_job" AND resource.labels.job_name="topictrail-reconcile" AND textPayload:"reconcile gate:"' --project=topictrail --limit=1 --format='value(textPayload)'
# 2. The secret.
gcloud secrets create topictrail-identity-pepper --replication-policy=user-managed --locations=europe-west1 --project=topictrail
openssl rand -base64 48 | tr -d '\n' | gcloud secrets versions add topictrail-identity-pepper --data-file=- --project=topictrail
# 3. The deploy passes it to the service and the reconciler job.
bash server/deploy/deploy.sh
```

Never change or remove the pepper afterwards without a new decision (BAC-80 R-7). After the switch, run the reconciler by hand only through the job.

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

### Cloud SQL TLS (BAC-84)

The service and the migrate job reach the database only through the Cloud SQL connector (`--set-cloudsql-instances`), which always encrypts. `setup.sh` creates the instance with `--ssl-mode=ENCRYPTED_ONLY`, so nothing can connect without TLS, and it warns when an existing instance still allows it. To change an existing instance (an Owner's step; it can be undone with `--ssl-mode=ALLOW_UNENCRYPTED_AND_ENCRYPTED`):

```sh
gcloud sql instances patch topictrail-db --ssl-mode=ENCRYPTED_ONLY --project=topictrail
gcloud sql instances describe topictrail-db --project=topictrail --format='value(settings.ipConfiguration.sslMode)'
```

Then check that the database still connects: `gcloud run jobs execute topictrail-migrate --region=europe-west1 --project=topictrail --wait` succeeds (it applies nothing new), and the dashboard still lists your items. (`/health` doesn't use the database, so it proves nothing here.)

### Project IAM (BAC-85)

Cloud Build runs as the Compute Engine default account, `864664110012-compute@developer.gserviceaccount.com`. Nothing else runs as it. `setup.sh` gives it `roles/cloudbuild.builds.builder`, which covers a build here (read the source from the staging bucket, write the build log, push the image), and warns while it still holds `roles/editor`, the project-wide role Google grants it by default. To remove Editor (an Owner's step), grant the builder role first, so builds never run without what they need, then remove Editor and check:

```sh
gcloud projects add-iam-policy-binding topictrail --member=serviceAccount:864664110012-compute@developer.gserviceaccount.com --role=roles/cloudbuild.builds.builder --condition=None
gcloud projects remove-iam-policy-binding topictrail --member=serviceAccount:864664110012-compute@developer.gserviceaccount.com --role=roles/editor --condition=None
gcloud projects get-iam-policy topictrail --flatten=bindings --filter="bindings.members:serviceAccount:864664110012-compute@developer.gserviceaccount.com" --format="value(bindings.role)"
```

The last command should print `roles/cloudbuild.builds.builder` only. IAM changes can take a few minutes to apply, so wait about 10 minutes, then deploy a commit that has no image yet, so Cloud Build builds again, and check that `/health` answers 200. If the build fails on a permission, undo at once and note the error:

```sh
gcloud projects add-iam-policy-binding topictrail --member=serviceAccount:864664110012-compute@developer.gserviceaccount.com --role=roles/editor --condition=None
```

BAC-85 R-6 also removes the temporary Firebase Authentication Viewer grant that the BAC-47 live test gave a person's account. First check that the account is still an owner, so it loses nothing. `topictrail-api` keeps its own grant. Replace `<account>` with the address the first command prints next to `user:`:

```sh
gcloud projects get-iam-policy topictrail --flatten=bindings --filter="bindings.role:roles/firebaseauth.viewer" --format="value(bindings.members)"
gcloud projects remove-iam-policy-binding topictrail --member=user:<account> --role=roles/firebaseauth.viewer --condition=None
```

To undo, run the same binding with `add-iam-policy-binding`.
