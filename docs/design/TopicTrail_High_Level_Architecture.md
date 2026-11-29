# TopicTrail High-Level Architecture

## Purpose

TopicTrail is a full-stack bachelor project that passively captures YouTube videos and web
pages with which a user has engaged. It provides a web dashboard for browsing captured items,
searching them, and reading derived information such as topics and summaries.

This guide explains how the current implementation is connected at a system level. It complements
the more detailed [class diagram explainer](TopicTrail%20Class%20Diagram%20explainer.html), the
[OpenAPI contract](api/openapi.yaml), and the
[data schema](diagrams/TopicTrail_Data_Schema_WebApp.drawio).

The archived Electron design is historical only. The current architecture is the web application,
server, and Chrome extension described here.

## System overview

TopicTrail is a monorepo with three independently buildable applications:

| Application | Responsibility | Main stack |
|---|---|---|
| [`extension/`](../../extension/) | Detect meaningful engagement, apply local capture rules, queue captures, and synchronize them | WXT, React, TypeScript, Chrome Extension APIs, Firebase Authentication |
| [`server/`](../../server/) | Authenticate requests, persist and encrypt data, expose APIs, run embedding jobs, and perform search | Python, FastAPI, PostgreSQL, Firebase Admin, Tink, Cloud KMS |
| [`dashboard/`](../../dashboard/) | Sign users in, display captured items, delete data, and manage privacy settings | React, Vite, TypeScript, Firebase Authentication |

```mermaid
flowchart LR
    User[User] --> Pages[YouTube and web pages]
    Pages --> Content[Extension content scripts]
    Content --> Background[Extension background worker]
    Background --> Queue[Per-account local queue]
    Queue --> Sync[Extension SyncClient]

    User --> Dashboard[React dashboard]

    Sync -->|HTTPS + Firebase ID token| API[FastAPI server]
    Dashboard -->|Same-origin /v1 + Firebase ID token| Hosting[Firebase Hosting]
    Hosting -->|Rewrite /v1/**| API

    API --> Firebase[Firebase Authentication]
    API --> Database[(Cloud SQL PostgreSQL)]
    API --> KMS[Cloud KMS]
    API --> Tasks[Cloud Tasks]
    Tasks --> Jobs[Embedding jobs]
    Jobs --> Database
```

The extension and dashboard do not write to the database directly. All protected data access goes
through the versioned `/v1` API.

## 1. Chrome extension

The extension contains three important runtime contexts:

1. **Content scripts** observe supported pages.
2. A **background service worker** validates and stores captures.
3. A **popup UI** manages sign-in, consent, tracking, and synchronization.

The extension overview and commands are documented in
[`extension/README.md`](../../extension/README.md).

### Capture boundary

The YouTube content script measures playback in
[`contentCaptureScript.ts`](../../extension/lib/contentCaptureScript.ts). The article equivalent is
[`articleCapture.ts`](../../extension/lib/articleCapture.ts).

Content scripts do not have access to the extension's stored queue and do not call TopicTrail's
API. They measure engagement and message the background worker. This keeps capture authorization
and persistence behind one background boundary.

For a video, the engagement rule counts time only while:

- the video is playing,
- the tab is visible,
- an advertisement is not showing, and
- playback is not jumping over a seek.

For an article, the rule uses active dwell time and scroll depth: an article counts after 30 s of
active dwell and 25 % scroll depth (`minimumDwellSeconds` and `minimumScrollDepth` in
[`webpage/engagementProbe.ts`](../../extension/lib/webpage/engagementProbe.ts)).

Once a content script believes an item is ready, the
[capture handler](../../extension/lib/captureHandler.ts) rechecks:

- the active Firebase account,
- whether the account still matches the capture check,
- active consent and its allowed content types,
- whether tracking is paused,
- excluded sites,
- whether the URL is captureable, and
- whether the event still satisfies the engagement rule.

Only after these checks does the background worker place the item into the active account's local
queue.

### Account-isolated local state

Extension state is managed in
[`extensionStorage.ts`](../../extension/lib/extensionStorage.ts). Settings, consent, pending
captures, failed captures, and synchronization state are stored under account-specific storage
keys.

This prevents the data queued for one Firebase account from being uploaded when the user switches
to another account.

### Synchronization

The background entry point is
[`extension/entrypoints/background.ts`](../../extension/entrypoints/background.ts).

It creates:

- the authentication session,
- the synchronization scheduler,
- the periodic alarm,
- the popup message handlers, and
- the content-script capture handlers.

[`syncClient.ts`](../../extension/lib/syncClient.ts) sends API requests with a Firebase ID token.
If a request receives `401`, it refreshes the token and retries once. It also:

- sends consent before queued captures,
- pushes tracking settings,
- fetches server settings,
- batches pending items,
- moves permanently invalid items to the failed-items list, and
- detects consent withdrawal made in another client.

[`syncScheduler.ts`](../../extension/lib/syncScheduler.ts) prevents overlapping synchronizations and
applies exponential backoff. A sync can be triggered by:

- browser startup,
- sign-in,
- the popup,
- a new item,
- the periodic alarm, or
- a retry alarm.

The periodic alarm runs every 5 minutes, and a new item triggers a sync 10 s later. After a failed
sync the wait doubles (1, 2, 4 … minutes, at most 30) before the alarm or a new item may sync
again (`PERIOD_MINUTES`, `ITEM_DELAY_MS` and `MAX_DELAY_MINUTES` in `syncScheduler.ts`).

## 2. FastAPI server

The server is a Python package with a route-to-service-to-repository structure:

```text
HTTP routes
    |
    v
Services / workflows
    |
    v
Repositories / database operations
    |
    v
PostgreSQL
```

The FastAPI composition root is
[`server/app/main.py`](../../server/app/main.py). Its startup lifecycle validates the encryption
backend, starts the configured job runner, and creates the database pool used by request
dependencies.

### Server layers

| Folder | Responsibility |
|---|---|
| `server/app/api/` | REST routes, request models, response serialization, and validation |
| `server/app/services/` | Upload, search, privacy, and deletion workflows |
| `server/app/repo/` | SQL queries for users, settings, consent, items, chunks, and tombstones |
| `server/app/sync/` | Pure upload and URL rules without web-framework or database dependencies |
| `server/app/crypto/` | User key provisioning, field encryption, URL hashing, local KEKs, and Cloud KMS |
| `server/app/embedding/` | Text chunking, model loading, and embedding-vector conversion |
| `server/app/jobs/` | Local/Cloud Tasks queues, embedding jobs, sweeps, and OIDC validation |
| `server/migrations/` | Transactional PostgreSQL schema migrations |

[`docs/design/api/openapi.yaml`](api/openapi.yaml) specifies the contract, including planned
endpoints (export, topics, summaries) that have no server route yet. The endpoint groups implemented
today are:

- account and settings,
- consent,
- item synchronization,
- item browsing and semantic search, and
- item deletion.

The internal background-job callbacks (`/internal/jobs/embed-item` and
`/internal/jobs/sweep-embeddings` in [`jobs/routes.py`](../../server/app/jobs/routes.py)) are not
part of the public contract and are not in `openapi.yaml`. They are mounted only when the job queue
is Cloud Tasks (`create_app` in `main.py`).

### Authentication and account creation

[`auth.py`](../../server/app/auth.py) verifies Firebase bearer tokens. Identity is taken only from
verified claims; request-body identity is never trusted.

[`accounts.py`](../../server/app/accounts.py) then finds or creates the TopicTrail user by the
Firebase issuer and subject. Email is stored for display but is not used as the account identity.

On first use, the server:

1. provisions an encryption key for the user,
2. creates the `users` row,
3. creates default privacy and tracking settings, and
4. safely destroys an unused key if a concurrent request won account creation.

### Upload workflow

The route in [`api/routes.py`](../../server/app/api/routes.py) delegates uploads to
[`sync_service.py`](../../server/app/services/sync_service.py).

An upload runs in one transaction while holding a lock on the user's settings row:

1. Require active consent.
2. Reject uploads while tracking is paused.
3. Reject an archive generation newer than the server's.
4. Check which client item IDs were already accepted.
5. Revalidate content type, URL, excluded sites, and generation on the server.
6. Deduplicate repeated captures by normalized URL hash.
7. Encrypt captured text fields.
8. Store engagement events and upload receipts.
9. Commit the transaction.

The response is built only after commit. New embedding jobs are then queued; a job-queue failure
does not fail an upload because the periodic sweep can enqueue missed items later.

### Privacy and deletion workflow

Privacy operations are implemented in
[`privacy_service.py`](../../server/app/services/privacy_service.py).

Consent revocation, settings updates, uploads, and deletions use the same per-user settings-row
lock. Revocation and deletion raise `archiveGeneration`, so an old extension queue cannot restore
items or settings from before the privacy action.

Account deletion is resumable:

1. Mark the account for deletion.
2. Delete the Firebase account.
3. Destroy the user's key.
4. Insert a short-lived identity tombstone.
5. Delete the user row, cascading to dependent data.

A failed step leaves the marked row for the reconciler in
[`reconcile.py`](../../server/app/reconcile.py). The tombstone prevents a token verified just
before deletion from recreating the account during the deletion race.

## 3. Data model and encryption

The initial database tables are created in
[`001_initial.up.sql`](../../server/migrations/001_initial.up.sql):

- `users`
- `user_settings`
- `consent_records`
- `content_items`
- `engagement_events`
- `upload_receipts`

Later migrations change this schema:

- [`002_sync_fixes.up.sql`](../../server/migrations/002_sync_fixes.up.sql) aligns column names with the API contract (`text` becomes `description`).
- [`003_content_chunks.up.sql`](../../server/migrations/003_content_chunks.up.sql) adds the
  embedding chunks (`content_chunks`).
- [`004_embedding_skipped.up.sql`](../../server/migrations/004_embedding_skipped.up.sql) records
  items the embedding job can never process, so the sweep stops retrying them.
- [`005_items_browse_index.up.sql`](../../server/migrations/005_items_browse_index.up.sql) adds the
  index for newest-first browsing.
- [`006_account_deletion.up.sql`](../../server/migrations/006_account_deletion.up.sql) adds
  `deleted_identities`, the 24-hour tombstone table used during account deletion (it stores an HMAC of the identity, never the raw Firebase UID).

### Main relationships

```text
users
  ├── user_settings
  ├── consent_records
  ├── content_items
  │     ├── engagement_events
  │     ├── upload_receipts
  │     └── content_chunks
  └── deletion state

deleted_identities   (tombstones, not linked to users)
```

User-owned dependent rows use foreign keys with cascade deletion.

### Per-user cryptography

Each user has a keyring containing:

- an AES-256-GCM key for captured values, and
- an HMAC-SHA256 key for stable URL hashes.

The keyring is wrapped with a user-specific key-encryption key. Production uses Cloud KMS; local
development uses a local KEK backend for synthetic data only.

Encrypted fields include:

- source URL,
- title,
- description,
- chunk text,
- full-precision embeddings, and
- binary embeddings.

The URL hash is per-user and HMAC-based. It permits URL deduplication without placing plaintext
captured URLs in an indexed column.

Destroying a user's KMS key is the final account-deletion security step. Cloud KMS schedules the
destruction 24 hours ahead (`DESTROY_SCHEDULED_DURATION` in
[`crypto/gcp_kms.py`](../../server/app/crypto/gcp_kms.py)). After the 24-hour destroy window,
residual ciphertext, including database backups, is unrecoverable.

## 4. Embeddings and semantic search

After an upload commits, an embedding job is queued.

The job in [`jobs/embed_item.py`](../../server/app/jobs/embed_item.py):

1. loads and decrypts the item's title and description,
2. splits the text into chunks,
3. fingerprints the chunks,
4. checks whether the stored chunks already match,
5. runs the CPU embedding model outside a transaction,
6. encrypts the chunk text and vectors, and
7. locks the item and replaces all of its chunks atomically.

The model is baked into the production container at build time; the running service does not
download a model on demand.

[`jobs/runtime.py`](../../server/app/jobs/runtime.py) selects the runner:

- a local worker thread for development,
- Cloud Tasks HTTP callbacks in production.

The [`jobs/sweep.py`](../../server/app/jobs/sweep.py) job repairs items that are missing embeddings
or use an older model version.

### Search path

[`search_service.py`](../../server/app/services/search_service.py) implements listing and semantic
search.

For semantic search:

1. The query is embedded in memory and is not persisted or logged.
2. Current chunks for the user's filtered items are loaded.
3. Encrypted binary vectors are decrypted and narrowed by Hamming distance.
4. Full embeddings of the candidates are decrypted and ranked by cosine similarity.
5. The best chunk determines the item's score.
6. The matching encrypted chunk is decrypted only to produce a bounded snippet.

Keyword search (`mode=KEYWORD`, BAC-55) ranks by BM25 over the decrypted title and description,
computed per request in memory: no search index is stored, so nothing about the words is kept at
rest. It reads every candidate item, so it has a candidate cap: above it, keyword and hybrid
search answer a fixed `422` that suggests a date range or semantic search. Hybrid search (the
default mode) embeds the query first, then fuses the keyword and semantic rankings by Reciprocal
Rank Fusion.

## 5. Dashboard

The dashboard root is [`dashboard/src/App.tsx`](../../dashboard/src/App.tsx).

It uses Firebase Authentication directly in the browser. For each API call it obtains an ID token
and sends it through the shared
[`apiRequest`](../../dashboard/src/api.ts) helper.

Current dashboard functionality includes:

- Google sign-in and sign-out,
- loading the user's first captured-item page,
- opening the source URL,
- deleting one item,
- editing excluded sites,
- viewing and withdrawing consent,
- deleting a date range or the entire library, and
- showing safe error messages based on the server problem code.

The privacy page is implemented in
[`dashboard/src/PrivacyPage.tsx`](../../dashboard/src/PrivacyPage.tsx). It deliberately does not
pause or resume tracking; that control remains in the extension.

The current dashboard does **not** yet expose semantic search in the UI, topics, summaries, full
pagination, export, or account deletion. Some corresponding API endpoints are implemented or
planned, so the OpenAPI document can be ahead of the visible dashboard.

## 6. Deployment architecture

### Dashboard and API origin

The React build is hosted by Firebase Hosting. The configuration in
[`dashboard/firebase.json`](../../dashboard/firebase.json) rewrites `/v1/**` to the Cloud Run
service.

The browser therefore calls the API on the same origin as the dashboard. Missing API paths are sent
to Cloud Run instead of being answered by the single-page application's fallback HTML.

### Production services

The deployed design uses:

- **Firebase Hosting** for the dashboard,
- **Cloud Run** for the FastAPI service,
- **Cloud SQL PostgreSQL** for persistent data,
- **Firebase Authentication** for browser and extension identities,
- **Cloud KMS** for per-user key-encryption keys,
- **Cloud Tasks** for asynchronous embedding jobs, and
- **Cloud Scheduler** for the recovery sweep.

### Regions

The API (Cloud Run), Cloud SQL, Cloud Tasks and the KMS key ring run in `europe-west1`
(`REGION` in [`server/deploy/env`](../../server/deploy/env)). The KMS backend refuses a key ring
outside an EU location (`europe`, `europe-<region>` or `eur<n>`), so user keys cannot be created
outside the EU by mistake.

The summary model is not deployed yet. Hugging Face dedicated endpoints on Google Cloud are only
offered in the US, so the proposal in
[`docs/proposals/hf-endpoint-region/`](../proposals/hf-endpoint-region/) (PR #72) suggests running
the endpoint on AWS `eu-west-1` (Ireland) to keep captured text in the EU. That region was agreed
on 2026-11-24 (see the proposal's `REVIEW.md`).

The API image is defined in [`server/Dockerfile`](../../server/Dockerfile). Local development can
use [`compose.yaml`](../../compose.yaml), which starts PostgreSQL and the API.

### Planned processing

The chosen design also reserves:

- BERTopic for grouping content into topics, with k-means as the baseline it is compared against,
  and
- an open-weight LLM on a managed Hugging Face inference endpoint for summaries.

These are current architectural plans, not completed dashboard behavior. The model-hosting region
is described under *Regions* above; it and the processor terms are tracked in the proposal under
[`docs/proposals/hf-endpoint-region/`](../proposals/hf-endpoint-region/).

## 7. End-to-end flow

The current implemented path is:

```text
User engages with a YouTube video or web page
    |
    v
Extension content script measures engagement
    |
    v
Background worker rechecks privacy and capture rules
    |
    v
Item is queued under the active account
    |
    v
Extension obtains a Firebase token and uploads a batch
    |
    v
FastAPI verifies the token and obtains the TopicTrail account
    |
    v
Server revalidates consent, settings, URL, and generation
    |
    v
Captured fields are encrypted and committed to PostgreSQL
    |
    v
Embedding work is queued asynchronously
    |
    v
Chunks and vectors are encrypted and stored
    |
    v
Dashboard loads and decrypts only the signed-in user's items
```

## 8. Architectural principles

The current implementation consistently applies these principles:

1. **The server is authoritative.**
   The extension performs early checks, but the server repeats every privacy and upload rule.

2. **Identity is separate from captured data identity.**
   Firebase proves who the caller is; PostgreSQL stores TopicTrail's internal user and item IDs.

3. **All account data is isolated.**
   Extension queues, database queries, encryption keys, URL hashes, and dashboard requests are
   scoped to one account.

4. **Private data is encrypted per user.**
   Plaintext captured content is not stored in database columns.

5. **Uploads are retry-safe.**
   Client item IDs and upload receipts make duplicate requests idempotent.

6. **Privacy changes invalidate stale clients.**
   The archive generation prevents queued work from crossing consent or deletion boundaries.

7. **Background work does not block the upload response.**
   Embedding is asynchronous and repairable by the sweep.

8. **Planned features remain distinguishable from implemented behavior.**
   The class diagram, API, and deployment design can describe future capabilities that the
   dashboard or server does not yet expose.

## Where to start when changing the system

| Change | Start with |
|---|---|
| Capture rules or engagement thresholds | `extension/lib/captureHandler.ts`, `engagement.ts`, and `urlRules.ts` |
| Extension/server synchronization | `extension/lib/syncClient.ts`, `server/app/services/sync_service.py`, and the OpenAPI document |
| Authentication and account lifecycle | `server/app/auth.py`, `accounts.py`, and `services/privacy_service.py` |
| Database shape | `server/migrations/`, `TopicTrail_Data_Schema_WebApp.drawio`, and the v3 class diagram |
| Search and embeddings | `server/app/services/search_service.py` and `server/app/jobs/embed_item.py` |
| Dashboard UI and API calls | `dashboard/src/App.tsx`, `PrivacyPage.tsx`, `items.ts`, and `api.ts` |
| Deployment or cloud integration | `dashboard/firebase.json`, `server/deploy/`, `server/Dockerfile`, and the server README |

For design decisions that change a concept rather than only its storage, update the class diagram,
data schema, OpenAPI contract, requirements, and related documents together.
