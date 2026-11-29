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
| `007` up then down then up leaves the same tables; down removes `topics`, `topic_memberships`, `topic_assignment`, `users.topics_built_version`, `users.topics_skipped_version` (and `topics.stale_since` with the table) | R-1, R-3 |
| `topics.name` accepts `NULL`; `stale_since` accepts `NULL` | R-1 |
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
| BERTopic finds the 3 clusters whole and unmerged; a scattered point is either pulled into its nearest cluster or unassigned, never a cluster of its own (UMAP pulled them in, step 3). With 30 scattered points beside the clusters, each true cluster still lands whole in a cluster with no other true cluster's items (after centring, HDBSCAN groups the random points instead of leaving them out; outliers on realistic data: 10.5 % in §4.2) | R-9, R-16 |
| Both algorithms return identical output on two runs with the same input | R-15 |
| `TOPICTRAIL_TOPIC_ALGORITHM=kmeans` makes the job use k-means (rows get `algorithm = 'kmeans'`); `bertopic` or unset uses BERTopic | R-7 |
| Names: cluster titles "Rust borrow checker explained", "Rust ownership and borrowing", … → name contains "rust" and "borrow", no "and", "og", "the", "det", no numbers | R-10 |
| Name longer than 100 characters is cut at a term boundary | R-10 |
| Matching: identical clusters keep all IDs; one item added (Jaccard 10/11) keeps the ID; Jaccard 0.4 → new ID; old topic matched at most once; a split keeps the ID on the larger part | R-14 |
| Fingerprint changes when an item ID, a chunk fingerprint, the algorithm, `TOPICS_VERSION` or `MODEL_VERSION` changes; unchanged when input order changes | R-15 |
| `app/topics/` imports no `psycopg`, `httpx`, `app.jobs`, `app.repo`; only `bertopic.py` imports `umap`/`hdbscan`/`bertopic` | R-11 |
| `torch` and `sentence_transformers` are not importable in the CI environment | R-9 |
| BERTopic centres the vectors: a large direction shared by all vectors is removed (unit norms, mean ≈ 0 along it) and the grouping equals that of the unshifted vectors | R-9 |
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
| The write transaction opens only after clustering: no transaction and no advisory lock is held while the (patched, slow) clustering function runs | R-15 |
| Input changed between clustering and the write (item added or removed) → nothing written, outcome `DONE`; `topics_built_version` unchanged | R-15 |
| A regroup that starts while another runs in the same process → `RETRY`, nothing read or written; after the first ends, a retry succeeds | R-20a |
| Item deleted between load and write → no membership for it, no FK error, outcome `DONE` | R-18 |
| User deleted before the run → `DONE`, nothing written; DB unavailable → `RETRY`; KMS unavailable → `RETRY` | R-18 |
| Key destroyed → `DONE`, nothing written, `topics_skipped_version` = `TOPICS_VERSION` | R-18, R-19 |
| More than half of the items are outliers → one log line with counts and no IDs, names or text | R-16, R-25 |
| One title that fails to decrypt → the run succeeds, that item is grouped, its words are not in any name | R-5 |
| Two users with identical titles: each has only their own topics and memberships | R-23, R-25 |
| A `USER` membership survives a regroup unchanged | R-17 |
| `MAX_ITEMS` constant patched to 20 with 30 items → only the 20 most recent are grouped; log says cap applied with a count | R-20 |
| Captured logs of a run with titles "ZQX-canary …" contain no canary, no name, no keyword | R-25 |

### `tests/test_topics_triggers_pg.py`

| Test | Requirement |
|---|---|
| `embed_item` that stores chunks → in the same transaction the user's topics are `is_stale` true with `stale_since` set and `topics_built_version` null; one regroup queued after the commit via `on_stored`; `embed_item` with nothing to change → nothing marked, nothing queued | R-12, R-21 |
| `embed_item` and a regroup write of the same user at once (two threads, the regroup patched to pause after its check): afterwards the topics are `is_stale` true and `topics_built_version` is null (the embed's marks are not overwritten), no deadlock, neither job ends `RETRY` for a deadlock | R-15, R-21 |
| The embed's chunk transaction takes `pg_advisory_xact_lock(user)` before the item row lock (lock order checked against the delete path's: settings lock, advisory lock, rows) | R-21 |
| `on_stored` raises (queue down) → the embed job still ends `DONE`, the chunks and stale marks are kept | R-12 |
| `JobQueue`, `NoJobQueue`, `LocalJobQueue` and `CloudTasksJobQueue` all have `enqueue_regroup` | R-12 |
| Cloud Tasks adapter: the regroup task carries `dispatchDeadline` 300 s | R-20a |
| Upload alone queues no regroup | R-12 |
| Local queue: 5 triggers within `REGROUP_DELAY` → exactly 1 run, not before the delay | R-13 |
| Cloud Tasks adapter (fake HTTP): task name `regroup-<user>-<bucket>`, `scheduleTime` = now + delay, payload `{userId}` only; `409` → treated as queued | R-13 |
| Delete one member of a topic (by ID) → that topic is `is_stale` true, `stale_since` set and `name` NULL after the commit, other topics only keep their state; regroup queued after commit; rolled-back delete queues nothing and changes nothing | R-12, R-21a |
| The same for a delete by date range and for the single-item `DELETE /v1/items/{id}`, where the IDs are only known after the delete | R-21a |
| The topic IDs are read before `run()`: with the real cascade, a topic whose member was deleted is still flagged stale (this fails if the lookup runs after the delete) | R-21a |
| Delete an item that is in no topic (outlier) → no topic is marked | R-21a |
| Account deletion while another transaction holds the user's topic lock → the deletion waits on that lock (`pg_locks` shows an ungranted advisory lock in namespace 57) without having locked the users row (`FOR UPDATE NOWAIT` on it succeeds from a third connection), then finishes with `202` once the lock is released | R-21d |
| A topic that lost a member: raw `topics.name` is NULL, `GET /v1/topics` returns it with `name: null` and `isStale: true` until the regroup, then with a new name and `isStale: false`; the deleted item's canary word is in no stored name and not in the API response | R-21b, R-22 |
| Regroup lost (job never runs) after a delete → `name` is still NULL a day later | R-21b |
| Delete `all: true` → no topics, `topics_built_version` null | R-21c |
| Delete the only members of a topic → topic hidden from `GET /v1/topics` before the regroup, removed after | R-21c, R-22 |
| A regroup write and a delete of the same user at once (two threads) → no membership of the deleted item survives and the topic is flagged | R-15, R-21a |
| Sweep: user with 12 current items and null `topics_built_version` → queued; user with a stale topic whose `stale_since` is older than 10 min → queued; a topic built yesterday and marked stale a second ago → not queued; fresh user → not queued | R-19 |
| Sweep: user with 5 items (below `MIN_ITEMS`) and a stale, nameless topic older than 10 min → queued, and the regroup removes the topic; the 10 to 70 minute delay (hourly sweep) is stated in R-19 | R-6, R-19 |
| Sweep: user whose `topics_skipped_version` equals `TOPICS_VERSION` → not queued by (a) or (b), however often the sweep runs, even with an old stale topic; after `TOPICS_VERSION` changes → queued again | R-19 |
| `/internal/jobs/regroup-topics` without a valid OIDC token → 401/403 | R-13 |

### `tests/test_topics_api.py`

| Test | Requirement |
|---|---|
| `GET /v1/topics` → topics sorted by `itemCount` desc then `id`; decrypted names; `hasSummary` false; validates against `openapi.yaml` `Topic` | R-22 |
| No topics → `200 {"topics": []}`; no token → `401`; KMS down → `503 UNAVAILABLE`; `Cache-Control: private, no-store` | R-22 |
| `GET /v1/items?topicId=<own>` → only its members; pagination with cursor stays in the topic | R-23 |
| `topicId` of another user or random UUID → `200`, empty page | R-23 |
| `mode=SEMANTIC` with `topicId` → only members are ranked | R-23 |
| `mode=KEYWORD` and `mode=HYBRID` with `topicId` and a word every item has → only members are ranked | R-23 |
| `topicIds` present in list items, search results and `GET /v1/items/{id}`; `[]` for an outlier | R-16, R-23 |
| An item beyond `MAX_ITEMS` has `topicIds: []` | R-20 |
| `GET /v1/topics` returns a nameless topic with `name: null`; the response validates against `openapi.yaml` `Topic` (name `string` or `null`) | R-22 |
| `GET /v1/export` (unconditional): `topics` lists the user's topics with decrypted names (`null` for an unnamed one), each item has `topicIds` (`[]` for an outlier), `formatVersion` is `1`, another user's topics are absent; validates against `ExportBundle` | R-24 |

## 3. Manual checks (Docker Compose with the real model and local KEK; M7 on the deployed service)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Upload the 150 items of `tests/fixtures/topics_eval/` through the API, wait for embeddings and 60 s | `GET /v1/topics` lists about 8 topics with readable keyword names, largest first, `isStale` false | R-9, R-10, R-22 |
| M2 | Open one topic with `GET /v1/items?topicId=…` | Its items are on one subject; English and Danish items on the same subject are together | R-23 |
| M3 | Upload 5 more items on an existing subject | Topics turn `isStale` true within seconds, back to false after ~60 s; the topic keeps its ID and its `itemCount` rises | R-13, R-14, R-21 |
| M4 | Fresh account with 5 items | `GET /v1/topics` → `[]`; items listed normally with `topicIds: []` | R-6, R-16 |
| M5 | Delete one item of a topic, then all items of one topic, then "clear all data" | First: the topic shows no name and `isStale` true at once, a new name after the regroup. Second: the topic disappears after the regroup. Third: `GET /v1/topics` → `[]` immediately | R-21 |
| M6 | `docker compose logs api` after M1–M5 | No titles, topic names or keywords; job lines with counts and durations only | R-25 |
| M7 | On Cloud Run: run `measure_topics.py` sizes through the deployed job (synthetic account), read the revision's memory metric; time the first clustering import on a cold instance; trigger two users' regroups at once on one instance | No out-of-memory restart at `MAX_ITEMS`; peak memory and time recorded in §4; the run finishes within 120 s; the first import is about 2.4 s, not 34 s (the warmed numba cache with `NUMBA_CPU_NAME=generic` is accepted on the Cloud Run CPU); the second regroup answers `RETRY` and runs later | R-9a, R-20, R-20a, R-27(b) |
| M8 | Build the Docker image; read its size before (`main`) and after; run the warm-up check from the Dockerfile | Both sizes and the warmed numba cache are recorded in §4.4 (the image size table the Definition of done asks for) | R-9a, R-27(c) |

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

Run 2026-11-28 with `scripts/eval_topics.py` in the `topictrail-api:bac57` image (real `multilingual-e5-small`, 1 CPU, 2 GB, no network). 152 synthetic items, 8 labelled topics in four overlapping pairs (Rust/Go, savings/stocks, bread/pasta, running/cycling), about a third Danish, mostly titles only. Item vector = mean of its chunks, as the job builds it (R-4).

| Algorithm (as built) | Topics found | Outlier share | Homogeneity | Completeness | V-measure |
|---|---|---|---|---|---|
| k-means, `k` by silhouette | 2 | 0 | 0.002 | 0.006 | **0.003** |
| BERTopic | 5 | 0.05 | 0.437 | 0.573 | **0.496** |

(Outliers count as one extra cluster for the V-measure, so leaving items out isn't free.)

k-means chose `k` = 2 and split the items by **language**, English against Danish: each half holds all eight topics. Further runs (`centre_experiment2`, kept out of the repo; numbers below) separate the two causes, the choice of `k` and the vectors themselves:

| Subset (n, true k) | BERTopic | BERTopic, centred | k-means silhouette | k-means silhouette, centred | k-means true `k` | k-means true `k`, centred |
|---|---|---|---|---|---|---|
| All 8 (152, 8) | 0.496 | 0.574 | 0.003 | 0.003 | 0.411 | 0.489 |
| 4 distinct: rust, savings, bread, running (76, 4) | 0.561 | 0.641 | 0.624 | 0.004 | 0.436 | 0.594 |
| Pair rust + go (38, 2) | 0.216 | 0.271 | 0.850 | 0.000 | 0.850 | 0.000 |
| Pair savings + stocks (38, 2) | 0.002 | 0.016 | 0.000 | 0.000 | 0.000 | 0.000 |
| Pair bread + pasta (38, 2) | 0.025 | 0.064 | 0.000 | 0.000 | 0.000 | 0.000 |
| One topic, rust (19, 1) | split into 2 | split into 3 | split into 3 | split into 2 | – | – |

"Centred" subtracts the mean of the batch's item vectors and renormalises. Subtracting BAC-45's fixed e5 centre instead gave BERTopic 0.491 on all 8 (no gain).

Findings:
1. **Language is the strongest signal** in e5 vectors of short titles. Close topic pairs (savings/stocks, bread/pasta) split by language under every method (V ≈ 0). This is a limit of the vectors, not of either algorithm, and belongs in the report's discussion and in BAC-65.
2. **BERTopic is the better production method** on the mixed set (0.496 against 0.003), which keeps Decision 1. k-means with silhouette-chosen `k` is unstable: it wins one pair (0.850) and fails the mixed set.
3. **Centring on the batch mean helps BERTopic** on every subset (0.496 → 0.574 on all 8, 0.561 → 0.641 on 4 distinct) but breaks k-means' silhouette choice on 4 distinct (0.624 → 0.004). **Adopted for BERTopic only** (Decision 12, 2026-11-28). Re-run with the shipped code (`bertopic.centre`, which centres in float64): **V-measure 0.533** (10 topics, 10.5 % outliers, H 0.546, C 0.521), not the experiment's 0.574 (centred in float32). UMAP is that sensitive to rounding, so differences of a few hundredths on this set are noise; the gain over 0.496 is modest.
4. **A one-topic archive is split** into 2 or 3 topics by every method; R-6's minimum of 10 items doesn't prevent that.

### 4.3 Memory and time (R-27b)

Run 2026-11-28 with `scripts/measure_topics.py` in the `topictrail-api:bac57` image on Habib's laptop, `docker run --cpus=1 --memory=2g --memory-swap=2g`. Each size in a fresh process that first loads the e5 model and embeds one text (1 091 MB peak with the model alone), then groups that many synthetic vectors. The times include numba's compilation that the build-time cache doesn't cover (§4.4).

| Items | BERTopic: peak RSS / time | k-means: peak RSS / time | Cloud Run (M7) |
|---|---|---|---|
| 200 | 1 436 MB / 11.6 s | 1 206 MB / 5.6 s | *after deploy* |
| 1 000 | 1 442 MB / 12.6 s | 1 221 MB / 13.4 s | |
| 3 000 | 1 483 MB / 18.0 s | 1 316 MB / 37.0 s | |
| 5 000 | 1 595 MB / 51.0 s | 1 493 MB / 70.3 s | |

All sizes stay below about 1.8 GiB with the model loaded and finish within R-20a's 120 s, so by R-27 `MAX_ITEMS` = **5 000** (was *proposed* 3 000 after step 1). M7 repeats the 5 000 run on Cloud Run's CPU; if it misses 120 s there, `MAX_ITEMS` goes back to 3 000.

### 4.4 Docker image size (R-27c)

Measured 2026-11-28 on Habib's laptop (Docker Desktop, `docker image ls`).

| Image | Size |
|---|---|
| `topictrail-api:local`, built the same day from another checkout without BAC-57 (taken as `main`; not rebuilt from `main` itself) | 940 MB |
| `topictrail-api:bac57` from `habib/bac-57-topics-code` (`--no-deps`, numba cache warmed) | 1.46 GB |
| Difference (step 1 measured +515 MB installed) | about +520 MB |

The warm-up step in the build took 77 s. In a fresh container of that image (1 CPU, 2 GB, `--network none`): importing `umap`, `hdbscan` and `bertopic` took **5.9 s** (34 s without the cache, §4.1), so the cache is used. The first grouping of 200 synthetic items still took **28 s**, because some numba functions UMAP compiles while fitting are not cached. That is within R-20a's 120 s for a background job; step 7 and M7 measure it at `MAX_ITEMS` and on Cloud Run. `torch` is not installed.

## 5. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-27; 3 and 7 as proposed)
- [x] Step 1 outcome recorded, Decision 2 settled (2026-11-27, §4.1)
- [ ] All automated tests in section 2 written and passing
- [x] V-measure, memory and image size recorded in section 4 (§4.2 to §4.4); `MAX_ITEMS` settled (5 000, laptop; M7 confirms on Cloud Run)
- [ ] Manual checks M1–M8 run and recorded in `CHANGELOG.md`
- [ ] Schema diagram, `openapi.yaml` (including nullable `Topic.name`), server README, Dockerfile updated; class diagram checked
- [x] Export lists topics and `topicIds` (BAC-57 code, on top of PR #69; 2026-11-28)
- [ ] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
