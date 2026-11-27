# BAC-57 – Topic grouping: validation

How to prove each requirement in `requirement.md`. Automated tests cover the pure grouping code (hand-built vectors), the job, triggers and API against PostgreSQL with the fake embedder. The real model, the V-measure comparison and memory on Cloud Run are covered by model-marked scripts and manual checks.

## 1. Commands (same as CI)

```
cd server
ruff check . && ruff format --check .
pytest                      # PostgreSQL tests need TOPICTRAIL_TEST_DATABASE_URL, as in CI
docker build -t topictrail-api .
# OpenAPI lint as in .github/workflows/ci.yml
# Model-marked, on demand:
TOPICTRAIL_MODEL_DIR=… pytest -m model
TOPICTRAIL_MODEL_DIR=… python scripts/eval_topics.py
python scripts/measure_topics.py --items 200 1000 5000
```

## 2. Automated tests

### `tests/test_migrations.py`

| Test | Requirement |
|---|---|
| `007` up then down then up leaves the same tables; down removes `topics`, `topic_memberships`, `topic_assignment`, `users.topics_built_version` | R-1, R-3 |
| `algorithm = 'lda'` is refused | R-1 |
| Membership of user A pointing at user B's topic or item is refused (FK) | R-2 |
| Second membership for the same item is refused (`UNIQUE (user_id, content_item_id)`) | R-2 |
| Deleting an item deletes its membership; deleting a user deletes its topics | R-2 |

### `tests/test_topics_pure.py` (hand-built vectors: 3 clusters × 10 at cosine ≥ 0.9 within, ≤ 0.2 between, plus 3 scattered points)

| Test | Requirement |
|---|---|
| Item with chunks `[1,0,…]` and `[0,1,…]` → vector `[0.707, 0.707, 0, …]` | R-4 |
| k-means picks k = 3 and puts each cluster together; every item assigned; scores in [0, 1] | R-8 |
| 4 items → k-means range is empty → no topics (handled by `MIN_ITEMS` before) | R-6, R-8 |
| BERTopic finds the 3 clusters and returns the 3 scattered points as unassigned | R-9, R-16 |
| Both algorithms return identical output on two runs with the same input | R-15 |
| Names: cluster titles "Rust borrow checker explained", "Rust ownership and borrowing", … → name contains "rust" and "borrow", no "and", "og", "the", "det", no numbers | R-10 |
| Name longer than 100 characters is cut at a term boundary | R-10 |
| Matching: identical clusters keep all IDs; one item added (Jaccard 10/11) keeps the ID; Jaccard 0.4 → new ID; old topic matched at most once; a split keeps the ID on the larger part | R-14 |
| Fingerprint changes when an item ID, a chunk fingerprint, the algorithm, `TOPICS_VERSION` or `MODEL_VERSION` changes; unchanged when input order changes | R-15 |
| `app/topics/` imports no `psycopg`, `httpx`, `app.jobs`, `app.repo`; only `bertopic.py` imports `umap`/`hdbscan`/`bertopic` | R-11 |
| `torch` and `sentence_transformers` are not importable in the CI environment | R-9 |
| Importing `app.main` doesn't load `umap`, `hdbscan`, `bertopic` or `numba` (`sys.modules` check) | R-9a |

### `tests/test_regroup_pg.py`

| Test | Requirement |
|---|---|
| 9 embedded items → run → 0 topics; existing topics deleted | R-6 |
| 30 embedded items in 3 groups (fake vectors built per group) → 3 topics, 30 memberships, `is_stale` false | R-7, R-21 |
| Items without current chunks (old `embedding_model_version`) get no membership | R-4 |
| Raw `topics.name` bytes don't contain the plaintext name; decrypting with the wrong row id fails | R-25 |
| Second run with unchanged input: same IDs, names, scores and `updated_at` | R-15 |
| One item added and run again: the topic keeps its ID, gains the item | R-14 |
| Two runs started at once (two threads) → one set of topics | R-15 |
| Item deleted between load and write → no membership for it, no FK error, outcome `DONE` | R-18 |
| User deleted before the run → `DONE`, nothing written; DB unavailable → `RETRY` | R-18 |
| Two users with identical titles: each has only their own topics and memberships | R-23, R-25 |
| A `USER` membership survives a regroup unchanged | R-17 |
| `MAX_ITEMS` = 20 with 30 items → only the 20 most recent are grouped; log says cap applied with a count | R-20 |
| Captured logs of a run with titles "ZQX-canary …" contain no canary, no name, no keyword | R-25 |

### `tests/test_topics_triggers_pg.py`

| Test | Requirement |
|---|---|
| `embed_item` that stores chunks → user's topics `is_stale` true, one regroup queued after the commit; `embed_item` with nothing to change → nothing queued | R-12, R-21 |
| Upload alone queues no regroup | R-12 |
| Local queue: 5 triggers within `REGROUP_DELAY` → exactly 1 run, not before the delay | R-13 |
| Cloud Tasks adapter (fake HTTP): task name `regroup-<user>-<bucket>`, `scheduleTime` = now + delay, payload `{userId}` only; `409` → treated as queued | R-13 |
| Delete one item → its topic `is_stale` true in the same transaction, regroup queued after commit; rolled-back delete queues nothing | R-12, R-21 |
| Delete `all: true` → no topics, `topics_built_version` null | R-21 |
| Delete the only members of a topic → topic hidden from `GET /v1/topics` before the regroup, removed after | R-21, R-22 |
| Sweep: user with 12 current items and null `topics_built_version` → queued; user with a stale topic older than 10 min → queued; fresh user → not queued | R-19 |
| `/internal/jobs/regroup-topics` without a valid OIDC token → 401/403 | R-13 |

### `tests/test_topics_api.py`

| Test | Requirement |
|---|---|
| `GET /v1/topics` → topics sorted by `itemCount` desc then `id`; decrypted names; `hasSummary` false; validates against `openapi.yaml` `Topic` | R-22 |
| No topics → `200 {"topics": []}`; no token → `401`; KMS down → `503 UNAVAILABLE`; `Cache-Control: private, no-store` | R-22 |
| `GET /v1/items?topicId=<own>` → only its members; pagination with cursor stays in the topic | R-23 |
| `topicId` of another user or random UUID → `200`, empty page | R-23 |
| `mode=SEMANTIC` with `topicId` → only members are ranked | R-23 |
| `topicIds` present in list items, search results and `GET /v1/items/{id}`; `[]` for an outlier | R-16, R-23 |
| Export lists topics (only once BAC-44 is merged) | R-24 |

## 3. Manual checks (Docker Compose with the real model and local KEK; M7 on the deployed service)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Upload the 150 items of `tests/fixtures/topics_eval/` through the API, wait for embeddings and 60 s | `GET /v1/topics` lists about 8 topics with readable keyword names, largest first, `isStale` false | R-9, R-10, R-22 |
| M2 | Open one topic with `GET /v1/items?topicId=…` | Its items are on one subject; English and Danish items on the same subject are together | R-23 |
| M3 | Upload 5 more items on an existing subject | Topics turn `isStale` true within seconds, back to false after ~60 s; the topic keeps its ID and its `itemCount` rises | R-13, R-14, R-21 |
| M4 | Fresh account with 5 items | `GET /v1/topics` → `[]`; items listed normally with `topicIds: []` | R-6, R-16 |
| M5 | Delete all items of one topic, then "clear all data" | First: topic disappears after the regroup. Second: `GET /v1/topics` → `[]` immediately | R-21 |
| M6 | `docker compose logs api` after M1–M5 | No titles, topic names or keywords; job lines with counts and durations only | R-25 |
| M7 | On Cloud Run: run `measure_topics.py` sizes through the deployed job (synthetic account), read the revision's memory metric | No out-of-memory restart at `MAX_ITEMS`; peak memory and time recorded in §4 | R-20, R-27(b) |

## 4. Measurements (filled in during steps 1 and 7)

### 4.1 Dependency spike (step 1)

Run 2026-11-27 in Docker, `python:3.12-slim` (the server's base image), limited to 1 CPU and 2 GB like Cloud Run, on Habib's laptop. Synthetic vectors only: 8 clusters of 384-dim Gaussian vectors (σ = 1.6 around random centres, normalised) with made-up keyword titles. No model loaded, so memory excludes e5's ~1 GB.

| | Value |
|---|---|
| Versions | `bertopic` 0.17.4 (`--no-deps`), `umap-learn` 0.6.0, `hdbscan` 0.8.44, `scikit-learn` 1.9.1, `pandas` 3.1.1, `numba` 0.68.1, `llvmlite` 0.50.0, `scipy` 1.18.1, `pynndescent` 0.7.0 |
| `bertopic --no-deps` imports and fits with precomputed vectors (`embedding_model=None`, `embeddings=`) | **Yes** |
| `torch`, `sentence_transformers`, `plotly` | Not installed, not loaded |
| Installed size on top of today's server dependencies | 318 MB → 833 MB, **+515 MB**. Largest: `llvmlite` 173, `scipy` 109 (+30 libs), `pandas` 81, `sklearn` 49, `numba` 34, `hdbscan` 26 |
| Import time, 1 CPU | **34–36 s** the first time (numba compiles `pynndescent`/`umap`), **2.4 s** once numba's cache is written |
| Same input twice → same topics | Yes, at every size (fixed `random_state`) |

| Items | Fit time (1 CPU) | Peak RSS (no model) | Topics | V-measure |
|---|---|---|---|---|
| 200 | 10.9 s (includes first JIT) | 667 MB | 8 | 1.000 |
| 1 000 | 1.7 s | 675 MB | 8 | 1.000 |
| 2 000 | 14.4 s | 688 MB | 8 | 1.000 |
| 3 000 | 6.9 s | 730 MB | 8 | 1.000 |
| 5 000 | 45.4 s | 888 MB | 8 | 1.000 |

Findings:
1. Decision 2 settled: `bertopic` with `--no-deps`. The parts-based fallback would save only `pandas` (81 MB) and `hdbscan` (26 MB); UMAP needs `numba`, `llvmlite` and `scipy` either way.
2. +515 MB is about half of what PyTorch would add (*estimate* ~1 GB), but it is not small. Recorded for the report.
3. The 34 s first import must not hit a request or a cold job: the Dockerfile warms numba's cache at build time (one import and a 200-item fit), and the clustering libraries are imported only inside the job (R-9a).
4. Fit times vary (2 000 slower than 3 000) because UMAP's neighbour search and HDBSCAN depend on the data; all are fine for a background job.
5. Memory: 888 MB at 5 000 items plus the e5 model's ~1 GB in the same process is close to 2 GiB. `MAX_ITEMS` goes to 3 000 (*proposed*) until step 7 measures with the model loaded.
6. The synthetic clusters are too easy (V-measure 1.0 everywhere). The step 7 set must contain overlapping topics, as `plan.md` §3 says.

### 4.2 V-measure on `tests/fixtures/topics_eval/` (R-27a)

| Algorithm | Topics found | Outlier share | Homogeneity | Completeness | V-measure |
|---|---|---|---|---|---|
| k-means | | 0 | | | |
| BERTopic | | | | | |

(Outliers count as one extra cluster for the V-measure, so leaving items out isn't free.)

### 4.3 Memory and time (R-27b)

| Items | Laptop: peak RSS / time | Cloud Run 1 CPU / 2 GiB: peak memory / time |
|---|---|---|
| 200 | | |
| 1 000 | | |
| 5 000 | | |

## 5. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-27; 3 and 7 as proposed)
- [x] Step 1 outcome recorded, Decision 2 settled (2026-11-27, §4.1)
- [ ] All automated tests in section 2 written and passing
- [ ] V-measure, memory and image size recorded in section 4; `MAX_ITEMS` settled
- [ ] Manual checks M1–M7 run and recorded in `CHANGELOG.md`
- [ ] Schema diagram, `openapi.yaml`, server README updated; class diagram checked
- [ ] Export lists topics (here or in PR #69)
- [ ] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
