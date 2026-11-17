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
| `down` of `004` removes only `content_items.embedding_skipped_version`; `content_chunks` stays | R-2a |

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
| One token per character, a 60-letter word filling the 32-token overlap: the next window starts after the word, not inside it (PR #48 review) | R-4 |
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
| `chunker`, `vectors`, `fingerprint`, `errors`, `version` import none of psycopg, fastapi, onnxruntime, tokenizers, socket, urllib, httpx | R-20 |
| Only `app/embedding/model.py` imports `onnxruntime` or `tokenizers` (scan of `app/`) | R-18 |

### `tests/test_embed_item_pg.py` (PostgreSQL, fake embedder, local KEK)

| Test | Requirement |
|---|---|
| Item with title and a 600-token description: job stores 4 chunks, positions 0–3, origins `TITLE, DESCRIPTION×3`, all six embedding columns set, `embedding_dim = 384` | R-3, R-4, R-6 |
| Stored `text`, `embedding`, `embedding_bin` decrypt with AD `(user, "content_chunks", chunk id, field)` and fail with any other field or row id; raw bytes don't contain the title | R-15 |
| `embedding_bin` decrypts to `binarize(embedding)` | R-15 |
| `content_fingerprint` equals HMAC under the user's MAC key and differs from `sha256(text)`; differs between two users with the same title | R-16 |
| Second run: outcome DONE, the same chunk `id`s and `embedded_at`, no writes | R-11 |
| Chunks stored with an older `embedding_model_version`: run replaces them, new version stored, still one set | R-11 |
| Two runs started together (threads, barrier before the write): exactly one set of chunks | R-11 |
| Item deleted after embedding, before the write: DONE, no chunks, no FK error | R-13 |
| Item does not exist / user's KEK destroyed / ciphertext tampered: DONE, nothing stored | R-12 |
| Connection factory raises `OperationalError`: RETRY | R-12 |
| Undecryptable item: `embedding_skipped_version` set to the model version; a stored item stays unmarked | R-2a, R-12 |
| Stored blank title (`"   "`, encrypted): DONE, embedder never called, no chunks, item marked | R-12 |
| Upload `title` of only whitespace is refused by `UploadItem` and by the OpenAPI schema; " Rust " is accepted (`tests/test_api_contract.py`) | R-12 |
| Embedder records whether a transaction was open when called: never | R-14 |
| Captured logs (`caplog`, all levels) of every test above never contain the synthetic title, description or URL (an autouse fixture); a run whose embedder fails with the text in its error message logs neither the text nor the user or item ID | R-17 |

### `tests/test_jobs_pg.py` (PostgreSQL, recording queue from `conftest.py`)

| Test | Requirement |
|---|---|
| Upload of 4 items (1 new URL, 1 retry of an accepted id, 1 known URL with a new id, 1 excluded site): the queue gets exactly one `enqueue_embed`, for the new item | R-7 |
| At each `enqueue_embed` call, a separate connection already sees the item (it was committed) | R-7 |
| Commit forced to fail: 5xx, queue got nothing | R-7 |
| Queue raises: response still 200 with the same `acceptedIds`; log record has no ids or content | R-8 |
| Sweep: of item A (no chunks), B (old model version), C (current), it queues A and B, not C, oldest first; respects the limit | R-9 |
| Sweep: an older item marked impossible with version v1 doesn't take the only slot (`limit=1`) from a newer item; with v2 both are found | R-9 |
| `LocalJobQueue` behind the real upload route, with the fake embedder: after `drain()` the uploaded item has its chunks | R-7, R-21 |

### `tests/test_jobs_queue.py`

| Test | Requirement |
|---|---|
| `LocalJobQueue`: enqueue then `drain()` runs the job; a RETRY outcome is retried at most 3 times and stops at DONE; a task that raises doesn't stop the worker and its message isn't logged | R-17, R-21 |
| No database at start-up: the app starts, `/health` answers, uploads would go to `NoJobQueue`, which logs a warning without IDs | R-8, R-21 |
| `TOPICTRAIL_JOB_QUEUE` unset → local; an unknown value → start-up error | R-21 |
| Starting `app.main` and calling `/health` does not load the model (a counting stand-in for the loader stays at 0) | R-23 |

### `tests/test_jobs_oidc.py`

| Test | Requirement |
|---|---|
| `oidc.check`: no or non-bearer header, a bad signature or a non-Google issuer → 401; wrong audience, wrong email or unverified email → 403; our tasks account → accepted | R-22 |
| Local mode: both internal endpoints are 404 | R-22 |
| Cloud Tasks mode: no `Authorization` or an invalid token → 401; token with wrong audience or wrong email → 403, and no job runs; valid (fake verifier) → job runs, DONE → 204, RETRY → 503; sweep → 200 `{"queued": n}` | R-12, R-22 |
| Body with extra fields, a non-UUID or a missing ID → 422 without echoing the value | R-10, R-17 |
| The internal routes are not in the app's OpenAPI schema | R-22 |
| `CloudTasksJobQueue` with a fake `post`: one task, POST to `…/internal/jobs/embed-item`, OIDC token for the configured account and audience, no task name, body exactly `{"userId", "contentItemId"}`; a refused task raises without IDs in the message | R-10, R-21 |
| `cloudtasks` without queue, worker URL or service account, or with an `http://` worker URL → start-up error | R-21 |

### `tests/test_embedding_model.py` (marked `model`, needs `TOPICTRAIL_MODEL_DIR`)

| Test | Requirement |
|---|---|
| `embed_passages(["…"])` gives one 384-dim vector with norm 1 ± 1e-5 | R-6 |
| ONNX output vs. sentence-transformers reference vectors (stored fixture of 12 synthetic texts): cosine ≥ 0.9999 each | R-18, Decision 2 |
| `embed_query("rust ownership")` is closer to the passage "Rust ownership explained" than to "Banana bread recipe" | R-18 |
| With `HF_HUB_OFFLINE=1` and the `no_network` fixture, loading and embedding work | R-19 |
| A 1500-sentence text: `token_spans` gives more than 1024 spans and reaches the last character; the last chunk ends with the last sentence (PR #48 review) | R-4 |
| `tests/test_fetch_model.py`: the build script pins the same model ID, revision and files as `app/embedding/`, each with a SHA-256 and size | R-19 |

## 3. Manual checks (Docker Compose, local KEK, synthetic data)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | `docker compose up --build`, migrate, upload one synthetic YouTube item via the extension or `curl` | Within a few seconds, `content_chunks` has rows for the item, all `bytea` columns unreadable, model columns filled | R-1, R-6, R-7, R-15 |
| M2 | Upload the same capture again (same `clientItemId`) and a new capture of the same URL | No new chunks, `embedded_at` unchanged | R-7, R-11 |
| M3 | Make a job "lost": `DELETE FROM content_chunks` in `psql` (the item stays), then `docker compose restart api` | The sweep at start-up creates the chunks again; the log shows `job=sweep outcome=done found=1 queued=1` | R-9 |
| M4 | Delete the item row in `psql` | Its chunks are gone | R-2 |
| M5 | `docker compose logs api` after M1–M4 | Only job names, outcomes and durations; no titles, URLs or numbers from embeddings | R-17 |
| M6 | Inspect the image: `docker run --rm --network none <image> python -c "from app.embedding.model import get_embedder; print(get_embedder().embed_passages(['x']).shape)"`. CI runs the same check in `compose-smoke` | Prints `(1, 384)` with networking disabled | R-19 |
| M7 | `docker image ls` | Image size recorded in §4 | R-26 |
| M8 | `TOPICTRAIL_MODEL_DIR=… python scripts/bench_embeddings.py` (and `--threads 1`) on a laptop | Items/min recorded in §4 | R-26 |

## 4. Measurements

### Step 1: model comparison (2026-11-15)

Setup: Windows 11 laptop, Intel Core i7-10850H (6 cores, 12 threads, no AVX-512), 32 GB RAM. Python 3.14.7, onnxruntime 1.32.0, tokenizers 0.23.3. Reference: sentence-transformers 6.3.0 on torch 2.15.0+cpu. Corpus: 200 synthetic items (`corpus.py` in the spike, seed 45; half English, half Danish). 20% have no description, 30% have about 200 characters, 30% about 1000 and 20% about 4500. That gives 495 e5 chunks (2.48 per item, mean 120 tokens, max 261). No captured data. Spike scripts were kept outside the repo; the reusable parts became `scripts/compute_centre.py` and `tests/fixtures/e5_reference.json`.

| | multilingual-e5-small, fp32 ONNX (chosen) | e5-small, int8 (our dynamic quantization) | Qwen3-Embedding-0.6B, int8 ONNX (→ 384) |
|---|---|---|---|
| Licence | MIT | MIT | Apache-2.0 (the ONNX export is by onnx-community, a third party) |
| Parameters | ~118 M | ~118 M | ~600 M |
| Native / stored dimension | 384 / 384 | 384 / 384 | 1024 / 384 (Matryoshka cut) |
| Languages | ~100 (XLM-R base, incl. Danish; per model card) | same | 100+ (per model card) |
| Model file | 470 MB (official `onnx/model.onnx` at `614241f622f5`) | 118 MB | 614 MB (fp32 export is 2.4 GB) |
| Load time | 1.7 s | 0.9 s | 2.3 s |
| Resident memory after load / after the run | 749 MB / 990 MB | 400 MB / 650 MB | 676 MB / 2867 MB |
| CPU latency per chunk, batch 1 / 16 (all threads) | 31 ms / 72 ms | 31 ms / 62 ms | 540 ms / 781 ms |
| Throughput, all threads | **417 items/min** | 500 items/min | 39 items/min |
| Same, 2 threads / 1 thread | 285 / 210 items/min | – / 238 items/min | not run (stopped; about 10× slower already) |
| vs. sentence-transformers reference (12 synthetic texts) | min cosine 0.9999999, max abs diff 1.5e-7 | cosine vs fp32: min 0.976, mean 0.990 (300 texts) | not checked |
| Top-10 overlap with fp32 (8 queries) | – | 0.76 mean | – |

Packages installed (Windows wheels): onnxruntime 55 MB + tokenizers 8 MB + numpy 35 MB, about 100 MB. torch 560 MB + transformers 129 MB + scipy 116 MB + scikit-learn 45 MB + numpy, about 900 MB. The whole virtual environments were 196 MB and 1.2 GB. Model weights are about 470 MB either way. The Docker image size is measured in M7.

**Findings**
1. **Model: e5-small (decision 1 confirmed).** Qwen3-0.6B is about 10× slower on this CPU and peaks near 2.9 GB of memory, even in int8. Its quality advantage can't pay for that on Cloud Run CPUs.
2. **Runtime: ONNX fp32 (decision 2 confirmed).** It matches the reference exactly, and its packages are about 800 MB smaller than PyTorch's. int8 saves about 350 MB of memory but changed a quarter of each query's top-10 results, so it isn't used now. It stays an option if BAC-54 has to cut memory. The Hub's `model_qint8_avx512_vnni.onnx` was not tried: this laptop has no AVX-512, and Cloud Run doesn't guarantee it.
3. **Padding costs more than batching saves.** A batch of 16 mixed-length chunks is slower *per chunk* than batch 1, because every chunk is padded to the longest one. The job embeds one item's chunks per call, which is what the throughput row measures.
4. **Memory: about 1 GB per process with the model loaded.** Since the worker runs in the API service (decision 4), BAC-54 must give that service at least 1 GiB, probably 2 GiB. Cloud Run's 512 MiB default is too small.
5. **The 1-bit copy needs centring (new R-15a).** e5 vectors share one dominant direction: the mean vector's norm is 0.92, and 77% of dimensions have the same sign in over 90% of passages. On 358 synthetic texts and 12 queries, the share of the float top-10 found in the Hamming top-50 was 0.69 on average (worst query 0.0) with plain sign bits. With the committed centre (`e5_centre.f32`, norm 0.916, from 368 separate synthetic texts) it was 0.82 (worst 0.5). The synthetic corpus is template-heavy, so its float top-10 contains near-ties, and these numbers are pessimistic. Even so, **BAC-56 should measure recall on realistic data and probably keep more than 50 candidates** (the scan is cheap).
6. **Tokenizer quirk.** The ONNX repo's `tokenizer.json` turns trailing whitespace into an extra `▁` token, which the reference tokenizer drops. That made one reference text differ (cosine 0.99935). The wrapper strips input. Chunks are already clean (R-3).
7. **SentencePiece offsets.** The space belongs to the next token, so the chunker's first word-boundary rule never fired. It was fixed in step 3 (see `CHANGELOG.md`).

### Throughput (laptop CPU)

| Machine | Threads | Batch | Items | Avg chunks/item | Items/min |
|---|---|---|---|---|---|
| i7-10850H, Windows 11, fp32 ONNX | all (12) | one item's chunks | 200 | 2.48 | 417 |
| same | 2 | one item's chunks | 200 | 2.48 | 285 |
| same | 1 | one item's chunks | 200 | 2.48 | 210 |

These figures are the model alone (tokenize, chunk, embed). Step 9 measures the full job, including decryption, encryption and database writes, in Docker.

### Step 9: the job's own work (2026-11-15)

`scripts/bench_embeddings.py` runs what `embed_item` does between its read and its write:
- decrypt the title and description;
- chunk, fingerprint and embed;
- encrypt the text, the embedding and the 1-bit copy.

The two database round trips are left out. Same laptop as step 1, Python 3.14.7, onnxruntime 1.32.0, one item per model call.

The 200 items are synthetic (seed 45):
- English and Danish titles of 4–12 words;
- descriptions of 0, 200, 600 or 1,500 characters, evenly split.

That gives 2.06 chunks per item (max 3). These items are shorter than step 1's corpus (2.48 chunks per item), so the numbers are not directly comparable with the model-alone row above.

| Threads | Throughput | Per item, median | Per item, p95 |
|---|---|---|---|
| all (12) | 931 items/min | 31 ms | 183 ms |
| 1 | 327 items/min | 76 ms | 540 ms |

Image size (M7, CI 2026-11-15): `topictrail-api:local` is **1.41 GB**, of which about 490 MB is the model.

Decryption, fingerprints and encryption cost little next to the model. The database part (two connections, one locked write) still needs a measurement in Docker (M1).

### Manual checks M1–M5 (2026-11-16)

Docker Compose on the step 1 laptop (Docker 29.9.2, Compose 5.6.1), local KEK, a fresh database. Real sign-in: a Compose override gave the api container `FIREBASE_PROJECT_ID=topictrail` and gcloud Application Default Credentials (read-only). The extension's dev build (`npm run dev`) uploaded to `http://127.0.0.1:8000`. Captured data: one public YouTube video watched for the check, which is not synthetic. Its title and description are stored encrypted, and the item was deleted in M4.

| # | Result |
|---|---|
| M1 | **Pass.** The extension's upload returned 200, then `job=embed_item outcome=done reason=stored duration_ms=4548`; that duration includes loading the model, since it was the process's first job. One chunk: position 0, `TITLE`, `intfloat/multilingual-e5-small`, `614241f622f5\|centre-1\|chunker-1`, dim 384. The extension sent no description for this video, so there is no `DESCRIPTION` chunk (R-3). `text`, `embedding` and `embedding_bin` are 65, 1569 and 81 bytes: Tink ciphertext with a shared 5-byte key prefix, not valid UTF-8. `embedding` is 1536 + 33 bytes and `embedding_bin` is 48 + 33 bytes. Captured 16:53:06.7, embedded 16:53:17.0; most of the gap is the extension's 10 s sync delay. |
| M2 | **Pass** (new capture of the same URL). Watching the same video again gave an upload with 200 and no job. The same item was updated (`last_captured_at` 16:55:36, 2 events). The chunk `id` and `embedded_at` (16:53:17.048107) were unchanged. Sending the same `clientItemId` again can't be triggered from the extension UI; `test_jobs_pg.py` covers it. |
| M3 | **Pass.** `DELETE FROM content_chunks` (the item stayed), then `docker compose restart api`. The log showed `job=sweep outcome=done found=1 queued=1` and `job=embed_item outcome=done reason=stored duration_ms=1928` (that duration includes loading the model). The chunk was rebuilt about 4 s after the restart, with a new `id` and the same position, origin and model version. Before the logging fix of 2026-11-16, this INFO line did not reach the container log. |
| M4 | **Pass.** Deleting the `content_items` row removed its chunk and events (0 / 0 / 0). |
| M5 | **Pass.** The full api log (28 lines) has only uvicorn request lines (method, path, status) and `job=… outcome=… reason=… duration_ms=… found=… queued=…`. A search for the video ID, `youtube`, `watch?`, the item and chunk IDs, the account email and vector-like numbers found nothing. |

Side finding for the extension (not BAC-45): for this video the YouTube content script captured no description (`readDescription`).

### Throughput with the database (2026-11-16)

`scripts/bench_embeddings.py --database` runs the real `embed_item.run` once per item against the Compose PostgreSQL 14. That includes both connections from the pool, the item lock and the chunk write. It creates one synthetic user with throw-away local keys and inserts the same 200 synthetic items as step 9 (seed 45, 2.06 chunks per item). It deletes the user at the end, and with it the items and chunks; afterwards no bench rows were left. Every job ended `DONE` with its chunks stored.

The setup was the api container, not the Windows venv of step 9: Python 3.12.16, onnxruntime 1.32.0, Docker Desktop with 12 CPUs and 16 GB, on the same i7-10850H laptop. To compare like with like, the no-database mode was run in the same container.

| Mode (same container) | Threads | Throughput | Per item, median | Per item, p95 |
|---|---|---|---|---|
| Job's own work, no database | all (12) | 1013 items/min | 26 ms | 165 ms |
| Full job with database | all (12) | 848 / 950 items/min (two runs) | 35 / 34 ms | 182 / 171 ms |
| Job's own work, no database | 1 | 414 items/min | 52 ms | 419 ms |
| Full job with database | 1 | 393 items/min | 58 ms | 443 ms |

**Findings**
1. **The database adds about 6–9 ms per item** (median), or 5–15% of throughput. The model still dominates. Run-to-run variation is about ±6%, as the two all-thread runs show.
2. **The container is faster than the Windows venv** (414 vs 327 items/min with 1 thread, without the database). That's Linux with Python 3.12 against Windows with Python 3.14, so step 9's Windows figures are a conservative bound.
3. **For BAC-54:** one Cloud Run instance on 1 vCPU should manage roughly 350–400 items/min, if its CPU is comparable. That is far more than one user's capture rate. This is a laptop figure; Cloud Run CPUs and the network round trip to Cloud SQL still need measuring there.

## 5. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-15; decision 6 pending review)
- [x] Model choice justified with the §4 comparison (2026-11-15)
- [x] All automated tests in section 2 written and passing (CI run 43730904012: 258 passed; `-m model`: 5 passed locally)
- [x] Manual checks M1–M8 run and recorded in `CHANGELOG.md` (M6, M7, M8 done 2026-11-15; M1–M5 done 2026-11-16, see §4)
- [x] Throughput recorded in §4 (model alone and the job's own work: done 2026-11-15; with the database: done 2026-11-16, 848–950 items/min on all threads and 393 on 1 thread, in Docker)
- [x] Class diagram v3, data schema and `server/README.md` updated (2026-11-15)
- [x] Feature and top-level `CHANGELOG.md` entries written (2026-11-15)
- [x] CI green (2026-11-15, all five jobs)
