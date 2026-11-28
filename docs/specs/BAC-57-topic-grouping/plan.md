# BAC-57 – Topic grouping: plan

Requirements: `requirement.md` (R-1 … R-27). Proof: `validation.md`.
Estimate: 16 h. Each step ends with `ruff check`, `ruff format --check` and `pytest` green.
Branches: this spec on `habib/bac-57-topics-spec`; the code on `habib/bac-57-topics-code`, stacked on it.

## 1. Target layout

```
server/
  migrations/007_topics.up.sql / .down.sql   R-1, R-2, R-3 (incl. stale_since, topics_skipped_version)
  app/topics/                                 pure, no DB/network/job imports (R-11)
    __init__.py
    vectors.py        item vectors from chunk embeddings                R-4
    kmeans.py         cosine k-means, k by silhouette                   R-8
    bertopic.py       BERTopic pipeline on precomputed vectors          R-9 (only file importing umap/hdbscan/bertopic)
    naming.py         c-TF-IDF names, stop words (en, da)              R-10
    matching.py       match clusters to old topics by Jaccard           R-14
    fingerprint.py    input fingerprint                                 R-15
    version.py        TOPICS_VERSION, parameters                        R-9, R-15
  app/repo/topics.py  SQL for topics, memberships, stale flags          R-1–R-3, R-21–R-23
  app/config.py       TOPICTRAIL_TOPIC_ALGORITHM, TOPICTRAIL_REGROUP_DELAY   R-7, R-13
  (MAX_ITEMS, MIN_ITEMS: constants in app/topics/version.py)               R-6, R-20
  app/jobs/regroup_topics.py   the job, the process-wide lock           R-12–R-20a
  app/jobs/queue.py, cloud_tasks.py   enqueue_regroup with debounce, dispatchDeadline   R-13, R-20a
  app/jobs/routes.py  POST /internal/jobs/regroup-topics                R-13
  app/jobs/runtime.py run_regroup; passes on_stored to embed_item       R-12
  app/jobs/sweep.py   regroup part of the sweep                         R-19
  app/jobs/embed_item.py   stale mark in the chunk transaction, on_stored after commit   R-12, R-21
  app/services/derived.py  topics_of_items, mark_stale for topics       R-21a, R-21b
  app/services/privacy_service.py   _delete: lock and topics_of_items before run()   R-21a
  app/api/privacy_routes.py   queue regroup after delete commit         R-12
  the export code from PR #69   topics and items' topicIds              R-24
  app/api/browse_routes.py, schemas.py   GET /v1/topics, topicId, topicIds   R-22, R-23
  app/services/search_service.py   topic filter in list and search     R-23
  scripts/eval_topics.py   V-measure k-means vs. BERTopic               R-27(a)
  scripts/measure_topics.py   memory and time                           R-27(b)
  tests/fixtures/topics_eval/   labelled synthetic items (en, da)       R-27(a)
  tests/test_topics_*.py, test_regroup_pg.py, test_topics_api.py
docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio   topics_built_version, unique, algorithm check
docs/design/api/openapi.yaml   topicId note, isStale/itemCount notes, Topic.name nullable, topicIds note
server/Dockerfile   numba warm-up, NUMBA_CPU_NAME=generic              R-9a
```

## 2. Steps

### Step 1 – Dependency spike: BERTopic without PyTorch (1.5 h) — done 2026-11-27
Outcome: `--no-deps` works, +515 MB installed, first import 34 s and 2.4 s once numba's cache is written, 888 MB peak at 5 000 items without the model (`validation.md` §4.1). The code PR pins the versions found there, adds the numba warm-up to the Dockerfile (R-9a), and starts with `MAX_ITEMS` = 3 000.

Original step: Decision 2. In a clean venv: `pip install --no-deps bertopic` plus `umap-learn hdbscan scikit-learn pandas`. Fit `BERTopic(embedding_model=None, umap_model=…, hdbscan_model=…)` on 1 000 random 384-dim vectors with `embeddings=` passed in, then `import torch` must fail. Check the imports don't load `sentence_transformers` or `plotly` at import time. Record the installed size and the Docker image size delta. If it works: pin the versions and install `bertopic` with `--no-deps` in the Dockerfile and CI. If not: use the parts (UMAP + `sklearn.cluster.HDBSCAN` + our c-TF-IDF) and record why. Write the outcome in `CHANGELOG.md` before going on.

### Step 2 – Migration 007, test first (1 h)
R-1–R-3. `test_migrations.py`: up/down round trip (including `stale_since`, `topics_skipped_version`); `name` accepts `NULL`; `algorithm` check; same-owner FKs refuse a membership with another user's topic or item; `UNIQUE (user_id, content_item_id)`; deleting an item removes its membership; deleting a user removes topics.

### Step 3 – Pure grouping code, test first (3 h)
R-4, R-8–R-11, R-14, R-15. Hand-built vectors: 3 well-separated clusters of 10 plus 3 scattered points.
- `vectors.item_vector`: mean of chunk vectors, normalised.
- `kmeans.group`: finds k = 3, same output twice with the same seed.
- `bertopic.group`: finds the 3 clusters and leaves scattered points as outliers; same output twice.
- `naming.name`: top 3 terms, stop words removed in English and Danish, " · " join, ≤ 100 characters.
- `matching.match`: unchanged clusters keep IDs; one item added keeps the ID; a split keeps the ID for the bigger half; Jaccard < 0.5 gets a new ID; an old topic is used once.
- `fingerprint`: changes when an item, a chunk fingerprint, the algorithm or a version changes.
- Purity test for `app/topics/`.

### Step 4 – Repository and the job, test first (3 h)
R-5, R-6, R-15–R-20a, R-25. `app/repo/topics.py` (load input chunks; one write transaction that starts with `pg_advisory_xact_lock`, re-checks the stored fingerprint and the current input fingerprint under it, then writes topics, memberships (`INSERT … SELECT … FROM content_items`) and the fingerprint). Loading and clustering hold no transaction and no lock. A module-level `threading.Lock` in `regroup_topics.py`, taken without waiting, returns `RETRY` on contention. `regroup_topics.run(user_id)` returns `Outcome`; a `DONE` without writing (key destroyed) sets `users.topics_skipped_version`. PostgreSQL tests: 9 items → no topics; 30 items → topics with encrypted names (raw `name` bytes don't contain the plaintext); running twice changes nothing (same IDs, `updated_at` unchanged); two runs at once leave one set; a second run while the process lock is held → `RETRY`; an item deleted mid-run; input changed between clustering and write → nothing written; user deleted → `DONE`; key destroyed → `DONE` and `topics_skipped_version` set; isolation with two users holding identical titles; log capture with recognisable text shows no titles, names or keywords.

### Step 5 – Triggers, debounce, staleness, deletes (2.5 h)
R-12, R-13, R-19, R-21. `JobQueue.enqueue_regroup(user_id)`; `LocalJobQueue` with one timer per user; `CloudTasksJobQueue` with task name, `scheduleTime` and `dispatchDeadline` 300 s, `409 ALREADY_EXISTS` → success. `enqueue_regroup` is added to the `JobQueue` protocol and to `NoJobQueue`. `embed_item.run` gets an `on_stored(user_id)` parameter that `runtime.run_embed` fills with `enqueue_regroup` of the process's queue. In the chunk transaction (`_run` step 4), which now starts with `pg_advisory_xact_lock(user)` before `lock_item` (the same order as the delete path, so a regroup write can't overwrite the marks and the two can't deadlock), `embed_item` marks the user's topics stale (`stale_since`) and nulls `topics_built_version`; after the commit it calls `on_stored` (only when it stored chunks; an enqueue failure is logged and ignored). If the process dies between the commit and the call, the sweep finds the stale topics after 10 minutes (R-19). `_delete` takes the advisory lock and calls `derived.topics_of_items` before `run()` (skipped for `ALL`) and passes the result to `derived.mark_stale` as its new `topic_of_item` parameter; `mark_stale` for item IDs (stale, `stale_since`, `name = NULL`) and `ALL`; the delete route queues a regroup after the commit. Internal endpoint with the existing OIDC check. Sweep part (not skipped, and null `topics_built_version` with at least `MIN_ITEMS` items, or stale for more than 10 minutes with no item minimum; hourly, so 10 to 70 minutes). Tests: 5 triggers within the delay → 1 run; stale lifecycle (upload → embed → stale → regroup → fresh); delete one item → its topic stale and nameless → regroup; delete all → no topics, `topics_built_version` null; range delete marks the right topics.

### Step 6 – API, test first (2 h)
R-22–R-24. `GET /v1/topics` (largest first, hides empty topics, `name` null for a topic that lost a member, `hasSummary` false, `no-store`); `topicId` in list and semantic search; unknown or other user's `topicId` → empty `200`; `topicIds` in list, search, item detail. Contract test against `openapi.yaml`. Export (R-24): add the topics and each item's `topicIds` to the export of PR #69, with `formatVersion` staying 1. This step starts after #69 has merged; if it hasn't, rebase on its branch.

### Step 7 – Evaluation set and measurements (2 h)
R-27. `tests/fixtures/topics_eval/`: about 150 synthetic items in 8 labelled topics (about a third Danish), titles and descriptions written for this, no captured data. `scripts/eval_topics.py` (model-marked): embeds with the real model, runs both algorithms, prints V-measure, homogeneity, completeness, topic count and outlier share. `scripts/measure_topics.py`: peak RSS and wall time at 200, 1 000, 5 000 items (synthetic vectors), in the Docker image with the model loaded. Record in `validation.md` §4; adjust `MAX_ITEMS` and parameters if needed and update the requirement.

### Step 8 – Design documents, docs, deployed check (1 h)
Schema diagram: `topics_built_version`, `topics_skipped_version`, `topics.staleSince`, nullable `topics.name`, `UNIQUE (userId, contentItemId)`, `algorithm` values. Class diagram: check `Topic`/`ContentItem` association exists; no change otherwise (Decision 7). `openapi.yaml`: remove "not available yet" from `topicId`, note empty-page behaviour and hidden empty topics; `Topic.name` becomes `type: [string, 'null']` (null while a topic that lost a member is rebuilt, R-22; BAC-61 is told); note that items beyond `MAX_ITEMS` have `topicIds: []` (R-20). Dockerfile: warm numba's cache with `NUMBA_CPU_NAME=generic` set (R-9a). Server README (new settings: `TOPICTRAIL_TOPIC_ALGORITHM`, `TOPICTRAIL_REGROUP_DELAY`). Run manual checks M1–M6; after merge and deploy, M7 and R-27(b) on Cloud Run.

## 3. Risks

| Risk | Handling |
|---|---|
| `bertopic --no-deps` breaks on import or future versions | Step 1 decides before any other code; pinned versions; the parts-based fallback is small |
| `umap-learn` brings `numba`/`llvmlite` (large, slow first JIT) | Measured in step 1 (image size) and step 7 (first-run time). The first regroup after a cold start pays the JIT; acceptable for a background job |
| BERTopic gives worse V-measure than k-means on the synthetic set | Decision 1's alternative: switch the default to `kmeans` by configuration, record why |
| Memory: model (~1 GB) + UMAP on 5 000 items exceeds 2 GiB | `MAX_ITEMS` cap (R-20), one regroup at a time per process (R-20a), measured in step 7; lower it if needed |
| A regroup outlives the 300 s request timeout | `dispatchDeadline` 300 s, a 120 s target at `MAX_ITEMS` (R-20a); lower `MAX_ITEMS` if step 7 or M7 misses it |
| Numba's cache is refused on the Cloud Run CPU, so the 34 s compile returns on every cold start | `NUMBA_CPU_NAME=generic` (R-9a); M7 times the first import on Cloud Run |
| Synthetic set too easy, V-measure ≈ 1 for both | Include overlapping topics (for example two programming languages, two finance topics) and short titles without descriptions |
| Matching makes topics drift over many rebuilds | Acceptable: IDs follow the largest overlap. A topic that changes completely gets a new ID |
| Deadline: prototype was due 2026-11-28, BAC-61 waits on this; 16 h of work does not fit that date | Only feasible with k-means first: steps 2–6 with `kmeans` working end to end (BAC-61 can start on it), BERTopic and step 7 follow in the same PR. The date is a target for the k-means prototype, not for the whole issue |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, the measurements are recorded, and the documents are consistent.
