# BAC-45 – Chunking and CPU embeddings background job: plan

Requirements: `requirement.md` (R-1 … R-26). Proof: `validation.md`.
Estimate: about 17 h. Each step ends with `ruff check`, `ruff format --check` and `pytest` green.

## 1. Target layout

```
server/
  migrations/
    003_content_chunks.up.sql        # R-1, R-2
    003_content_chunks.down.sql      # R-2
  app/
    embedding/
      __init__.py
      chunker.py                      # R-3, R-4, R-5 (pure; takes a token counter)
      vectors.py                      # R-15 packing: float32 bytes, 1-bit copy (pure)
      fingerprint.py                  # R-16 (pure; takes a MAC function)
      model.py                        # R-18, R-19, R-23: the only module that imports onnxruntime/tokenizers
      fake.py                         # R-24: deterministic fake with the model's interface
    jobs/
      __init__.py
      queue.py                        # R-21: JobQueue, LocalJobQueue, NoJobQueue
      cloud_tasks.py                  # R-10, R-21: CloudTasksJobQueue and its settings
      runtime.py                      # R-21: start/stop from the lifespan, get_queue() for the route
      embed_item.py                   # R-11 … R-14: the job; returns DONE | RETRY
      sweep.py                        # R-9
      oidc.py                         # R-22: Cloud Tasks token check
      routes.py                       # R-22: /internal/jobs/* (mounted only for cloudtasks)
    repo/chunks.py                    # chunk reads and writes, item lock
    services/sync_service.py          # R-7: UploadResult gains new_item_ids
    api/routes.py                     # R-7, R-8: queue after commit
    config.py                         # queue and model settings
    main.py                           # start the local runner and its sweep; mount internal routes
  scripts/
    fetch_model.py                    # R-19: download the pinned revision at image build time
    bench_embeddings.py               # R-26: throughput and latency
  Dockerfile                          # R-19: bake the model in; HF_HUB_OFFLINE=1
  tests/
    test_embedding_chunker.py
    test_embedding_vectors.py
    test_embedding_purity.py
    test_jobs_queue.py
    test_jobs_pg.py
    test_jobs_oidc.py
    test_embed_item_pg.py
    test_embedding_model.py           # marked `model`, R-24
docs/design/diagrams/…v3.drawio, …Data_Schema….drawio  # R-1, Decision 6
compose.yaml, .github/workflows/ci.yml                 # R-25
```

## 2. Steps

### Step 0 – Agree the spec (0.5 h)
Settle the decisions in `requirement.md` section 6. Record the answers there and in `CHANGELOG.md`.

### Step 1 – Model spike and comparison (3 h) — R-6, R-18, R-19, R-26, Decisions 1 and 2
In a scratch environment (not CI), load `intfloat/multilingual-e5-small` and `Qwen/Qwen3-Embedding-0.6B` (truncated to 384 dims and renormalised). For each, measure CPU latency per chunk at batch sizes 1 and 16, disk size, and the difference in image size. Use 200 synthetic titles and descriptions (English and Danish), not captured data. Check that the ONNX output of e5-small matches sentence-transformers within 1e-4 cosine. Pin the chosen model's Hub revision, record the table in `validation.md` §4, and adjust Decision 1 or 2 if the numbers disagree with them.

### Step 2 – Migration 003, test first (1 h) — R-1, R-2
Extend `test_migrations.py`: the columns, checks and constraints exist; `down` removes them; a chunk pointing at another user's item is refused; deleting the item deletes its chunks.

### Step 3 – Pure functions, test first (2.5 h) — R-3, R-4, R-5, R-15, R-16, R-20
- `chunker.chunk_item(title, description, token_spans) -> list[Chunk(position, origin, text)]`. Windows and overlap are measured in tokens through the function passed in, so tests use a whitespace tokenizer.
- `vectors.to_bytes`/`from_bytes` (float32 little-endian) and `vectors.binarize` (sign bit, most significant bit first).
- `fingerprint.compute(mac, origin, text)`.
- Purity test: `app/embedding/*` except `model.py` imports no psycopg, fastapi, onnxruntime, tokenizers or socket.

### Step 4 – Model wrapper and fake (2 h) — R-18, R-19, R-23, R-24
`model.py`: load from `TOPICTRAIL_MODEL_DIR` once (lazily, behind a lock); add the `passage: `/`query: ` prefixes; mean-pool and L2-normalise. `fake.py`: a hash-seeded, deterministic, normalised 384-dimensional vector per text, plus a whitespace `token_spans`. Add `onnxruntime` and `tokenizers` to `pyproject.toml`, and register the `model` pytest marker.

### Step 5 – Chunk repository and the job, test first against PostgreSQL (3 h) — R-11 … R-17
- `repo/chunks.py`: `current(conn, user_id, item_id)` and `replace(conn, user_id, item_id, rows)`. `repo/items.py` gains `find_text` and `lock_item(conn, user_id, item_id) -> bool` (`SELECT … FOR UPDATE`); `repo/users.py` gains `find_by_id`.
- `jobs/embed_item.run(connect, kek, get_embedder, user_id, item_id) -> Outcome`. `get_embedder` is called inside the job, so a model that fails to load is a RETRY. `ModelUnavailableError` moves to `app/embedding/errors.py`, so the job can catch it without importing the model libraries (R-23).
  1. Read the user and item (no lock) and open the cipher. A missing row, a destroyed key or a failed decryption gives DONE.
  2. Chunk and fingerprint. If the chunks match the stored ones, give DONE.
  3. Embed outside any transaction.
  4. In one transaction, lock the item (gone gives DONE), check again whether the stored chunks already match (another copy of the job may have written them), and otherwise replace the chunks.
- Tests: first run stores the expected chunks; a second run changes nothing (same `id`s and `embedded_at`); two concurrent runs leave one set; the item is deleted between steps 3 and 4 and nothing is stored; a destroyed key gives DONE; a database error gives RETRY; captured logs never contain the synthetic title.

### Step 6 – Queue, sweep, upload hook (2.5 h) — R-7 … R-10, R-21
- `UploadResult.new_item_ids`. `_store` returns the item's id when it inserted a row.
- Route: call `queue.enqueue_embed` for each new item after `upload_items` returns. Catch and log queue errors (R-8).
- `LocalJobQueue`: a `queue.Queue` and one daemon thread that takes connections from the pool. It retries RETRY outcomes up to 3 times with a back-off. `drain()` for tests. `NoJobQueue` drops jobs with a warning when there is no database at start-up.
- `jobs/runtime.py`: `start()`/`stop()` from the app's lifespan, and `get_queue()` as the route's dependency. In local mode, `start()` queues the sweep on the worker thread.
- `embedding/version.py` holds `MODEL_VERSION`, so the sweep knows the current version without importing ONNX Runtime (R-23).
- `sweep.find_items(conn, current_version, limit)`, which runs across all users (internal only), and `sweep.run(connect, queue, version)`.
- Tests: an upload with one new item, one retry, one merge and one excluded site queues exactly one job, and only after commit (the recording queue checks from a second connection that the item is visible). A failed commit queues nothing. A queue error still returns 200. The sweep finds items without chunks and items with an old model version, and skips current ones. The local runner behind the real route stores chunks.

### Step 7 – Cloud Tasks adapter and internal endpoints (2 h) — R-10, R-21, R-22, Decisions 4 and 5
- `jobs/cloud_tasks.py`: `CloudTasksJobQueue` creates an HTTP POST task to `${TOPICTRAIL_WORKER_URL}/internal/jobs/embed-item` in `TOPICTRAIL_TASKS_QUEUE`, with an OIDC token for `TOPICTRAIL_TASKS_SERVICE_ACCOUNT` and audience `TOPICTRAIL_TASKS_AUDIENCE` (default: the worker URL). The body is `{userId, contentItemId}`. The task name is not set, so a retry of the same item is allowed. It calls the Cloud Tasks REST API through google-auth's `AuthorizedSession` rather than the `google-cloud-tasks` client, which would add a gRPC stack for one call. Missing or non-https settings stop start-up.
- `jobs/oidc.py`: `check(authorization, audience, service_account)`. Google's signature and expiry are checked with `google.oauth2.id_token.verify_token` without an audience, so a bad token (401) can be told apart from a valid token for another audience or account (403).
- `jobs/routes.py`: 204 for DONE, 503 for RETRY, `{"queued": n}` for the sweep. `main.create_app()` mounts them only when `TOPICTRAIL_JOB_QUEUE=cloudtasks`, and they are left out of the OpenAPI schema. The error body for 403 uses a new internal-only code, `FORBIDDEN`.
- Tests with a fake `post` function and a fake verifier: the payload has exactly the two IDs; a wrong audience or email gets 403; a missing or invalid token gets 401; the routes don't exist in local mode.

### Step 8 – Docker, Compose, CI, design documents, README (1.5 h) — R-19, R-25, Decision 6
- Dockerfile: run `scripts/fetch_model.py` at build time with the pinned revision (standard library only; it checks each file's SHA-256 and size, and runs before the code is copied so the model layer stays cached), then set `TOPICTRAIL_MODEL_DIR` and `HF_HUB_OFFLINE=1`.
- Compose: `TOPICTRAIL_JOB_QUEUE=local`. CI smoke test: also check that `content_chunks` exists, and load the model inside the image with `--network none` (M6).
- Class diagram v3: add `textOrigin` to `ContentChunk`, and name the job runner in the background-work note. Data schema: `UNIQUE (userId, contentItemId, position)`, `UNIQUE (userId, id)`, the fingerprint is an HMAC.
- `server/README.md`: a section on background jobs and the new environment variables. `OVERVIEW.md` to-dos.

### Step 9 – Manual checks and throughput (1 h) — R-26
Run `validation.md` §3 on the Docker setup and `scripts/bench_embeddings.py` on a laptop CPU. Record the results in `CHANGELOG.md` and `validation.md` §4.

### Step 10 – PR #48 review fixes (2 h) — R-2a, R-4, R-9, R-12
Copilot's review of 2026-11-17 found four problems; each fix has a regression test.
1. `E5Embedder.token_spans` used the truncating inference tokenizer, so descriptions past about 512 tokens lost their end. A second tokenizer copy without truncation now measures; inference stays capped at 512.
2. The overlap scan stopped one token short of the window end, so a word longer than the overlap was split. It may now reach the end (no overlap).
3. Fixes 1 and 2 change the chunks, so `CHUNKER_VERSION` becomes `chunker-2` and the sweep rebuilds stored chunks.
4. Blank titles: `UploadItem.title` and the OpenAPI schema require a non-space character; the job ends a stored blank title as DONE (`blank_title`) instead of retrying.
5. Migration `004` adds `content_items.embedding_skipped_version`. The job sets it when it ends as DONE without chunks while the item exists (crypto failure, blank title), and the sweep skips items marked with the current version.

## 3. Risks

| Risk | Handling |
|---|---|
| The ONNX export differs from the reference model, or the e5 ONNX files aren't on the Hub at a usable revision | Step 1 compares the outputs. If it fails, export the model ourselves with `optimum` at build time, or fall back to sentence-transformers (Decision 2 alternative) |
| The model makes the image too big or Cloud Run cold starts too slow | Step 1 measures both. Lazy loading (R-23) keeps API-only requests fast. Decision 4's alternative (a separate worker service) stays open for BAC-54 |
| The local runner loses jobs when the process stops | The sweep on start (R-9) re-queues them, and the job is idempotent |
| Memory: the model plus API in one 512 MB Cloud Run instance | Measure resident memory in step 1. BAC-54 sizes the instance |
| The sweep scans all users' items | Only IDs and version columns are read, with a limit. There are a few thousand rows for our self-test |
| Dimension or chunk size chosen here hurts BAC-56's recall | Both are versioned (`embedding_model_version` includes `CHUNKER_VERSION`), so a change re-embeds through the sweep |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, the throughput is recorded, and the diagrams, README and changelogs agree with the code.
