# BAC-45 – Chunking and CPU embeddings background job: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-23 — R-23 changed by BAC-56

**Who:** Samuel (with Claude Code), in the BAC-56 code pull request.

**Why:** Semantic search embeds the query inside the request, so the API process may now load the model (BAC-56 R-20, Decision 3).

**What changed:** `requirement.md` R-23 notes the change; `get_embedder`'s docstring in `app/embedding/model.py` says the first semantic search may load the model. Nothing else in BAC-45 changes.

## 2026-11-17 — PR #48 review fixes

**Who:** Habib (with Claude Code).

**Why:** Copilot's review of PR #48 found four real problems: long descriptions lost their end, the sweep could get stuck on items that can never be embedded, a blank title made the job retry forever, and the chunk overlap could start inside a long word.

**What changed:**
- Code: `token_spans` measures with an untruncated tokenizer copy; the overlap scan may reach the window end; `CHUNKER_VERSION` is `chunker-2`; the upload refuses blank titles (also in `openapi.yaml`); migration `004` adds `content_items.embedding_skipped_version`, which the job sets when it ends as DONE without chunks, and the sweep skips items marked with the current version.
- Spec: new R-2a; R-4, R-9 and R-12 updated; plan step 10; new rows in `validation.md` §2.
- Tests: one regression test per fix, plus the 004 downgrade. The full server suite ran locally against PostgreSQL 14 and the real model (272 passed; the 2 key-file permission tests fail on Windows only, as before this change).

## 2026-11-16 — Step 9: throughput with the database

**Who:** Habib (with Claude Code).

**Why:** The last open item in the definition of done. The M1/M3 job times included loading the model, so they could not serve as a throughput figure.

**What changed:**
- `server/scripts/bench_embeddings.py` gains `--database`. It runs the real `embed_item.run` per item against PostgreSQL: both round trips, the item lock and the write. It uses one synthetic user with throw-away keys, deleted at the end. The no-database mode is unchanged; both modes now share one report function.
- Run inside the api container against the Compose database, 200 synthetic items, 2.06 chunks per item:
  - All threads: **848 / 950 items/min** with the database (two runs), against 1013 without.
  - 1 thread: **393 items/min** with the database, against 414 without.
  - The database adds about 6–9 ms per item at the median.
- The container measures faster than step 9's Windows venv (414 vs 327 items/min, 1 thread, no database), so the Windows figures are conservative.
- Recorded in `validation.md` §4, and the definition of done is now fully ticked.

**Backup:** Git history.

## 2026-11-16 — Step 9 (part): job log lines reach the container log

**Who:** Habib (with Claude Code).

**Why:** While preparing M1–M5 in Docker, `docker compose logs api` showed only warnings and errors. Nothing configured the app's `topictrail.*` loggers, and uvicorn configures only its own, so INFO lines such as `job=sweep outcome=done …` were dropped. M3 expects that line, and Cloud Run would have lost it too.

**What changed:**
- `server/logging.json`: uvicorn's log config, which keeps uvicorn's own output and adds `topictrail` at INFO, printed as `INFO topictrail.jobs job=… outcome=…`.
- `server/Dockerfile` copies it and starts uvicorn with `--log-config logging.json`. Logging under pytest is unchanged, so the R-17 `caplog` checks still see every level.
- `server/tests/test_logging_config.py` applies the config in a subprocess: the sweep's INFO line is printed, DEBUG is not, and the image uses the file.
- Checked in Compose: after a rebuild, start-up logs `INFO topictrail.jobs job=sweep outcome=done found=0 queued=0`.
- **M1–M5 run and passed**, in Docker Compose with real Firebase sign-in from the extension's dev build. Details are in `validation.md` §4. In short:
  - M1: one encrypted `TITLE` chunk with the model columns filled.
  - M2: a re-capture of the same URL stored nothing new.
  - M3: the start-up sweep logged `found=1 queued=1` and rebuilt the chunk.
  - M4: deleting the item cascaded to its chunk.
  - M5: no content or IDs in the logs.
  The `clientItemId`-resend part of M2 is covered by `test_jobs_pg.py`, not by hand.
- The data was one public YouTube video, not synthetic, deleted in M4. The extension captured no description for it, which is a capture-side finding, not BAC-45.
- Throughput with the database is still open: both job times measured (4.5 s and 1.9 s) include loading the model.
- Setup notes for anyone repeating this:
  - The api needs `FIREBASE_PROJECT_ID` and Application Default Credentials. We used `gcloud auth application-default login` plus `set-quota-project topictrail`, mounted read-only through a local Compose override that is not in the repo.
  - The extension must be the dev build (`.output/chrome-mv3-dev`) with `WXT_API_BASE_URL=http://127.0.0.1:8000`. An older unpacked `chrome-mv3` build has the same extension ID but still uploads to the mock on port 4010.

**Backup:** Git history.

## 2026-11-15 — Step 9 (part): throughput of the job's own work; M8

**Who:** Habib (with Claude Code).

**Why:** R-26 asks for throughput on a laptop CPU. Docker isn't installed on this laptop, so the checks that need Docker (M1–M5, M7) are still open.

**What changed:**
- `server/scripts/bench_embeddings.py` times what the job does between its read and its write: decrypt, chunk, fingerprint, embed, encrypt. Database time is not included.
- **M8 run:** i7-10850H, 200 synthetic items, 2.06 chunks per item. All 12 threads: **931 items/min** (median 31 ms per item, p95 183 ms). 1 thread: **327 items/min** (median 76 ms, p95 540 ms). Recorded in `validation.md` §4. The items are shorter than step 1's corpus, so this is not comparable with the model-alone 417 items/min.
- The real-model tests (`pytest -m model`) were re-run after the `version.py` move: 5 passed.
- `validation.md` corrections:
  - M3 no longer relies on a debug delay that was never built; it deletes the chunks and restarts the API instead.
  - The reference fixture has 12 texts, not 10.
  - The purity row lists `errors` and `version`.
- **CI found:** on the step 8 commit, the image built, and both model files downloaded with their SHA-256 checks passing. The new offline-model step then failed with `docker: invalid reference format`: `docker compose config --images api` didn't give a usable image name. Fixed by naming the image `topictrail-api:local` in `compose.yaml` and running that name. The step now also prints the image size (M7).
- **M6 and M7 in CI** (run 43730904012, all jobs green): the image loads the model and embeds a text with `--network none` (`model ok (1, 384)`); image size 1.41 GB.
- Still open: M1–M5 (need Docker) and throughput including the database.

**Backup:** Git history.

## 2026-11-15 — Step 8: Docker, Compose, CI, design documents, README

**Who:** Habib (with Claude Code).

**Why:** Plan step 8 (R-19, R-25, Decision 6).

**What changed:**
- `server/scripts/fetch_model.py` downloads `onnx/model.onnx` and `onnx/tokenizer.json` at the pinned revision. It checks each file's SHA-256 and size against the values the Hub publishes for that revision, which match the files measured in step 1, and fails the build otherwise. `tests/test_fetch_model.py` keeps its constants in step with `app/embedding/`.
- `server/Dockerfile` runs the script before copying the code, then sets `TOPICTRAIL_MODEL_DIR` and `HF_HUB_OFFLINE=1`. The image grows by about 490 MB.
- `compose.yaml`: `TOPICTRAIL_JOB_QUEUE=local`.
- CI `compose-smoke` also checks that `content_chunks` exists, and embeds one text inside the built image with `--network none` (M6 in CI).
- Class diagram v3: `ContentChunk.textOrigin` (Decision 6) and the job runner in the background-work note. Data schema: the owner-paired unique keys, the HMAC fingerprint and the centred 1-bit copy.
- `server/README.md` has a BAC-45 section. `OVERVIEW.md` has to-dos for BAC-54 (memory, queue, scheduler) and BAC-56 (`embed_query`, the centre, recall). The top-level `CHANGELOG.md` has an entry.

**Backup:** Git history.

## 2026-11-15 — Step 7: Cloud Tasks adapter and internal endpoints

**Who:** Habib (with Claude Code).

**Why:** Plan step 7 and Decision 5: the production queue and the endpoints Cloud Tasks calls, built now and tested with fakes (R-10, R-21, R-22).

**What changed:**
- `app/jobs/cloud_tasks.py`: `CloudTasksJobQueue` and `CloudTasksSettings` (`TOPICTRAIL_TASKS_QUEUE`, `TOPICTRAIL_WORKER_URL`, `TOPICTRAIL_TASKS_SERVICE_ACCOUNT`, optional `TOPICTRAIL_TASKS_AUDIENCE`). **Changed from the plan:** it calls the Cloud Tasks REST API through google-auth instead of using the `google-cloud-tasks` client, which would bring a gRPC stack for one call. `google-auth[requests]` is now a direct dependency; it was already installed through firebase-admin.
- `app/jobs/oidc.py`: a missing or invalid token gets 401; a Google token for another audience or account gets 403.
- `app/jobs/routes.py`: `POST /internal/jobs/embed-item` (204 for DONE, 503 for RETRY) and `POST /internal/jobs/sweep-embeddings` (`{"queued": n}`). They are left out of the OpenAPI schema. `app/main.py` now has `create_app()`, which mounts them only in `cloudtasks` mode. `problems.py` gains an internal-only `FORBIDDEN` code.
- `app/jobs/runtime.py`: `run_embed` and `run_sweep` are shared by the local runner and the endpoints.
- `tests/test_jobs_oidc.py` (27 tests, no network).
- Known limit, for BAC-54: in `cloudtasks` mode the upload creates one task per new item during the request, which is one HTTPS call each. That's fine for a few items per upload; a large first sync may need batching or the local thread to send them.

**Backup:** Git history.

## 2026-11-15 — Step 6: queue, sweep and upload hook

**Who:** Habib (with Claude Code).

**Why:** Plan step 6: new items must reach the job after their upload commits, and items whose job was lost must be found again (R-7 to R-10, R-21).

**What changed:**
- `UploadResult.new_item_ids`. The upload route queues one `embed_item` job per newly inserted item after `upload_items` has returned, which is after the commit. A queue error is logged by type only and the upload still answers 200 (R-8).
- `app/jobs/queue.py`: the `JobQueue` protocol, `LocalJobQueue` (one daemon thread, up to 3 retries with a back-off) and `NoJobQueue` (used when there is no database at start-up; it drops jobs with a warning). `app/jobs/runtime.py` starts and stops the queue from the app's lifespan and queues the sweep once at start-up. `TOPICTRAIL_JOB_QUEUE` must be `local` (the default) or `cloudtasks`; the Cloud Tasks side comes in step 7.
- `app/jobs/sweep.py`: `find_items` returns items without chunks of the current `embedding_model_version`, oldest first, up to 500, across all users.
- `app/embedding/version.py` holds `MODEL_VERSION`, so the sweep needs no ONNX Runtime import (R-23).
- Tests: `test_jobs_pg.py` (upload hook, committed-before-queued check from a second connection, failed commit, queue failure, sweep, the local runner end to end) and `test_jobs_queue.py` (retries, a crashing task, configuration, start-up without a database and without loading the model). The `api` fixture now uses a recording queue.
- Step 5 in CI: 15 of 16 job tests passed against PostgreSQL on the first run. The failure was in the test itself: the 600th synthetic word ends with a full stop, so the last chunk ends in `zq599.`. The test now also checks the exact count of 4 chunks, as `validation.md` predicted. Validation still said "five" embedding columns in one row; corrected to six.

**Backup:** Git history.

## 2026-11-15 — Step 5: chunk repository and the `embed_item` job

**Who:** Habib (with Claude Code).

**Why:** Plan step 5: the job that turns a stored item into encrypted chunks with embeddings (R-11 to R-17).

**What changed:**
- `app/repo/chunks.py` (`current`, `replace`). `items.find_text`, `items.lock_item` and `users.find_by_id` are added next to the existing queries.
- `app/jobs/embed_item.py`. `run` returns DONE or RETRY: a missing user or item, a destroyed key or an undecryptable item gives DONE; a database or model failure, or anything unexpected, gives RETRY. It logs the job name, the outcome, a fixed reason and the duration, never IDs or text. After locking the item, the write repeats the "already current?" check, so two copies of the job running at once write one set of chunks and the loser changes nothing.
- `ModelUnavailableError` moves to `app/embedding/errors.py`, so the job can catch it without importing ONNX Runtime (R-23).
- The job takes a `get_embedder` function instead of an embedder, so a model that fails to load becomes a RETRY outcome.
- `tests/test_embed_item_pg.py` (16 tests): what is stored and how it is encrypted, associated-data binding, the per-user fingerprint, no transaction open while the model runs, idempotency, a new model version, concurrent runs, deletion during embedding, DONE and RETRY cases, and logs.
- Spec: R-18 and the plan named `count_tokens`, but the code has used `token_spans` since step 3, so they were corrected. Plan step 5 now matches the code's names.
- The PostgreSQL tests run only in CI (no local PostgreSQL; `pgserver` has no Python 3.14 build).

**Backup:** Git history.

## 2026-11-15 — Step 1 (model spike) results and step 4 (model wrapper)

**Who:** Habib (with Claude Code).

**Why:** The decisions on model and runtime had to be checked with measurements before the job is built on them (plan step 1). Step 4 wraps the chosen model.

**What changed:**
- `validation.md` §4 is filled in. On an i7-10850H laptop, e5-small fp32 on ONNX Runtime does 417 items/min with all threads and 210 with 1 thread, and needs about 750 MB of memory after loading. Qwen3-Embedding-0.6B (int8) does 39 items/min and peaks at about 2.9 GB. Decisions 1 and 2 are confirmed. e5-small int8 was rejected for now: a quarter of each query's top-10 results changed.
- **Found: e5's 1-bit copy is weak without centring.** Plain sign bits put 0.69 of the float top-10 into the Hamming top-50, with a worst query at 0.0. With a fixed centre vector it was 0.82, worst 0.5. New R-15a: `embedding_bin` is taken after subtracting a committed centre (`app/embedding/e5_centre.f32`, built by `scripts/compute_centre.py` from synthetic texts). Its version is part of `embedding_model_version`, and BAC-56 must use the same centre for queries. BAC-56 should also measure recall on realistic data and probably keep more than 50 candidates.
- **Found: the ONNX repo's tokenizer turns trailing whitespace into an extra token**, so one reference text came out at cosine 0.99935. `embed_passages` and `embed_query` now strip their input. After that the ONNX output matches the sentence-transformers reference (min cosine 0.9999999, max difference 1.5e-7).
- **Found: memory.** About 1 GB per process with the model loaded, so the API service (decision 4) needs at least 1 GiB on Cloud Run. Noted for BAC-54.
- `app/embedding/model.py` (`E5Embedder`, lazy `get_embedder`, `ModelUnavailableError`) and `app/embedding/fake.py`. Model tests are marked `model`: 5 pass locally with `TOPICTRAIL_MODEL_DIR` set, including loading with the network blocked. CI skips them. `tests/fixtures/e5_reference.json` holds 12 synthetic reference vectors. `pyproject.toml` gains `numpy`, `onnxruntime`, `tokenizers`, the `model` marker and the centre file as package data.
- Local run: ruff clean; pytest 162 passed, 40 skipped, and the same 2 Windows-only failures in `test_crypto_kek.py`.

**Backup:** Git history.

## 2026-11-15 — Steps 2–3: migration, pure functions, chunker fixes from the real tokenizer

**Who:** Habib (with Claude Code).

**Why:** Build steps 2 and 3. The e5 tokenizer behaves differently from the whitespace tokenizer the first tests used.

**What changed:**
- Migration `003_content_chunks` with tests (columns, the all-or-none check over the **six** embedding columns, owner-paired FK, cascade, downgrade). R-1 said "five" columns; corrected. The PostgreSQL tests run only in CI (no local PostgreSQL or Docker on this laptop).
- `app/embedding/chunker.py`, `vectors.py`, `fingerprint.py` and their tests; `UserCipher.mac` for the keyed fingerprint.
- **Found:** e5's tokenizer (SentencePiece) puts the space at the start of the next token (`▁owner` spans " owner"), so token spans have no gaps. The first word-boundary rule looked for gaps and would never have found one, and the overlap could start a window inside a word. Fixed: a boundary is a token whose successor starts with a space, and the overlap starts at the next word start (so it is at most 32 tokens). A new test uses SentencePiece-style spans. R-4 and `validation.md` updated.
- The title limit is 500 tokens, not 512, to leave room for the `passage: ` prefix and special tokens (R-4).
- Local run: ruff clean; pytest 161 passed, 35 skipped (PostgreSQL), and 2 failed in `test_crypto_kek.py`. Those 2 check POSIX file modes, which Windows doesn't have; they pass in CI on Linux and aren't touched here.

**Backup:** Git history.

## 2026-11-15 — Decisions agreed

**Who:** Habib (decided), with Claude Code.

**Why:** The spec needs its decisions settled before code is written.

**What changed:** `requirement.md` §6 is now "Decisions (agreed 2026-11-15)". Decisions 1–5 were taken as proposed: multilingual-e5-small, ONNX Runtime instead of PyTorch, a sweep instead of an outbox, the worker in the API service, and the Cloud Tasks adapter built now and tested with fakes. Decision 6 (`textOrigin` on `ContentChunk`) wasn't asked and stands as proposed until the PR review. Step 1's measurements can still revise decisions 1 and 2. `validation.md`: the first definition-of-done item is ticked.

**Backup:** Git history.

## 2026-11-15 — Spec first written

**Who:** Habib (with Claude Code).

**Why:** BAC-45 is the first background job, and it is what topics (BAC-57), semantic search (BAC-56) and, through them, summaries depend on. The spec is agreed before the code (AGENTS.md).

**What changed:** New `requirement.md` with R-1 to R-26, eight points the request missed and six decisions to confirm (model, runtime, sweep instead of outbox, worker in the API service, Cloud Tasks adapter now, `textOrigin` in the class diagram). New `plan.md` with steps 0–9, about 17 h. New `validation.md` with automated tests per requirement, manual checks M1–M8 and empty measurement tables for the model comparison and throughput.

**Backup:** Git history.
