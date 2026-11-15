# BAC-45 – Chunking and CPU embeddings background job: validation

How each requirement in `requirement.md` is proven. Automated tests cover the chunker, the encodings, the job's idempotency, retry and deletion races, the after-commit ordering, the queue adapters and the logs. They use a fake embedder. The real model, the Docker image and throughput are covered by marked model tests and the manual checks.

## 1. Commands (same as CI)

```sh
cd server
ruff check .
ruff format --check .
pytest                                   # PostgreSQL tests need BAC28_TEST_DATABASE_URL
TOPICTRAIL_MODEL_DIR=… pytest -m model   # real-model tests, on demand
docker compose up --build -d && docker compose run --rm api python -m app.migrate up
```

## 2. Automated tests

### `tests/test_migrations.py` (PostgreSQL)

| Test | Requirement |
|---|---|
| After `up`: `content_chunks` has every column from R-1 with the right types and nullability; `chunk_origin` is `{TITLE, DESCRIPTION}` | R-1 |
| A row with `embedding` set but `embedding_model` null, or the reverse, is refused (all-or-none check over the six embedding columns); a row with none of them is allowed | R-1 |
| `position = -1` is refused | R-1 |
| A chunk with user A's `user_id` and user B's `content_item_id` is refused by the composite FK | R-2 |
| A second chunk with the same `(user_id, content_item_id, position)` is refused | R-2 |
| Deleting the `content_items` row deletes its chunks; deleting the user deletes them too | R-2 |
| `down` removes the table and type; `up` again works | R-2 |

### `tests/test_embedding_chunker.py`

| Test | Requirement |
|---|---|
| Title "  Rust   ownership \n explained " with no description gives one chunk: position 0, `TITLE`, "Rust ownership explained" | R-3 |
| Description `""` or only whitespace gives no `DESCRIPTION` chunk | R-3 |
| Title and a 100-token description give positions 0 (`TITLE`) and 1 (`DESCRIPTION`) | R-3 |
| A 600-token description with size 256 and overlap 32 gives 3 windows, each ≤ 256 tokens; window k+1 starts with the last 32 tokens of window k | R-4 |
| A window ends at the last sentence end (". ") inside the limit when there is one, otherwise at a word boundary | R-4 |
| A 700-token title is cut to `title_max` tokens (default 500) | R-4 |
| SentencePiece-style spans (space belongs to the next piece, words split in two): no window starts or ends inside a word | R-4 |
| The same input twice gives identical lists; changing `CHUNKER_VERSION` changes the version string | R-5 |

### `tests/test_embedding_vectors.py`

| Test | Requirement |
|---|---|
| `to_bytes` of 384 floats is 1536 B, little-endian; `from_bytes(to_bytes(v)) == v` | R-15 |
| `binarize([0.5, -0.1, 0.0, 2.0, -3, 1, 1, -1, …])`: first byte is `0b10010110`; 384 dims give 48 B | R-15 |
| Wrong length (383 values) raises | R-6, R-15 |

### `tests/test_embedding_purity.py`

| Test | Requirement |
|---|---|
| `chunker`, `vectors`, `fingerprint` import none of psycopg, fastapi, onnxruntime, tokenizers, socket, urllib, httpx | R-20 |
| Only `app/embedding/model.py` imports `onnxruntime` or `tokenizers` (scan of `app/`) | R-18 |

### `tests/test_embed_item_pg.py` (PostgreSQL, fake embedder, local KEK)

| Test | Requirement |
|---|---|
| Item with title and a 600-token description: job stores 4 chunks, positions 0–3, origins `TITLE, DESCRIPTION×3`, all five embedding columns set, `embedding_dim = 384` | R-3, R-4, R-6 |
| Stored `text`, `embedding`, `embedding_bin` decrypt with AD `(user, "content_chunks", chunk id, field)` and fail with any other field or row id; raw bytes don't contain the title | R-15 |
| `embedding_bin` decrypts to `binarize(embedding)` | R-15 |
| `content_fingerprint` equals HMAC under the user's MAC key and differs from `sha256(text)`; differs between two users with the same title | R-16 |
| Second run: outcome DONE, the same chunk `id`s and `embedded_at`, no writes | R-11 |
| Chunks stored with an older `embedding_model_version`: run replaces them, new version stored, still one set | R-11 |
| Two runs started together (threads, barrier before the write): exactly one set of chunks | R-11 |
| Item deleted after embedding, before the write: DONE, no chunks, no FK error | R-13 |
| Item does not exist / user's KEK destroyed / ciphertext tampered: DONE, nothing stored | R-12 |
| Connection factory raises `OperationalError`: RETRY | R-12 |
| Embedder records whether a transaction was open when called: never | R-14 |
| Captured logs (`caplog`, all levels) of every test above never contain the synthetic title, description, URL or any embedding value | R-17 |

### `tests/test_sync_pg.py` (additions)

| Test | Requirement |
|---|---|
| Upload of 3 items (1 new URL, 1 retry of an accepted id, 1 known URL with a new id): fake queue gets exactly one `enqueue_embed`, for the new item | R-7 |
| Fake queue records `conn.info.transaction_status` at the call: idle (committed) | R-7 |
| Commit forced to fail: 5xx, queue got nothing | R-7 |
| Queue raises: response still 200 with the same `acceptedIds`; log record has no ids or content | R-8 |
| Rejected item (excluded site): nothing queued | R-7 |

### `tests/test_jobs_queue.py`

| Test | Requirement |
|---|---|
| Sweep: of item A (no chunks), B (old model version), C (current), it queues A and B, not C; respects the limit | R-9 |
| `LocalJobQueue`: enqueue then `drain()` runs the job; a RETRY outcome is retried at most 3 times | R-21 |
| `CloudTasksJobQueue` with a fake client: one HTTP task, POST to `…/internal/jobs/embed-item`, OIDC token with the configured service account, body exactly `{"userId", "contentItemId"}` | R-10, R-21 |
| `TOPICTRAIL_JOB_QUEUE` unset → local; `cloudtasks` without worker URL or service account → startup error | R-21 |
| Importing `app.main` and calling `/health` does not load the model (fake loader counts loads) | R-23 |

### `tests/test_jobs_oidc.py`

| Test | Requirement |
|---|---|
| Local mode: `POST /internal/jobs/embed-item` is 404 | R-22 |
| Cloud Tasks mode: no `Authorization` → 401; token with wrong audience or wrong email → 403; valid (fake verifier) → job runs, DONE → 204, RETRY → 503 | R-12, R-22 |
| Body with extra fields or a non-UUID → 422 without echoing the value | R-10, R-17 |

### `tests/test_embedding_model.py` (marked `model`, needs `TOPICTRAIL_MODEL_DIR`)

| Test | Requirement |
|---|---|
| `embed_passages(["…"])` gives one 384-dim vector with norm 1 ± 1e-5 | R-6 |
| ONNX output vs. sentence-transformers reference vectors (stored fixture of 10 synthetic texts): cosine ≥ 0.9999 each | R-18, Decision 2 |
| `embed_query("rust ownership")` is closer to the passage "Rust ownership explained" than to "Banana bread recipe" | R-18 |
| With `HF_HUB_OFFLINE=1` and the `no_network` fixture, loading and embedding work | R-19 |

## 3. Manual checks (Docker Compose, local KEK, synthetic data)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | `docker compose up --build`, migrate, upload one synthetic YouTube item via the extension or `curl` | Within a few seconds, `content_chunks` has rows for the item, all `bytea` columns unreadable, model columns filled | R-1, R-6, R-7, R-15 |
| M2 | Upload the same capture again (same `clientItemId`) and a new capture of the same URL | No new chunks, `embedded_at` unchanged | R-7, R-11 |
| M3 | Stop the API container right after an upload commits but before the job runs (`docker compose kill api` with a sleep injected via `TOPICTRAIL_DEBUG_JOB_DELAY`), start it again | Sweep on start creates the chunks | R-9 |
| M4 | Delete the item row in `psql` | Its chunks are gone | R-2 |
| M5 | `docker compose logs api` after M1–M4 | Only job names, outcomes and durations; no titles, URLs or numbers from embeddings | R-17 |
| M6 | Inspect the image: `docker run --rm --network none <image> python -c "from app.embedding import model; model.load(); print(model.dim())"` | Prints 384 with networking disabled | R-19 |
| M7 | `docker image ls` | Image size recorded in §4 | R-26 |
| M8 | `python scripts/bench_embeddings.py` on a laptop | Items/min recorded in §4 | R-26 |

## 4. Measurements (filled in during step 1 and step 9)

### Model comparison

| | multilingual-e5-small | Qwen3-Embedding-0.6B (→ 384) |
|---|---|---|
| Licence | | |
| Parameters | | |
| Native / stored dimension | | |
| Max input tokens | | |
| Languages (incl. Danish?) | | |
| Files on disk | | |
| Image size increase | | |
| CPU latency per chunk, batch 1 / 16 | | |
| Resident memory after load | | |
| ONNX vs. reference cosine (min) | | |

### Throughput (laptop CPU)

| Machine | Batch | Items | Avg chunks/item | Items/min |
|---|---|---|---|---|
| | | | | |

## 5. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-15; decision 6 pending review)
- [ ] Model choice justified with the §4 comparison
- [ ] All automated tests in section 2 written and passing
- [ ] Manual checks M1–M8 run and recorded in `CHANGELOG.md`
- [ ] Throughput recorded in §4
- [ ] Class diagram v3, data schema and `server/README.md` updated
- [ ] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
