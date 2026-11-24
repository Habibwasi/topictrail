# BAC-45 – Chunking and CPU embeddings background job: requirements

Builds on: BAC-28 (schema), BAC-29 (encryption module), BAC-33 (sync endpoints), all merged.
Needed by: BAC-56 (semantic and hybrid search), BAC-57 (topic grouping), and through BAC-57 also BAC-58 (summaries).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

After an upload commits, each newly stored item is split into chunks (its title and its description), and each chunk gets an embedding computed on our own server's CPU. Chunk text, embedding and a 1-bit copy of the embedding are stored encrypted in `content_chunks`. Search and topic grouping can then read them. This is the first background job, so it also sets up the job runner that the topic and summary jobs will use: Cloud Tasks in production and a local stand-in for development.

Must never happen:
- Captured text is sent to any outside service, including a model download at run time (NFR-6).
- A chunk is stored in plaintext.
- A job runs before its upload has committed.
- A retried or duplicated job stores the same chunks twice.
- A chunk outlives its item.
- Captured text or an embedding appears in a log line or task payload.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-45 | Migration for `content_chunks` with `TITLE`/`DESCRIPTION` origin. Model choice compared on dimension, licence, CPU latency and container size. Cloud Tasks in production, a local stand-in. Queue after commit, idempotent, safe retries. Encrypt text and embedding with BAC-29 associated data. Store `embeddingBin`. Cascade on delete. Tests: idempotent, only after commit, nothing captured in logs. Throughput on a laptop CPU. |
| Data schema (`TopicTrail_Data_Schema_WebApp.drawio`) | `content_chunks`: `id`, `userId`, FK `(userId, contentItemId)` → `content_items`, `position`, `UNIQUE (contentItemId, position)`, `textOrigin: TITLE \| DESCRIPTION`, `text` 🔒, `contentFingerprint: text`, `embedding?` 🔒, `embeddingBin?` 🔒 (1 bit per dim, 48 B at 384 dims), `embeddingModel?`, `embeddingModelVersion?`, `embeddingDim?`, `embeddedAt?`. Deleting an item cascades to its chunks. Search decrypts all `embeddingBin`, ranks by Hamming distance, then re-ranks the top 50 by cosine. |
| Class diagram v3 | `ContentChunk(id, position, text, embedding)`. Note: "splitting each new item into chunks, working out their embeddings (used by semanticSearch) … run as background jobs: embeddings on the CPU in our server". |
| Tech stack decision (`TopicTrail Tech Stack Options.docx`, Decision) | Cloud Tasks, with payloads that carry IDs only. Embeddings on the CPU inside the Python worker. Compare `multilingual-e5-small` (384 dims) with `Qwen3-Embedding-0.6B` cut to 384 dims. Measure recall after binary quantization. Every vector stays encrypted; there is no pgvector. |
| `openapi.yaml` | Only titles and descriptions are captured, never page text (BAC-39). `title` is at most 1000 characters, `description` at most 5000. `matchedChunk { position, textOrigin, snippet }` in search results (BAC-56). The export leaves out embeddings. Item deletion cascades to chunks. |
| BAC-29 (`app/crypto/`) | `UserCipher.encrypt_bytes/decrypt_bytes` with `associated_data(user, table, row, field)`; `open_user(kek, …)`. The module caches no cipher (its R-13). |
| BAC-33 (`app/services/sync_service.py`) | One transaction per upload; the response is built after the commit. A new URL inserts an item; a known URL only merges the score and times and never changes the title or description (its R-17). |

### What the request missed

1. **The upload doesn't report which items are new.** `upload_items` returns client IDs only, so the route can't tell which items need a job. Retries (receipt found) and merges (known URL) must not queue anything, because their text hasn't changed (R-7).
2. **A crash between the commit and queuing the task loses the job.** "Queue after commit" alone leaves an item without chunks forever if the process dies in between, or if Cloud Tasks refuses the request. Items stored before this feature have no chunks either. Something has to find and queue items that have none (R-9, Decision 3).
3. **The job needs the user's key.** The job opens the cipher itself from `users.wrapped_data_key` with the same KEK as the API. If the account or its key is gone by the time the job runs, the job must end without retrying forever (R-12).
4. **`contentFingerprint` would leak the text if it were a plain hash.** A SHA-256 of a short title can be guessed by trying candidate titles. It must be keyed with the user's key, like `urlHash` (R-16).
5. **Model files must not be downloaded at run time.** Sentence-transformers downloads the model from the Hugging Face Hub on first use. That isn't captured content, but it is an unplanned outside call from the production service, and it makes cold starts slow. The model is baked into the image (R-19).
6. **CI can't download and run a large model on every pull request.** Unit and integration tests use a deterministic fake embedder. Tests of the real model run only on demand (R-24).
7. **e5 models need prefixes.** `multilingual-e5-small` expects `passage: ` before stored text and `query: ` before search text. If BAC-56 leaves out the `query: ` prefix, its results get worse without any error. The model wrapper owns both prefixes (R-18).
8. **The schema's unique key lacks `userId`.** `UNIQUE (contentItemId, position)` works, but every other child table pairs `userId` with its keys. This migration uses `UNIQUE (user_id, content_item_id, position)` and `UNIQUE (user_id, id)`, so later tables (for example `summary_sources`) can point at a chunk of the same owner (R-2).

## 3. In scope

- Migration `003`: the `chunk_origin` enum and `content_chunks`.
- Chunker, binary quantization and fingerprint as plain functions.
- A model wrapper around the chosen CPU model, and a fake for tests.
- The `embed_item` job, which is idempotent and safe to retry.
- A job queue interface with two implementations: a local in-process runner (Docker and tests) and Cloud Tasks (production).
- An internal task endpoint that Cloud Tasks calls, plus a sweep that queues items that have no current chunks.
- Upload queues one job per newly inserted item after the commit.
- The model comparison and a throughput measurement on a laptop CPU, recorded in `validation.md`.
- Updates to the class diagram, schema diagram, server README and changelogs.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Semantic and hybrid search queries, the Hamming and cosine ranking, `matchedChunk` | BAC-56 (uses `embed_query` and the stored chunks from here) |
| Recall of binary versus float search | BAC-56 measures it on real queries. This issue only checks the 1-bit encoding |
| Topic grouping, summaries and their jobs | BAC-57, BAC-58 (they reuse the queue from here) |
| Deploying the worker, creating the queue, the service account, OIDC audience settings and a Cloud Scheduler trigger for the sweep | BAC-54. Here the Cloud Tasks adapter and token check are built and tested with fakes |
| Delete endpoints | BAC-43. The cascade itself is built and tested here |
| Re-embedding all items when the model changes | Later. The sweep from R-9 would do it, but bulk re-embedding is not planned or measured here |
| Page text | Never (BAC-39: titles and descriptions only) |

## 5. Requirements

### Schema

- **R-1** Migration `003` adds `CREATE TYPE chunk_origin AS ENUM ('TITLE', 'DESCRIPTION')` and table `content_chunks` with the schema's columns: `id uuid PK`, `user_id uuid NOT NULL → users ON DELETE CASCADE`, `content_item_id uuid NOT NULL`, `position integer NOT NULL CHECK (position >= 0)`, `text_origin chunk_origin NOT NULL`, `text bytea NOT NULL`, `content_fingerprint text NOT NULL`, `embedding bytea`, `embedding_bin bytea`, `embedding_model text`, `embedding_model_version text`, `embedding_dim integer CHECK (embedding_dim > 0)`, `embedded_at timestamptz`. A check requires the six embedding columns (`embedding`, `embedding_bin`, the three model columns and `embedded_at`) to be either all set or all null.
- **R-2** `FOREIGN KEY (user_id, content_item_id) REFERENCES content_items(user_id, id) ON DELETE CASCADE`, `UNIQUE (user_id, content_item_id, position)` and `UNIQUE (user_id, id)`. The down migration drops the table and the type.
- **R-2a** Migration `004` adds `content_items.embedding_skipped_version text` (storage-only, schema diagram only): the `embedding_model_version` with which the job found the item impossible to process (R-12). Added after the PR #48 review.

### Chunking

- **R-3** Chunk 0 is the title (`TITLE`). If the item has a non-empty description, it follows as chunks 1…n (`DESCRIPTION`). Positions are consecutive from 0. Text is cleaned of surrounding whitespace, and runs of whitespace are collapsed into one space. Empty chunks are never stored.
- **R-4** A description longer than the chunk size is split into windows of at most **256 model tokens with a 32-token overlap**, measured with the model's own tokenizer over the whole text (the copy that measures never truncates; only the model's input is limited to 512 tokens) (*proposed*; BAC-56's recall measurement may revise it). A window that isn't the last ends after the last sentence end (`.`, `!`, `?`) in its second half; if there is none, at a word boundary. The next window starts at most 32 tokens earlier, at the first word start there, so no window begins or ends inside a word. If a single word fills the whole overlap, the next window starts after that word, with no overlap. (The e5 tokenizer attaches the space to the following token, so a word boundary is a token whose successor starts with a space.) The title is one chunk, cut to 500 tokens, so that with the `passage: ` prefix and the special tokens it fits the model's 512-token input.
- **R-5** Chunking is deterministic: the same title, description, tokenizer and `CHUNKER_VERSION` always give the same chunks.

### Embeddings

- **R-6** Every chunk gets an L2-normalised float32 embedding of exactly `EMBEDDING_DIM` (384) values from the chosen model (Decision 1), run on the CPU in our own process. `embedding_model`, `embedding_model_version` (the model's pinned revision, the centre vector's version and `CHUNKER_VERSION`), `embedding_dim` and `embedded_at` are stored with it.

### Queueing and the job

- **R-7** `upload_items` reports which items it **newly inserted**. After the transaction commits, the route queues one `embed_item` job for each of them. Retries (receipt found), merges (known URL) and rejected items queue nothing. Queuing happens only after the commit has succeeded. If the commit fails, nothing is queued.
- **R-8** A failure to queue never fails the upload. The upload answers as it would have, and the failure is logged without IDs or content. The sweep (R-9) catches the item later.
- **R-9** A sweep finds items that have no chunks, or whose chunks carry an older `embedding_model_version` than the current one, and queues one job for each, at most N per run (*proposed*: 500). Items whose `embedding_skipped_version` equals the current version (R-12) are left out, so they can't fill every batch; a newer version makes them eligible again. It runs once when the local runner starts. In production it is a separate internal endpoint, which BAC-54 wires to Cloud Scheduler.
- **R-10** Task payloads carry only `{ "userId", "contentItemId" }`. They never contain text, a URL or an embedding.
- **R-11** The job is idempotent. If the item's current chunks already match (same positions, fingerprints and `embedding_model_version`), it changes nothing. Otherwise it replaces all of the item's chunks in one transaction that first locks the item row. Running the job twice, or two copies at once, leaves exactly one set of chunks.
- **R-12** If the item or user no longer exists, the user's key has been destroyed, the stored item can't be decrypted, or its title is blank, the job ends as **done without retry** (HTTP 2xx to Cloud Tasks). When the item still exists, the job sets its `embedding_skipped_version` to the current version (best effort; R-2a, R-9). The upload refuses a title without a non-space character (OpenAPI `pattern: '\S'`), so a blank title only occurs in older rows. Only the outcome is logged. A temporary failure (database unavailable, model not loaded) ends as **retry** (HTTP 5xx), and Cloud Tasks retries with backoff.
- **R-13** If the item is deleted while the job is computing embeddings, the job stores nothing. Its write transaction finds no item and ends as done (R-12). It never fails on the foreign key and never brings chunks back.
- **R-14** The model runs outside any database transaction. The write transaction only holds the item lock while it inserts.

### Encryption and privacy

- **R-15** `text`, `embedding` (384 × float32, little-endian, 1536 B) and `embedding_bin` (1 bit per dimension, set when the value minus the model's fixed **centre vector** is > 0, packed most significant bit first, 48 B) are encrypted with the user's `UserCipher`. The associated data is `(user_id, "content_chunks", chunk id, field)`, where field is `text`, `embedding` or `embedding_bin`.
- **R-15a** The centre vector is the mean e5 passage embedding of a fixed, deterministic set of synthetic texts (no captured data). It is committed with the code as 384 float32 values, and its version is part of `embedding_model_version`. BAC-56 must binarize query vectors with the same centre. Why: in step 1, e5 vectors shared one dominant direction (mean-vector norm 0.92; 77% of dimensions had the same sign in over 90% of passages). With plain sign bits, the Hamming top-50 missed the float top-10 completely for one query.
- **R-16** `content_fingerprint` is the hex HMAC-SHA256, under the user's MAC key, of `"chunk|" + CHUNKER_VERSION + "|" + origin + "|" + text`. It is never an unkeyed hash of the text.
- **R-17** No chunk text, title, description, URL or embedding appears in any log line, error body or task payload. Logs name the job, its outcome and its duration only. A test checks the captured logs of a run with recognisable text.

### Code

- **R-18** All model-specific code lives in one module (`app/embedding/model.py`): loading, tokenizer, the `passage: `/`query: ` prefixes, pooling and normalisation. It exposes `embed_passages(texts) -> list[vector]`, `embed_query(text) -> vector` (for BAC-56), `token_spans(text)` (the character span of each token, for the chunker), `model_id`, `model_version`, `dim` and the `centre` vector. Nothing else imports the model library.
- **R-19** The model is loaded from local files whose revision is pinned and baked into the Docker image at build time. At run time it is loaded with outside access switched off (`HF_HUB_OFFLINE=1`). The service never downloads a model while running.
- **R-20** The chunker, quantization and fingerprint live in `app/embedding/` as plain functions with no database, network or model imports. A test checks the imports, as in BAC-33's `app/sync/`.
- **R-21** The queue is an interface (`JobQueue.enqueue_embed(user_id, item_id)`). `LocalJobQueue` runs jobs on one background worker thread in the same process. `CloudTasksJobQueue` creates an HTTP task for the internal endpoint. The implementation is chosen by configuration (`TOPICTRAIL_JOB_QUEUE=local|cloudtasks`).
- **R-22** The internal endpoints (`POST /internal/jobs/embed-item`, `POST /internal/jobs/sweep-embeddings`) exist only when the queue is `cloudtasks`. They accept only a Google-signed OIDC token for the configured service account and audience, and answer 401 or 403 otherwise. They are not part of the public API contract.
- **R-23** The model is loaded once per process, lazily on the first job, and only by the worker path. API requests that don't run jobs never load it. (Changed by BAC-56 R-20: the first semantic search may also load it; list requests, `/health` and other routes still never do.)
- **R-24** CI tests use a deterministic fake embedder with the real interface. Tests of the real model are marked `model` and skipped unless `TOPICTRAIL_MODEL_DIR` is set.
- **R-25** Lint (`ruff check`, `ruff format --check`), tests and the Docker build pass in CI, including the PostgreSQL job and the Compose smoke test. The smoke test also checks that `content_chunks` exists.

### Measurement

- **R-26** `validation.md` records the model comparison (dimension, licence, languages, parameters, CPU latency per chunk, disk size, container size) for the candidates in Decision 1. It also records throughput on a laptop CPU in items per minute, with the machine, the batch size and the text lengths used.

## 6. Decisions (agreed 2026-11-15)

Habib agreed decisions 1–5 on 2026-11-15. He was not asked about decision 6, so it stands as proposed; Samuel can object in the spec pull request. Step 1 (2026-11-15, `validation.md` §4) confirmed decisions 1 and 2: e5-small is about 10× faster than Qwen3-0.6B on the laptop CPU, and its ONNX output matches sentence-transformers to a cosine of 0.9999999. It also found that one process with the model loaded needs about 1 GB of memory, which bears on decision 4 (BAC-54 sizing).

1. **Model: `intfloat/multilingual-e5-small`** (MIT licence, about 118 M parameters, 384 dimensions, 512-token input, about 100 languages including Danish). It matches the schema's 384 dimensions without truncation, and it is the smaller of the two candidates the tech stack decision names. `Qwen3-Embedding-0.6B` is about 5× larger, so it is likely slower on CPU and makes the image bigger; it is measured in step 1 as the comparison. These figures are *proposed* until step 1 measures them. Alternative: Qwen3-Embedding-0.6B truncated to 384 dims, if it is clearly better on our own titles and fast enough.
2. **Runtime: ONNX Runtime + `tokenizers`** with an ONNX export of the model, rather than `sentence-transformers` + PyTorch. The CPU build of PyTorch makes the image much larger (*estimate*: about 1 GB more), and Cloud Run cold starts pay for that. Step 1 checks that the ONNX output matches sentence-transformers within 1e-4 cosine on sample texts. Alternative: sentence-transformers, which is simpler code but a much larger image.
3. **Lost jobs are caught by a sweep** (R-9) that queues items without current chunks, rather than by a transactional outbox table. The job is idempotent, so the sweep is harmless when it queues an item twice. It also covers items stored before this feature and future model changes. Alternative: an `outbox` table written in the upload transaction, plus a dispatcher. That never loses a job, but it adds a table and a process.
4. **The worker runs in the same service and image as the API**, behind the internal endpoints (R-22), rather than as a separate Cloud Run service. That means one image and one deploy for BAC-54. Alternative: a separate worker service, so the model's memory doesn't affect API instances.
5. **Build the Cloud Tasks adapter and the OIDC check now, tested with fakes** (R-21, R-22). The real queue is created and called in BAC-54. Alternative: build only the local runner now and the Cloud Tasks parts in BAC-54.
6. **`ContentChunk` gains `textOrigin`** in the class diagram v3, because it is part of the API (`matchedChunk.textOrigin`) and so is a concept, not only storage. `contentFingerprint`, `embeddingBin` and the model columns stay in the schema only (AGENTS.md rule). Alternative: leave the class diagram unchanged.
