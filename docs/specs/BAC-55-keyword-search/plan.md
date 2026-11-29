# BAC-55 – Keyword search baseline: plan

Requirements: `requirement.md` (R-1 … R-20). Proof: `validation.md`.
Estimate: 13 h, the sum of the step estimates (0.5 + 2 + 1.5 + 2 + 1 + 1 + 3.5 + 1 + 0.5); Linear says 6 points. The code goes on a branch from `main` after the spec PR is agreed. Each step ends with `ruff check`, `ruff format --check` and `pytest` green.

## 1. Target layout

```
server/
  app/
    search/keyword.py                 # R-3 … R-6: terms(), make_doc(), bm25() (pure, new)
    repo/items.py                     # R-2, R-13, R-20: shared filter helper (extracted from list_page), count_for_search(), texts_for_search() (new)
    services/search_service.py        # R-7, R-10, R-11, R-20: keyword_rank, hybrid_rank, KEYWORD_MAX_CANDIDATES, RANKERS
    api/browse_routes.py              # R-11, R-12: R-2's 422 removed, comment updated
  scripts/
    eval_search.py                    # R-14: no change expected; KEYWORD and HYBRID now run
    bench_search.py                   # R-16, R-20: --mode, descriptions, HYBRID columns, RSS increase
  tests/
    test_search_keyword.py            # R-3 … R-6 (pure, new)
    test_search_keyword_pg.py         # R-2, R-7, R-9, R-13, R-15, R-20 (PostgreSQL, new)
    test_search_api.py                # R-1, R-10 … R-13, R-20: 422 tests replaced
    test_browse_query.py              # R-11: 422 tests replaced
  README.md                           # modes and the size limit
dashboard/src/search.ts               # comment only: the 422 for a missing mode is gone
docs/design/TopicTrail_High_Level_Architecture.md         # line 358: keyword search no longer "not implemented"
docs/design/api/openapi.yaml          # R-9, R-11, R-20: mode description, matchedChunk, HYBRID paging, 422 cap
docs/specs/BAC-56-semantic-hybrid-search/requirement.md   # note: R-2 withdrawn by BAC-55 R-11
docs/specs/BAC-60-dashboard-search/requirement.md         # note: KEYWORD and HYBRID available, HYBRID paging
```

## 2. Steps

### Step 0 – Agree the spec (0.5 h)
Samuel reviews the spec PR, especially Decisions 1 and 5 and R-10 to R-12 (they change what BAC-56 ships). Record the answers in `requirement.md` §6 and `CHANGELOG.md`.

### Step 1 – Terms and BM25, test first (2 h) — R-3 to R-6, R-18
- `keyword.terms(text) -> list[str]`: NFKC, casefold, NFD, drop `Mn`, NFC, split on non-alphanumerics, drop one-letter non-digit terms.
- `keyword.Doc(item_id, counts, length)`: `counts` maps each query term to `2·tf_title + tf_description`, `length` is `2·len_title + len_description`. `keyword.make_doc(item_id, query_terms, title, description) -> Doc` tokenises, counts and returns; it keeps no text (R-20).
- `keyword.bm25(query_terms, docs, k1=1.2, b=0.75) -> list[RankedItem]`: unique query terms; `df` and average length over `docs`; IDF `ln(1 + (N − df + 0.5) / (df + 0.5))` (non-negative variant); score 0 dropped; rounded to 6 decimals; ordered with `rank.ordered`.
- Unit tests with hand-computed scores (validation §2). Purity: `test_search_purity.py` already scans `app/search/`.

### Step 2 – Repository read, test first against PostgreSQL (1.5 h) — R-2, R-13, R-20
- `items.count_for_search(conn, user_id, *, start, end, content_type) -> int`: `SELECT count(*) FROM content_items WHERE user_id = %s` plus the same filter conditions.
- `items.texts_for_search(conn, user_id, *, start, end, content_type, batch=500)` yields batches of `(id, title, description)` (keyset on `id`, so one batch is in memory at a time): `SELECT id, title, description FROM content_items WHERE user_id = %s` plus BAC-41's `captured_at` and `content_type` conditions. `list_page` builds its WHERE clauses inline today, so this step extracts them into one helper (`_filters(user_id, start, end, content_type) -> (clauses, params)`) that `list_page`, `count_for_search` and `texts_for_search` all call, so the filters can't drift; BAC-41's existing tests must stay green.
- The count and the batch reads are separate statements, not one snapshot. The reads stop at the cap, so an item added between them is left out of that one ranking instead of going past it, and one deleted between them is dropped later by `_hits` (it skips ids with no row). Harmless, and not worth a transaction.
- Tests: two users with identical titles; filters exclude before ranking and before the count; items without chunks are included; batches cover every item once.

### Step 3 – `keyword_rank`, HYBRID, mode table (2 h) — R-7 to R-12, R-20
- `keyword_rank(ctx)`: `terms(ctx.q)`; empty → `[]` without touching the database; `count_for_search`, above `KEYWORD_MAX_CANDIDATES` (2 000, measured in step 6) → `422` with the fixed message (R-20); then per batch from `texts_for_search`, decrypt title and description with AD `(user, "content_items", id, field)` (BAC-41's `_open` rules, decrypt failure → content-free log + `500`) and call `make_doc`, dropping the text; `bm25`; cut to `ctx.depth`. Record `fetch_decrypt_ms` and `rank_ms` in `ctx.timings` for the bench.
- Split `semantic_rank` into two parts: `_embed(ctx)` (already exists) and the rest as `_semantic_from(ctx, embedder, query)`. `semantic_rank(ctx)` = `_embed` then `_semantic_from`, behaviour unchanged.
- `hybrid_rank(ctx)`: `embedder, query = _embed(ctx)` **first** (a failure is `503` before any item text is read, R-10), then `keyword_rank(ctx)`, then `_semantic_from(ctx, embedder, query)`, then `fuse_rrf([...])[: ctx.depth]`. Record `embed_ms` in `ctx.timings`.
- `RANKERS = {"KEYWORD": keyword_rank, "SEMANTIC": semantic_rank, "HYBRID": hybrid_rank}`; remove `MODE_UNAVAILABLE` and the unreachable branch in `search()` (`RANKERS.get(mode)` can no longer be `None`, because `Mode` validation only lets the three names through).
- `browse_routes.py`: update the `mode` comment; nothing else changes (default `HYBRID` now works).

### Step 4 – API tests and contract (1 h) — R-1, R-8, R-11, R-12, R-13
- Replace BAC-56's `422` tests for `KEYWORD`/`HYBRID`/no `mode` with `200` tests; add `503` for `HYBRID` and no `mode` with a failing embedder, and `KEYWORD` `200` with the same failing embedder (it never calls it). With the failing embedder, `HYBRID` must not call `count_for_search` or `texts_for_search` (spy on the repo functions).
- Cap tests with `KEYWORD_MAX_CANDIDATES` patched to a small number: over it, `KEYWORD` and `HYBRID` answer the fixed `422` and `texts_for_search` is never called; a `from`/`to` filter that brings the count under it answers `200`.
- Log test as BAC-56 R-16: a recognisable query and title, captured app logs and formatted access line contain neither, for `KEYWORD` and `HYBRID`.
- `openapi.yaml`: `mode` description says all three work; `matchedChunk` absent for keyword-only hits; `503` also for `HYBRID`; `422` also for the R-20 cap; one sentence that in `HYBRID` a page can repeat or skip an item while embedding jobs finish (R-9). `npx @redocly/cli lint` green.

### Step 5 – FR-6 archive tests (1 h) — R-15
- `test_search_keyword_pg.py`: about 40 synthetic items over three weeks (English and Danish), built in the test, no fixtures from captures. Three tests named after the scenarios (validation §2). The multi-item archive also holds about ten distractors whose description (not title) contains the common word "models" and nothing else of the query `llm models`, and one LLM item with "LLM" only in its description.

### Step 6 – Evaluation, latency and memory (3.5 h) — R-14, R-16, R-20
`scripts/bench_search.py` today only does `mode="SEMANTIC"`, uses `limit=10`, builds items from the eval texts without separate descriptions, grows one corpus 1 000 → 5 000 → 25 000 in one process (`grow()` builds and embeds in that process), runs everything on one connection, and reports `hamming_ms` and `cosine_ms` per `--ks` value (K sweep). It needs changes first (about 1.5 h of this step):
- `--mode KEYWORD|SEMANTIC|HYBRID` passed to `search_service.search`. The existing `--ks` sweep stays for `SEMANTIC` and `HYBRID` (BAC-56's K); `KEYWORD` has no K and gets one row per size. HYBRID rows use `K` = 400, as in the evaluation.
- The bench sets `search_service.KEYWORD_MAX_CANDIDATES` to a value above the largest size (`--max-candidates`, default 1 000 000) so the 5 000 and 25 000 rows are measured, not answered with the R-20 `422`. A separate pytest case (validation §2) covers the real cap.
- `limit=25` (was 10), as R-16 says.
- Items with synthetic descriptions (lengths from a seeded distribution, median 600, max 5 000 characters) written to `content_items.description`.
- Columns per mode from `ctx.timings`: KEYWORD `fetch_decrypt_ms` (reading, decrypting and tokenising a batch happen in one loop, so tokenising and counting inside `make_doc` is counted in this column, not in `rank_ms`) and `rank_ms` (`bm25` over the `Doc`s, ordering); HYBRID those plus `embed_ms`, `hamming_ms`, `cosine_ms`; `total_ms` as now.
- Memory (RSS increase): `ru_maxrss` is a high-water mark that would include the corpus build and embedding, so it is not used. A sampler thread reads the process's current RSS (`ps -o rss= -p <pid>`, every 10 ms) from just before the searches until they end. The row reports the baseline (RSS just before, model loaded, corpus built) and the peak minus the baseline; the memory bound of R-20 is checked as (idle RSS of the deployed app with the model loaded, from M6) + that increase. One run per size, each in its own process with its own throwaway schema, so one size's allocator state doesn't carry into the next: the script starts one child process per `--sizes` value. (As built, the sampler reads the working set through the OS on Windows, `/proc/self/status` on Linux and `ps` on macOS, since `psutil` isn't a dependency.)
- 4 concurrent searches: 4 threads, each with its own connection from `connect()` (the bench's single `conn` can't be shared), same query list.
- Laptop RSS only approximates Cloud Run (another allocator and unit), so the cap comes from the M6 check on Cloud Run below.
- Then, with the real model: `eval_search.py` KEYWORD, SEMANTIC, HYBRID rows (it already loops over `MODES`; check "not available" now never prints); `bench_search.py` at 1 000, 5 000, 25 000 items (`HYBRID` at 1 000, 2 000 and 5 000, R-16), median of the 30 eval queries. Embedding 25 000 real items on CPU is the long part (most of the 2 h).
- Fill `validation.md` §4, write the size limit into Decision 1 and set `KEYWORD_MAX_CANDIDATES` to the R-20 value.

### Step 7 – Documents (1 h) — R-9, R-11, R-20
- `docs/design/TopicTrail_High_Level_Architecture.md` (line 358, "keyword ranking is not implemented yet"): say that keyword and hybrid search are available (R-11) and that keyword search ranks decrypted text in memory with a candidate cap (Decision 1, R-20). Search the other documents for the old wording too (AGENTS.md).
- Notes in BAC-56 `requirement.md` R-2 ("withdrawn by BAC-55 R-11") and its out-of-scope row; BAC-60 `requirement.md` §4 row ("KEYWORD and HYBRID available since BAC-55") plus a note that `HYBRID` paging can repeat or skip items while embedding jobs finish (R-9), so "Load more" drops an item it already shows; and a known consequence: because the default `mode` is `HYBRID`, a default (unfiltered) search over an archive above `KEYWORD_MAX_CANDIDATES` answers `422` (R-20), so BAC-60 must show a message that suggests a date range or `SEMANTIC`, or keep sending `mode=SEMANTIC`; feature changelogs of BAC-56 and BAC-60 get one line each.
- `dashboard/src/search.ts:6`: the comment says the API answers `422` without an explicit mode; change it to say a missing `mode` now means `HYBRID` and the dashboard still sends `SEMANTIC` until BAC-60's follow-up (comment only, no behaviour change).
- `server/README.md`: the three modes and the measured size limit. Top-level `CHANGELOG.md`; `OVERVIEW.md` if a to-do changes.

### Step 8 – Deploy and production log check (0.5 h) — R-17
- After merge, deploy with `server/deploy/deploy.sh`; run one `KEYWORD` and one `HYBRID` search from the dashboard's network or `curl` with a fresh token for a word that exists in a test item; run the `gcloud logging read` from R-17 plus the same filter on `resource.type="cloud_run_job"`. Record the revision and results in `CHANGELOG.md` (validation M4).

## 3. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Decryption dominates at 5 000+ items (≈ 25 µs per ciphertext, two per item) | `KEYWORD` and `HYBRID` slower than the 500 ms target for large archives | Measure in step 6; the limit goes into Decision 1 and becomes the fixed `422` cap (R-20); BAC-76's cache covers both modes |
| Concurrent keyword searches use too much memory on the 2 GiB instance | One instance restarts and fails other users' requests | Batches of 500 and per-item integers only (R-20); RSS increase measured in step 6 and part of the cap |
| `HYBRID` with the embedder down | Whole archive decrypted for a `503` | Embed first in `hybrid_rank` (R-10); tested with a spy on the repo functions |
| `HYBRID` pays both costs (≈ semantic + keyword) | Default mode is the slowest | Recorded in §4; dashboard keeps `SEMANTIC` until BAC-60's follow-up decides the default |
| No stemming hurts recall on word forms | KEYWORD looks worse than it would with a stemmer | Recorded as a known limit in R-3; the FR-5 evaluation shows how much |
| Removing R-2's `422` changes BAC-56 behaviour | A caller relying on the `422` breaks | Only the dashboard calls search and it sends `mode=SEMANTIC`; notes in BAC-56 and BAC-60 specs |
