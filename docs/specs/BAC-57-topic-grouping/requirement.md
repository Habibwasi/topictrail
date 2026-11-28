# BAC-57 – Topic grouping (k-means baseline and BERTopic, `GET /v1/topics`): requirements

Builds on: BAC-45 (chunks, embeddings, the job queue), BAC-29 (encryption module), BAC-41 (`GET /v1/items`, `browse_routes.py`), BAC-43 (`derived.mark_stale` hook in the delete transaction), all merged.
Needed by: BAC-58 (summaries are built per topic), BAC-61 (dashboard topics view, Samuel), BAC-65 (evaluation).
Touches: BAC-44 (export, PR #69, Samuel), which writes `"topics": []`; BAC-57 adds the topics and the items' `topicIds` to it (R-24). BAC-17 (R-14a needs the memberships of deleted items, R-21). BAC-61 (a topic name can be `null`, R-22).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

A user's items are grouped into topics in the background, on our own server's CPU, from the embeddings BAC-45 already stores. Each topic gets a short name made of keywords from its items (no language model). `GET /v1/topics` lists the topics, largest first, and `GET /v1/items?topicId=…` lists one topic's items: the browse-by-topic view of FR-4. BERTopic is the production method; k-means is the baseline it is compared against on a labelled synthetic set (V-measure, as a development check; NFR-3's formal evaluation stays out of scope).

Must never happen:
- Captured text, a topic name or an embedding is sent to an outside service (NFR-6), or appears in a log line, a task payload or an error body.
- A topic name is stored in plaintext.
- One user's items are grouped with, or shown in a topic of, another user.
- A deleted item stays a member of a topic, a topic is left whose items have all been deleted, or a topic keeps a name made from a deleted item's words (R-21).
- A regroup run with an unchanged archive changes topic IDs, names or memberships (the job is idempotent).

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-57 | Migrations for `topics` and `topic_memberships`, names encrypted. A debounced background job regroups after uploads and deletes and marks topics `isStale` while pending. k-means baseline and BERTopic over item embeddings; names from BERTopic keywords, no LLM. Decide behaviour for very small archives. `GET /v1/topics` largest first; `topicId` filter on `GET /v1/items`. Deletes keep topics consistent. Done when: spec agreed; k-means vs. BERTopic compared on a synthetic set (V-measure); tests for idempotent job, isolation, stale lifecycle, deleting all items removes topics; BERTopic's memory/CPU measured against Cloud Run limits. |
| Data schema (`TopicTrail_Data_Schema_WebApp.drawio`) | `topics`: `id`, `userId` → users, `UNIQUE (userId, id)`, `name`, `algorithm`, `algorithmVersion`, `isStale`, `createdAt`, `updatedAt`. `topic_memberships`: PK `(userId, topicId, contentItemId)`, same-owner FKs to `topics` and `content_items`, `score: real` (how well the item fits), `assignedBy: ALGORITHM \| USER`, `createdAt`. Item deletion cascades to memberships; affected topics are set `isStale` and rebuilt. |
| Class diagram v3 | `Topic(id, name)`; `SearchService.groupByTopic(userId): Topic[]`; `WebApp.showTopics()`. |
| `openapi.yaml` | `GET /v1/topics` → `{ topics: Topic[] }`, "largest first", computed in the background. `Topic { id, name, itemCount ≥ 0, isStale, hasSummary, updatedAt }` (`name` is a required `string`, with no unnamed form, so R-22 makes it nullable); `isStale`: "Items were added or deleted since the topic was computed; a rebuild is queued." `ContentItem.topicIds: uuid[]`. `topicId` on `GET /v1/items` answers `422` "until topics land (BAC-57)". `all: true` delete removes every topic and summary. Export (`ExportBundle.topics: Topic[]`). |
| Tech stack decision | BERTopic for topic grouping, k-means as baseline; CPU embeddings in the Python worker; Cloud Tasks with ID-only payloads; every vector encrypted, grouping in memory per user. |
| BAC-45 (`app/embedding/`, `app/jobs/`) | `content_chunks.embedding` 🔒 (384 × float32, L2-normalised), `embedding_model_version` = current `MODEL_VERSION`. `JobQueue` protocol, `LocalJobQueue`, `CloudTasksJobQueue`, OIDC-checked `/internal/jobs/*`, sweep. Service runs 1 CPU / 2 GiB, the e5 model takes about 1 GB of that (BAC-45 step 1). ONNX Runtime was chosen to keep PyTorch out of the image (Decision 2 there). |
| BAC-43 (`app/services/derived.py`) | `mark_stale(conn, user_id, item_ids \| ALL)` is called inside the delete transaction and does nothing yet; BAC-57 fills in the topic part. It must not decrypt and must stay in the caller's transaction. In `privacy_service._delete` it runs after `run()` (the `DELETE … RETURNING id`), when the `ON DELETE CASCADE` has already removed the deleted items' memberships (R-21). |
| BAC-41 (`app/api/browse_routes.py`) | `topicId` → `422` now; `topicIds` left out of `ContentItem` until BAC-57 (its Decision 5). |
| BAC-17 spec (merged, for BAC-58) | Item vector for segmenting = **mean chunk embedding** (its R-3). R-14a: when regrouping removes an item from a topic, that topic's summary is deleted and rebuilt; a topic that only gained items keeps its summary, marked stale. So summaries depend on topic IDs surviving a rebuild. |

### What the request missed

1. **The `bertopic` package pulls in PyTorch.** It depends on `sentence-transformers`, which needs `torch`. That adds about 1 GB to the image (*estimate*) and undoes BAC-45 Decision 2. We already have the embeddings, so BERTopic doesn't need its own embedding model (Decision 2, R-9).
2. **Regrouping must wait for embeddings, not uploads.** A new item has no vector until its `embed_item` job has run. Regrouping on upload would group without the new items and mark nothing stale correctly. The regroup is triggered when an embed job stores chunks, and by deletes (R-12).
3. **Topic IDs must survive a rebuild.** If every run made new IDs, every upload would break the dashboard's links and delete every summary (BAC-17 R-14a keys summaries to topics). New clusters are matched to old topics by their members (R-14, Decision 4).
4. **HDBSCAN leaves outliers.** BERTopic marks items that fit no cluster as topic `-1`. They need a defined place (R-16, Decision 5).
5. **UMAP and k-means are random.** Without fixed seeds the same archive gives different topics on each run, which breaks idempotency (R-15).
6. **Memory on Cloud Run.** UMAP and HDBSCAN run in the same 2 GiB process as the e5 model. Large archives could run out of memory. The issue asks for a measurement; the plan also caps the input (R-20, R-27).
7. **The debounce needs a place to live.** Cloud Tasks deduplicates by task name, the local queue has no delay at all (R-13).
8. **Two regroup runs for one user at once** (a retry overlapping a new task) could write two sets of topics. The write takes a per-user lock (R-15). Two regroups of different users on one instance could run out of memory next to the model (R-20a).
9. **Export.** BAC-44 (PR #69) writes `"topics": []`. BAC-57 adds the topics and `topicIds` to the export (R-24).
10. **A topic name is made of item words.** After a delete the name can still contain a deleted item's words, so a topic that lost a member loses its name until the regroup rebuilds it (R-21).

## 3. In scope

- Migration `007`: `topics`, `topic_memberships`, the `topic_assignment` enum, `topics.stale_since`, and `users.topics_built_version` and `users.topics_skipped_version` (all three storage-only).
- Pure grouping code in `app/topics/`: item vectors, k-means with automatic `k`, the BERTopic pipeline on precomputed vectors, c-TF-IDF keyword names, matching new clusters to old topics.
- The `regroup_topics` job (idempotent, per-user lock around the write, one regroup at a time per process), its queueing with a debounce on both queues, an internal endpoint, and the sweep's extension.
- `derived.mark_stale` for topics (deletes), and the call in `_delete` that collects the topic IDs before the delete.
- `GET /v1/topics`, the `topicId` filter and `topicIds` on `GET /v1/items`, `GET /v1/items/{id}` and the export.
- New settings in `app/config.py`: `TOPICTRAIL_TOPIC_ALGORITHM`, `TOPICTRAIL_REGROUP_DELAY`, `MAX_ITEMS`, `MIN_ITEMS` (and the other proposed values as constants).
- A labelled synthetic topic set, `scripts/eval_topics.py` (V-measure, k-means vs. BERTopic), and memory/CPU measurements, recorded in `validation.md`.
- Schema diagram, class diagram check, `openapi.yaml` notes, server README, changelogs.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Summaries, `hasSummary` = true, deleting/rebuilding summaries on membership changes | BAC-58 (here `hasSummary` is always `false` because `summaries` doesn't exist yet; R-22) |
| Dashboard topics view | BAC-61 (Samuel) |
| Users moving items between topics or renaming topics (`assignedBy = USER`) | Later. The enum value exists in the schema; nothing writes it here. A regroup never overwrites a `USER` row (R-17) so it can be added without a migration |
| Formal topic-quality evaluation with users (NFR-3, BCubed) | BAC-65 / report. Here V-measure on synthetic data is a development check only |
| LLM-generated topic names | Never in this prototype. Names would send captured text to the model; c-TF-IDF keywords are enough (issue) |
| Multi-topic items (one item in several topics) | Later. Each item gets at most one topic; `topicIds` has 0 or 1 entries |
| Re-tuning UMAP/HDBSCAN on real archives | BAC-65 (self-testing) may revise the *proposed* parameters |
| Deploying the new internal endpoint and Scheduler wiring | Same Cloud Run service; the existing queue and sweep schedule cover it (plan step 8 checks it on the deployed service) |

## 5. Requirements

### Schema

- **R-1** Migration `007` adds `CREATE TYPE topic_assignment AS ENUM ('ALGORITHM', 'USER')` and `topics`: `id uuid PK`, `user_id uuid NOT NULL → users ON DELETE CASCADE`, `name bytea NULL` (encrypted; `NULL` = unnamed, set when the topic loses a member until the regroup rebuilds it, R-21), `algorithm text NOT NULL CHECK (algorithm IN ('bertopic', 'kmeans'))`, `algorithm_version text NOT NULL`, `is_stale boolean NOT NULL DEFAULT false`, `stale_since timestamptz NULL` (storage-only: when `is_stale` last turned true; `NULL` while fresh; R-19, R-21), `created_at`, `updated_at timestamptz NOT NULL`, `UNIQUE (user_id, id)`.
- **R-2** `topic_memberships`: `user_id`, `topic_id`, `content_item_id` (PK on all three), `FOREIGN KEY (user_id, topic_id) → topics(user_id, id) ON DELETE CASCADE`, `FOREIGN KEY (user_id, content_item_id) → content_items(user_id, id) ON DELETE CASCADE`, `score real NOT NULL CHECK (score BETWEEN 0 AND 1)`, `assigned_by topic_assignment NOT NULL DEFAULT 'ALGORITHM'`, `created_at timestamptz NOT NULL`. `UNIQUE (user_id, content_item_id)` enforces at most one topic per item (Out of scope: multi-topic). An index on `(user_id, topic_id)` serves the `topicId` filter.
- **R-3** `users.topics_built_version text NULL` (storage-only, schema diagram only): the input fingerprint of the last successful regroup (R-15), so the sweep and the job can tell whether anything changed. `users.topics_skipped_version text NULL` (storage-only): the `TOPICS_VERSION` for which a regroup ended without writing and can't succeed (R-19), the same device as `content_items.embedding_skipped_version` (migration 004). The down migration drops both columns, both tables and the type.

### Input

- **R-4** The input of a regroup is every item of the user that has at least one chunk with the current `embedding_model_version`. Its vector is the mean of those chunks' float embeddings, L2-normalised (the same item vector BAC-17 R-3 uses). Items without current chunks are not grouped and keep no membership.
- **R-5** For names only, the job decrypts each input item's title and description. Text and vectors live only in the job's local variables and are dropped when it ends. A title that fails to decrypt adds no terms to the names; its item is still grouped and the job doesn't fail.
- **R-6** Below `MIN_ITEMS` input items (*proposed* 10) the regroup produces no topics: existing topics are deleted and `GET /v1/topics` returns `[]` (Decision 5).

### Grouping

- **R-7** `TOPICTRAIL_TOPIC_ALGORITHM` = `bertopic` (default) or `kmeans` picks the production method. Both produce the same output: clusters of item IDs, each member with a score in [0, 1], plus a list of unassigned items.
- **R-8** **k-means baseline:** cosine k-means (k-means on the normalised vectors) with `k` chosen by the best silhouette score over `k` = 2 … min(`K_MAX` (*proposed* 20), ⌊n / 5⌋), fixed seed, several initialisations. Score = cosine of the item to its centroid, clipped to [0, 1]. k-means assigns every item.
- **R-9** **BERTopic:** the BERTopic method (Grootendorst 2022) on our precomputed item vectors: UMAP to 5 dimensions (`n_neighbors` 15, cosine, fixed `random_state`), HDBSCAN (`min_cluster_size` = max(3, ⌊n / 50⌋), *proposed*), c-TF-IDF names. No embedding model is loaded by BERTopic and PyTorch is not installed (Decision 2). Score = HDBSCAN's membership probability.
- **R-9a** `bertopic` is installed with `--no-deps` next to `umap-learn`, `hdbscan`, `scikit-learn` and `pandas`, all pinned (Decision 2, settled by step 1). The clustering libraries are imported only inside the regroup job, never at app start-up, so API cold starts don't pay their import. The Docker build warms numba's cache (one import and a small fit on synthetic vectors), because the first import takes about 34 s on 1 CPU and later ones about 2.4 s (`validation.md` §4.1). Numba keys its cache on the CPU it was compiled on, so a cache warmed on Cloud Build may be refused on the Cloud Run CPU and bring the 34 s back on every cold start (not tested yet). The image therefore sets `NUMBA_CPU_NAME=generic` for the warm-up and at run time, which makes the cache portable at the price of slightly slower compiled code. M7 measures the first import on Cloud Run to confirm.
- **R-10** **Names:** each topic's name is its top 3 c-TF-IDF terms over the members' titles and descriptions, joined with " · " (for example "rust · borrow · ownership"). Terms are lowercase words and two-word phrases; English and Danish stop words, numbers, and words shorter than 3 characters are left out. The same naming runs for both algorithms, so names don't favour one. A name is at most 100 characters.
- **R-11** The grouping, naming and matching code lives in `app/topics/` as pure functions with no database, network or job imports (a purity test as in BAC-45 R-20). Only `app/topics/bertopic.py` imports the clustering libraries.

### Job and triggers

- **R-12** A regroup is queued for the user (a) after an `embed_item` job stores new chunks, and (b) after a delete commits that removed at least one item. In both cases it is queued after the commit. Upload itself queues no regroup (What the request missed, 2). `embed_item.run` has no queue today, so `runtime.run_embed` passes it an `on_stored(user_id)` callback that calls `enqueue_regroup` on the process's queue; `embed_item` calls it after the chunk transaction commits and only when it stored chunks. A failure to enqueue is logged (no content) and never fails the embed job. The queue then needs `enqueue_regroup(user_id)` on the `JobQueue` protocol, `NoJobQueue`, `LocalJobQueue` and `CloudTasksJobQueue`. If the process dies after the commit and before the call, the stale mark written in the same transaction (R-21) lets the sweep queue the regroup (R-19). `LocalJobQueue` has one worker thread, so a regroup of a few seconds to about 35 s delays embed jobs behind it in local use; Cloud Run runs jobs as separate requests and doesn't have this.
- **R-13** **Debounce:** a queued regroup runs at the earliest `REGROUP_DELAY` (*proposed* 60 s) after it was queued, and a burst of triggers for one user runs one regroup. Cloud Tasks: task name `regroup-<userId>-<time bucket of REGROUP_DELAY>` with that schedule time, so duplicates in a bucket are refused by Cloud Tasks (treated as success). Local queue: one pending timer per user; a new trigger while one is pending does nothing. Payloads carry only `{ "userId" }`.
- **R-14** **Stable IDs:** after clustering, each new cluster is matched to an existing topic of the user if their memberships overlap with Jaccard ≥ `MATCH_MIN` (*proposed* 0.5), best pairs first, each old topic used at most once. A matched cluster keeps the old topic's `id` and `created_at`. Unmatched old topics are deleted (their memberships go with them); unmatched clusters get new IDs (Decision 4).
- **R-15** **Idempotent and serialised, with no long transaction:** the job reads the input and computes the input fingerprint (HMAC under the user's MAC key of the sorted input item IDs, their chunk fingerprints, the algorithm, `TOPICS_VERSION` and `MODEL_VERSION`), holding no transaction. If it equals `users.topics_built_version` and no topic is stale, the job stops and changes nothing. Otherwise it clusters and names outside any transaction, as BAC-45 keeps the model outside one, because UMAP and HDBSCAN take seconds. Then one write transaction takes the per-user advisory lock (`pg_advisory_xact_lock`) as its first statement and, under it, checks again: if `topics_built_version` already equals this run's fingerprint and no topic is stale (another copy wrote), or the user's current input fingerprint differs from the one this run clustered (an item changed meanwhile; that change queued its own regroup, R-12), it writes nothing and ends `DONE`. Otherwise it writes all topics, memberships and the new fingerprint in that transaction. Seeds are fixed, so the same input gives the same topics, names and scores. Two copies at once leave one set. The delete transaction takes the same lock (R-21).
- **R-16** HDBSCAN outliers stay without a topic. They appear in `GET /v1/items` without `topicId` with `topicIds: []` (Decision 5). If more than half of the input items are outliers, the job logs the counts (no IDs) so BAC-65 can tune `min_cluster_size`.
- **R-17** A regroup only writes `ALGORITHM` memberships. Rows with `assigned_by = 'USER'` are left as they are (none exist yet; Out of scope).
- **R-18** Outcomes follow BAC-45 R-12: user gone or key destroyed → done without retry; database or KMS unavailable → retry. An item deleted while the job computes adds no membership and raises no foreign-key error: the write inserts memberships with `INSERT INTO topic_memberships … SELECT … FROM content_items WHERE (user_id, id) IN (…)`, so a row for a vanished item is not produced, and the topic's item count is from what was written. The delete's own trigger queues a fresh regroup.
- **R-19** The sweep (BAC-45 R-9) also queues a regroup, one per user and at most N users per run, for users with at least `MIN_ITEMS` current items (a) whose `topics_built_version` is null and whose `topics_skipped_version` differs from the current `TOPICS_VERSION`, or (b) who have a topic with `is_stale = true` and `stale_since` more than 10 minutes ago. This catches a lost regroup task. A regroup that ends `DONE` without writing because it can never succeed (key destroyed, R-18) sets `users.topics_skipped_version` to `TOPICS_VERSION`, so (a) stops matching that user; a new `TOPICS_VERSION` tries again.
- **R-20** At most `MAX_ITEMS` (*proposed* 3 000 after step 1, where 5 000 items peaked at 888 MB without the model; R-27 decides) items are grouped per run: the most recently captured ones. Older items beyond the cap keep no membership, so their `topicIds` is `[]` and they show under "All items" only. This is stated in the `openapi.yaml` notes (plan step 8). The job logs that the cap applied (count only).
- **R-20a** **One regroup at a time per process.** `regroup_topics.py` holds a module-level `threading.Lock`, taken without waiting. If it is taken, the job does nothing and ends `RETRY` (`503` to Cloud Tasks, whose back-off of 10–300 s and 5 attempts apply; the sweep catches a task that runs out of attempts, R-19). Reason: `deploy/env` gives one instance 2 GiB, `CONCURRENCY=20` and `MAX_INSTANCES=2`, and two regroups of about 0.9 GB each beside the e5 model (about 1 GB) don't fit. Time: Cloud Run's `REQUEST_TIMEOUT` is 300 s, so the regroup task is created with `dispatchDeadline` 300 s (Cloud Tasks' default for HTTP targets is 10 minutes, long enough to retry a run Cloud Run has already ended). R-27(b) must show the largest `MAX_ITEMS` finishing within 120 s on Cloud Run, including a first import; otherwise `MAX_ITEMS` goes down.

### Staleness and deletes

- **R-21** **Trigger (a), a new embedding:** in the same transaction that stores the chunks (`embed_item` step 4), all of the user's topics are set `is_stale = true` with `stale_since` = now where it was null (a new item can change any topic), and `users.topics_built_version` is set to null. The regroup is queued after that commit.
- **R-21a** **Trigger (b), a delete.** The `ON DELETE CASCADE` of R-2 removes the deleted items' memberships inside `run()`, so `mark_stale` can't look them up afterwards. Inside the same transaction, before `run()`, `_delete` therefore takes the per-user advisory lock (R-15, so a regroup can't add a membership between the lookup and the delete) and calls `derived.topics_of_items(conn, user_id)`, which returns the user's `item id → topic id` pairs from `topic_memberships` (IDs only, no decrypting; at most `MAX_ITEMS` rows). This also works for range deletes, whose item IDs are only known after the delete. After `run()` returns the deleted IDs, `derived.mark_stale` takes the topics of those IDs from the pairs and, for each, sets `is_stale = true`, `stale_since` = now where it was null, and **`name = NULL`**.
- **R-21b** **Names of topics that lost a member.** A topic name is made of member words (R-10), so a deleted item's words must not outlive the delete. Setting `name` to `NULL` in the delete transaction erases them from storage, and `GET /v1/topics` returns that topic with `name: null` (R-22) until the regroup rebuilds it, even if the regroup is lost for a long time. Chosen over only hiding the name in the API: the stored name is gone too, so the result is at least as private, and over an accepted-limit-with-a-time-bound, which would still show the words for that time. The 10-minute rule of R-19(b) still re-queues the regroup.
- **R-21c** `mark_stale(ALL)` deletes all the user's topics and sets `topics_built_version` to null. A successful regroup writes every topic with a name, `is_stale = false`, `stale_since = NULL` and `updated_at` = now. Deleting the last member of a topic leaves an empty, nameless, stale topic until the regroup removes it; `GET /v1/topics` hides topics with `itemCount` 0.

### API

- **R-22** `GET /v1/topics` returns the caller's topics with `itemCount` > 0 as `Topic { id, name, itemCount, isStale, hasSummary, updatedAt }`, ordered by `itemCount` descending, then `id`. `name` is decrypted with one `UserCipher` per request, and is `null` for a topic that lost a member and isn't rebuilt yet (R-21b). This is a contract change: `Topic.name` becomes `type: [string, 'null']` in `openapi.yaml`, together with the other `openapi.yaml` edits of plan step 8 (and in the export, which uses `Topic`). BAC-61's dashboard shows such a topic as "Updating…". `hasSummary` is `false` until BAC-58. `200` with `[]` when there are none. `401` without a valid token, `503 UNAVAILABLE` when KMS is down (as BAC-41). Responses are `Cache-Control: private, no-store`.
- **R-23** `GET /v1/items?topicId=…` lists only the items in that topic of the caller, in list mode and in `mode=SEMANTIC` search (the topic filter narrows the candidate set before ranking, like BAC-56 R-3). A `topicId` that doesn't exist or belongs to another user returns `200` with an empty page, so the API never reveals whether another user's topic exists. `ContentItem.topicIds` is filled in lists, search results, `GET /v1/items/{id}` and the export.
- **R-24** BAC-57 adds the user's topics (`Topic` objects, names decrypted as the export does for titles, `null` where R-21b applies) and each item's `topicIds` to the export. PR #69 is close to merging and writes `"topics": []`, so BAC-57's code stacks on it. `formatVersion` stays `1`: BAC-44 R-5 raises it only when an existing field changes meaning, and here an empty array gets contents and an optional field is added. Settled here, not left to whichever PR merges second; Samuel reviews that part.

### Privacy and logs

- **R-25** `topics.name` is encrypted with the user's `UserCipher`, associated data `(user_id, "topics", topic id, "name")`. No topic name, title, description, keyword or vector appears in a log line, task payload or error body. Logs name the job, outcome, duration, input count, topic count and outlier count.

### Code

- **R-26** Lint (`ruff check`, `ruff format --check`), tests including the PostgreSQL job, the OpenAPI lint and the Docker build pass in CI. Grouping tests use hand-built vectors with known clusters, so they don't need the real model.

### Measurement

- **R-27** `validation.md` §4 records: (a) V-measure, homogeneity and completeness of k-means and BERTopic on the labelled synthetic set (`tests/fixtures/topics_eval/`, English and Danish, real e5 vectors); (b) peak memory (RSS) and wall time of one regroup at 200, 1 000 and 5 000 items, on the laptop and on the deployed Cloud Run service (1 CPU / 2 GiB, model loaded); (c) the Docker image size before and after. `MAX_ITEMS` is set to the largest of these sizes that stays below about 1.8 GiB with the model loaded and finishes within R-20a's 120 s.

## 6. Decisions (agreed 2026-11-27)

Habib agreed decisions 1, 2, 4, 5 and 6 on 2026-11-27 as proposed. He was not asked about decisions 3 and 7, so they stand as proposed; Samuel can object in the spec pull request. Decision 2's choice between `--no-deps` and the parts-based pipeline was settled by plan step 1 on 2026-11-27: `--no-deps` works (R-9a, `validation.md` §4.1).

1. **BERTopic is the production method; k-means is the baseline,** selectable by `TOPICTRAIL_TOPIC_ALGORITHM` and always run by the evaluation script. BERTopic finds the number of topics itself and leaves unrelated items out, which k-means can't. Alternative: k-means in production and BERTopic only in the comparison, if R-27(a) shows BERTopic isn't better on our data or R-27(b) shows it doesn't fit.
2. **BERTopic without PyTorch:** install `bertopic` with `--no-deps` plus its light dependencies (`umap-learn`, `hdbscan`, `scikit-learn`, `pandas`) and pass our vectors in, if step 1 shows it imports and runs that way. If it doesn't, build the same pipeline from its parts (UMAP + scikit-learn's HDBSCAN + our own c-TF-IDF, about 60 lines) and describe it in the report as the BERTopic method. Alternative: accept PyTorch in the image (about +1 GB, slower cold starts).
3. **Item vector = mean of the item's current chunk embeddings** (R-4), as BAC-17 already uses for summaries. Alternative: the title chunk alone (shorter, ignores descriptions).
4. **Keep topic IDs stable by membership overlap** (R-14, Jaccard ≥ 0.5). Links and summaries survive small changes. Alternative: new IDs on every rebuild; simpler, but every upload breaks the dashboard's topic links and throws away every summary.
5. **Small archives and outliers:** fewer than 10 items → no topics; HDBSCAN outliers → no topic, listed under "All items" (R-6, R-16). No fake "Unsorted" topic, because a `Topic` needs a real id, a name and a summary. Alternative: attach each outlier to its nearest topic (BERTopic's `reduce_outliers`), so every item has a topic but some topics get weaker.
6. **Debounce 60 s, triggered by finished embed jobs and deletes** (R-12, R-13). Alternative: regroup only on a schedule (for example every 10 minutes); simpler, but topics lag behind.
7. **Schema and class diagram:** `topics` and `topic_memberships` as in the schema diagram, plus storage-only `users.topics_built_version` and the `algorithm` check. `UNIQUE (user_id, content_item_id)` on memberships. `Topic(id, name)` in the class diagram stays as it is (`itemCount`, `isStale` and scores are not new concepts). Alternative: allow several topics per item now.

### Review decisions (PR #92, 2026-11-28)

Made by the reviewer (Samuel) to settle review findings; Habib can revert any of them in the pull request.

8. **Topic IDs are collected before the delete** (R-21a), inside the delete transaction, because the cascade removes the memberships first.
9. **A topic that lost a member is unnamed until rebuilt** (R-21b, R-22): `name` is nulled in storage and returned as `null`, instead of only hidden in the API.
10. **One regroup at a time per process** (R-20a): a module-level lock, contention answers `RETRY`.
11. **The export carries topics and `topicIds`, `formatVersion` stays 1** (R-24).
