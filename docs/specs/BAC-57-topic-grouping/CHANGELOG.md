# BAC-57 – Topic grouping: change log

## 2026-11-29 — Merge of main (BAC-55): the topic filter in every search mode

**Who:** Samuel (merging main into PR #102).

**Why:** BAC-55 (PR #105) moved the shared item filters into `items.filter_clauses` and switched on `KEYWORD` and `HYBRID`. Without the topic filter in those modes, `HYBRID` (the default) with `topicId` would also have returned items outside the topic through its keyword half.

**What changed:**
- `items.filter_clauses` takes `topic_id`; `list_page`, `count_for_search`, `texts_for_search` and `chunks.bins_for_search` pass it, and `keyword_rank` hands it on.
- `requirement.md` R-23 covers every search mode; a `validation.md` row and `test_keyword_and_hybrid_search_inside_a_topic_rank_only_its_members`.

## 2026-11-28 — Review fix: account deletion takes the topic lock first (R-21d)

**Who:** Samuel (review of PR #102, pushed to Habib's branch after no reply in 12 h).

**Why:** `finish_deletion` locked the users row, then its cascade locked the user's items and topics. The embed job takes the topic lock, then item and topic rows, then updates the users row. The two could deadlock, and the deletion would fail and wait for the reconciler.

**What changed:**
- `app/services/privacy_service.py`: `finish_deletion` calls `topics.lock_user` before `users.claim_marked`.
- `requirement.md`: new R-21d. `validation.md`: a test row for it.
- `tests/test_account_pg.py`: `test_deletion_takes_the_topic_lock_before_the_users_row`, which waits until `pg_locks` shows the deletion waiting on the topic lock (no fixed sleep).
- The `finish_deletion` docstring and `reconcile.py` now say the topic lock keeps two workers off one account; R-21d says where `SKIP LOCKED` still applies.

## 2026-11-28 — Decision 12: BERTopic centres the item vectors

**Who:** Habib (decided); code by Habib.

**Why:** Step 7 showed that e5 vectors share one dominant direction that hides the topic signal, and that centring helps BERTopic on every subset tried.

**What changed:**
- `app/topics/bertopic.py`: `centre()` subtracts the batch's mean vector and renormalises before UMAP. k-means keeps the raw vectors, since centring broke its silhouette choice of `k`. `TOPICS_VERSION` = `topics-2`, so every user is regrouped once after deploy.
- `requirement.md`: R-9 says so; Decision 12 records the choice and the two rejected options. `validation.md`: a test row for the centring, and §4.2 finding 3 records the re-run.
- Re-run of `scripts/eval_topics.py` with the shipped code: BERTopic **0.533** (10 topics, 10.5 % outliers), k-means 0.003 unchanged. The experiment's 0.574 came from centring in float32; the shipped code centres in float64, and UMAP moves that much on rounding. So differences of a few hundredths on this set are noise, and the gain over 0.496 is modest. Worth saying in the report.
- `test_topics_pure.py`: new test that a shared direction is removed and doesn't change the grouping. The test that expected 30 random points to come back as outliers now checks that they don't contaminate the real clusters: after centring, HDBSCAN groups them instead. Outliers on the realistic set: 10.5 %.

## 2026-11-28 — Step 7: V-measure, memory, `MAX_ITEMS` = 5 000

**Who:** Habib.

**Why:** R-27(a) and (b) need the comparison and the memory numbers before the topics are trusted, and `MAX_ITEMS` was only proposed.

**What changed:**
- New `tests/fixtures/topics_eval/items.json` (152 synthetic items, 8 topics in overlapping pairs, about a third Danish), `scripts/eval_topics.py` and `scripts/measure_topics.py`. Both ran in the `topictrail-api:bac57` image with the real model, 1 CPU and 2 GB.
- **V-measure on all 8 topics:** BERTopic 0.496, k-means 0.003. k-means chose `k` = 2 and split by language. Subset runs show that language is the strongest signal in e5 vectors of short titles: close pairs (savings/stocks, bread/pasta) split by language under every method. Centring the item vectors on the batch mean helps BERTopic everywhere (0.496 → 0.574) but breaks k-means' silhouette choice on one subset; it is not adopted, because it changes R-4. A one-topic archive is split into 2 or 3 topics. Details in `validation.md` §4.2.
- **Memory with the model loaded:** 5 000 items peak at 1 595 MB (BERTopic, 51 s) and 1 493 MB (k-means, 70 s), within both R-27 limits. `MAX_ITEMS` goes from 3 000 to 5 000 in `version.py`, R-20, `openapi.yaml` and the README; M7 on Cloud Run can take it back to 3 000. Details in §4.3.
- Decision 1 (BERTopic in production) stands on these numbers.

## 2026-11-28 — Export carries topics and `topicIds` (R-24)

**Who:** Habib.

**Why:** PR #69 (BAC-44 export) merged into `main` the same day, so R-24 could be done in this PR as planned.

**What changed:**
- Merged `main` into `habib/bac-57-topics-code`. `main` had moved the item JSON into `json_shapes.content_item_json` and the decryption into `item_crypto.open_item` / `PlainItem`, shared by browse and the export. `topic_ids` is now a field of `PlainItem` and `topicIds` is written by `content_item_json`, so browse, search and the export can't drift apart. The `Topic` JSON moved into `json_shapes.topic_json`, used by `GET /v1/topics` and the export.
- `privacy_service.export_data` reads the topics and memberships in the same read-only snapshot as the items and decrypts the names with the same cipher (only the topic ID is logged on failure). `formatVersion` stays 1.
- Tests: `test_topics_api.py` checks the export against the `Export` schema, with each grouped item's `topicIds` and an empty list for an item in no topic. BAC-44's `test_export_json.py` asserted the export had no `topicIds` ("until BAC-57"); it now expects `[]` for its items, which are in no topic.
- Full suite on the merged branch: 656 passed, 11 skipped (2 Windows-only tests in `test_crypto_kek.py` deselected).

## 2026-11-28 — M8: image size and numba warm-up

**Who:** Habib.

**Why:** R-9a and R-27(c) need the image measured before the code PR.

**What changed:** `validation.md` §4.4 filled in. The image grows from 940 MB to 1.46 GB (about +520 MB, as step 1 predicted). In a fresh container with 1 CPU the clustering imports take 5.9 s instead of 34 s, so the build-time warm-up works. The first 200-item grouping still takes 28 s, because part of UMAP's code is compiled during the fit and isn't cached; this is within R-20a's 120 s but is measured again in step 7 and on Cloud Run (M7). **M8 passed** for size and warm-up. The "before" image was built the same day from another checkout without BAC-57, not from `main` itself.

## 2026-11-28 — Code steps 2 to 6: topics work end to end

**Who:** Habib.

**Why:** BAC-61 (dashboard topics view) and BAC-58 (summaries) wait on topics, and the plan puts a working end-to-end path first.

**What changed:** on `habib/bac-57-topics-code`, one commit per step.
- Step 2: migration `007` (R-1 to R-3).
- Step 3: `app/topics/` (item vectors, k-means, BERTopic, c-TF-IDF names in English and Danish, Jaccard matching, fingerprint).
- Step 4: `app/repo/topics.py` and the `regroup_topics` job (R-4 to R-20a).
- Step 5: `enqueue_regroup` on every queue (local timers, named Cloud Tasks with `scheduleTime` and `dispatchDeadline` 300 s), `POST /internal/jobs/regroup-topics`, stale marks in the embed transaction, deletes that read item→topic before the cascade and null the names, and the sweep (R-12, R-13, R-19, R-21 to R-21c).
- Step 6: `GET /v1/topics`, `topicId` in list and semantic search, and `topicIds` (R-22, R-23).
- Dependencies are pinned in `pyproject.toml`, with `bertopic` in `requirements-nodeps.txt` (CI installs it `--no-deps`). The Dockerfile warms numba's cache with `NUMBA_CPU_NAME=generic` (R-9a). Server README section added.
- Design documents: `openapi.yaml` (`Topic.name` nullable, `topicId` and `topicIds` notes, `hasSummary` note); schema diagram (`topics.name` encrypted and nullable, `algorithm` values, `staleSince`, `UNIQUE (userId, contentItemId)`, `users.topicsBuiltVersion` and `topicsSkippedVersion`, the delete note). The class diagram already has `Topic —groups→ ContentItem`, so it is unchanged (Decision 7).

Found while building:
1. **BERTopic's own c-TF-IDF fails on a one-word vocabulary** (`scipy.sparse.diags` gets a scalar). Its words are discarded anyway, so it now gets placeholder documents and never sees captured text. R-9 says so.
2. **UMAP pulls a few scattered points into the nearest cluster**, so HDBSCAN often finds no outliers in small tests. The BERTopic test checks that the clusters are whole and that scattered points never form their own cluster; a second test with 30 scattered points checks that outliers do appear. R-16 notes it; the `validation.md` row is reworded.
3. **Two BAC-41 tests pinned the old `topicId` → `422`,** and one pinned the item fields without `topicIds`. They now follow R-23. A BAC-43 test stubbed `mark_stale` with three arguments; the stub now accepts R-21a's fourth.

Tests on Habib's laptop (Windows, Python 3.14, PostgreSQL 16 in Docker): 619 passed, 11 skipped. The 2 tests in `test_crypto_kek.py` that check POSIX file modes were deselected; they already fail on Windows on `main`. New tests: `test_topics_pure.py` (20), `test_regroup_pg.py` (15), `test_topics_triggers_pg.py` (18), `test_topics_api.py` (10), 3 regroup tests in `test_jobs_oidc.py` and 3 migration tests. The OpenAPI lint passes.

Still open: step 7 (the labelled set, V-measure, memory with the model loaded), the export (R-24, on top of PR #69), manual checks M1 to M8, and CI on Python 3.12.

## 2026-11-28 — BAC-57: review fixes (PR #92)

**Who:** Habib; review fixes by Samuel.

**Why:** The review of PR #92 found two deletion-correctness gaps and several smaller ones. The author could not be reached, so Samuel pushed the fixes; Habib can revert any of them.

**What changed:**
- Finding 1 (`requirement.md` R-21a, `plan.md` step 5, `validation.md`): `mark_stale` ran after the cascade had removed the memberships. `_delete` now takes the per-user lock and reads the `item → topic` pairs before `run()`; new validation rows assert the stale flag on a topic whose member was deleted, for ID, range and single-item deletes.
- Finding 2 (R-1, R-21b, R-22, plan steps 5 and 8, validation): a topic that lost a member gets `name = NULL` in the delete transaction and is returned with `name: null` until the regroup rebuilds it. `openapi.yaml` has no unnamed form, so `Topic.name` becomes nullable in plan step 8 (BAC-61 told).
- Finding 3 (new R-20a, plan step 4, risks, validation): one regroup at a time per process (module-level lock, contention answers `RETRY`); `dispatchDeadline` 300 s against the 300 s request timeout; a 120 s target at `MAX_ITEMS`.
- Finding 4 (R-15, R-18): the advisory lock is taken at the start of the write transaction, with the fingerprint checked again under it; no lock or transaction during UMAP and HDBSCAN. Memberships are inserted with `INSERT … SELECT … FROM content_items`, so a deleted item raises no foreign-key error.
- Finding 5 (R-1, R-19, R-21): `topics.stale_since` (storage-only); the sweep compares it.
- Finding 6 (R-3, R-19): `users.topics_skipped_version`, like `embedding_skipped_version`, stops the sweep re-queuing a regroup that can't succeed.
- Finding 7 (R-12, R-21, plan step 5): `embed_item.run` gets an `on_stored` callback that `runtime.run_embed` fills with `enqueue_regroup`; the stale mark is written in the chunk transaction, so a crash before the enqueue is caught by the sweep. One sentence on `LocalJobQueue` running one job at a time.
- Finding 8 (R-24, plan step 6, validation): BAC-57 adds topics and `topicIds` to the export, `formatVersion` stays 1, with an unconditional validation row.
- Smaller: validation rows for the `kmeans` switch (R-7), the outlier log line (R-16), KMS unavailable (R-18), image sizes (new §4.4, check M8, R-27c) and the numba cache (R-9a, M7); `NUMBA_CPU_NAME=generic` for a portable cache; new settings listed in the plan (`app/config.py`); items beyond `MAX_ITEMS` have `topicIds: []` (R-20, openapi note); the risk table says the 2026-11-28 date is only feasible for the k-means prototype.
- `requirement.md`: new section "Review decisions" (8 to 11).
- Second review (blocking): `embed_item` step 4 takes `pg_advisory_xact_lock(user)` before `lock_item`, the delete path's order, so a regroup can't overwrite the embed's stale marks and the two can't deadlock (R-21, plan step 5); new two-thread validation row.
- Second review (small): the hourly sweep makes "stale more than 10 minutes" 10 to 70 minutes; R-19(b) excludes users with `topics_skipped_version` set and has no `MIN_ITEMS` condition, so a user below 10 items still gets the stale topics removed; `mark_stale` gets a named fourth parameter `topic_of_item`, and the lookup is skipped for `ALL`; `MAX_ITEMS` and `MIN_ITEMS` are constants, only the two `TOPICTRAIL_` variables are settings; Decision 7 lists `stale_since` and `topics_skipped_version`; M8 moved after M7.

**Backup:** Git history.

## 2026-11-27 — Step 1 spike: BERTopic runs without PyTorch

**Who:** Habib.

**Why:** Decision 2 had to be settled before code: the `bertopic` package depends on sentence-transformers and PyTorch.

**What changed:**
- Spike in Docker on `python:3.12-slim` with 1 CPU and 2 GB (like Cloud Run), synthetic vectors only. `bertopic` 0.17.4 installed with `--no-deps` imports and fits with our own vectors; `torch`, `sentence_transformers` and `plotly` are not installed. Results in `validation.md` §4.1.
- Found: the extra libraries add 515 MB (mostly `llvmlite` and `scipy`). The first import takes 34 s on 1 CPU while numba compiles; once its cache is written, 2.4 s. 5 000 items peaked at 888 MB without the model, close to the limit once e5's ~1 GB is added.
- `requirement.md`: Decision 2 settled (`--no-deps`); new R-9a (pinned install, libraries imported only in the job, numba cache warmed in the Docker build); R-20 `MAX_ITEMS` proposed 3 000 instead of 5 000; R-27 states how `MAX_ITEMS` is chosen. `plan.md` step 1 marked done. `validation.md`: §4.1 filled in, a test for R-9a, done box for step 1 ticked.
- Still open: the synthetic clusters were too easy (V-measure 1.0 at every size); step 7's labelled set needs overlapping topics.

## 2026-11-27 — Decisions agreed

**Who:** Habib.

**Why:** The decisions had to be settled before code.

**What changed:** `requirement.md` §6 retitled "Decisions (agreed 2026-11-27)". Agreed as proposed: 1 (BERTopic in production, k-means baseline), 2 (no PyTorch; `--no-deps` or the parts-based pipeline, settled by plan step 1), 4 (stable IDs by Jaccard ≥ 0.5), 5 (no topics below 10 items; outliers stay without a topic), 6 (regroup after embed jobs and deletes, 60 s debounce). Decisions 3 (mean chunk vector) and 7 (no class-diagram change) were not asked and stand as proposed. `validation.md` §5 ticks the decisions box.

## 2026-11-27 — Spec first written

**Who:** Habib.

**Why:** BAC-57 is the next open server issue whose blocker (BAC-45, embeddings) is done, and BAC-58, BAC-61 and BAC-65 wait on it. The team works spec-first.

**What changed:** New `requirement.md` (R-1 to R-27, 7 decisions to confirm), `plan.md` (8 steps, about 16 h), `validation.md` (automated tests, manual checks M1–M7, measurement tables). Findings the issue didn't mention: the `bertopic` package pulls in PyTorch; regrouping must follow the embed jobs, not the uploads; topic IDs must survive rebuilds because BAC-17 R-14a ties summaries to memberships; HDBSCAN outliers need a place; seeds and a per-user lock are needed for an idempotent job; the export (BAC-44, PR #69) lists `"topics": []`.
