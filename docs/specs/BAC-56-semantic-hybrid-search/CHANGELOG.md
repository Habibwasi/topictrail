# BAC-56 – Semantic and hybrid search: change log

## 2026-12-13 — validation.md §4: summary quotes the K = 400 row

**Who:** Habib.

**Why:** BAC-68 check. The first point under the §4 table gave 656 ms and 40 ms, which are the `K` = 200 row (655.8 and 40.0 ms); the agreed `K` = 400 (Decision 4) measured 664.7 ms at 25 000 chunks and 48.2 ms at 1 000, as the report states. PR #70's description repeats the 656 ms.

**What changed:** `validation.md` §4, first point: 665 ms and 48 ms, with `K` = 400 named. The table is unchanged.

**Backup:** Git history.

## 2026-12-04 — BAC-55, BAC-56: FR-5 numbers for the deployed code; OVERVIEW to-dos

**Who:** Samuel.

**Why:** BAC-56 `validation.md` section 4 still listed KEYWORD and HYBRID as "not available", although BAC-55 is merged and deployed. `OVERVIEW.md` still listed BAC-55, the redeploy from `main` and BAC-41 as to-dos.

**What changed:**
- `scripts/eval_search.py` ran on main `fcc5320` with the real model, in the same Linux x86-64 setup as the image. Recall@10 and the SEMANTIC numbers match the earlier runs; KEYWORD's and HYBRID's MRR and nDCG@10 are slightly lower than BAC-55's first run.
- BAC-56 `validation.md`: the KEYWORD and HYBRID rows now hold the numbers.
- BAC-55 `validation.md`: the re-run and the difference.
- `OVERVIEW.md`: removed the done BAC-55 block and the BAC-41 line; the BAC-54 block says production runs `main` and gives the backup retention, which replaces the "set the backup retention" to-do.

**Backup:** Git history.

## 2026-11-24 — Deployed; manual check M5 passed

**Who:** Habib.

**Why:** M5 needs the code on the deployed service.

**What changed:**
- `main` at `9d38223` deployed with `server/deploy/deploy.sh`: revision `topictrail-api-00003-k8h`, 100 % of traffic. The first run stopped at the migrations because production had been migrated from `habib/bac-54-integration`, where the browse index was `004`; production's `schema_migrations` was corrected first (see the top-level `CHANGELOG.md`).
- After the deploy, the 5 existing items of the test account still had chunks from the older model version, so a semantic search found nothing (R-5, as specified). Running the `topictrail-sweep` Scheduler job re-embedded them.
- **M5 passed.** One `mode=SEMANTIC` search through `https://topictrail.web.app` with a signed-in account: `200` in 544 ms (the first, cold request took 22 s, the model load of Decision 3), 5 results with `score` and `matchedChunk`, `cache-control: private, no-store`. Cloud Logging since the first request: the app's access lines read `GET /v1/items 200` without a query string; the request log kept no `/v1/items` entry, because the `run-requests-with-query` exclusion (BAC-54) drops entries whose URL has a query; the query words appear 0 times. Screenshot: `evidence/M5-deployed-search-logs.png` (titles and snippets left out, since they are the account's own captures).

## 2026-11-24 — Decision 4 settled (`K` = 400); manual checks M1–M4

**Who:** Habib, on Samuel's PR #70.

**Why:** R-22's numbers were in: `K` = 400 finds 0.96 of the float top-10 at 25 000 chunks against 0.92 at 200, for about 8 ms more. The manual checks were still open.

**What changed:**
- `server/app/config.py`: `SEARCH_CANDIDATES` = 400. `requirement.md` R-6 and Decision 4, `validation.md` §4 and §5, `server/README.md` say 400. The 500 ms target missed at 25 000 chunks goes to BAC-76.
- Manual checks, run on 2026-11-24 with Docker Compose from this branch (local KEK, real model in the image, real Firebase sign-in, synthetic items from `tests/fixtures/search_eval/` only). Screenshots of each check's output are in `evidence/` (`M1-semantic-search.png` … `M4-logs-without-query.png`), taken on a fresh run at 07:00 UTC after resetting the local data:
  - **M1 passed.** 10 items uploaded and chunked. `rust borrow checker` → the three Rust items first (0.902, 0.819, 0.817), readable snippets, scores descending. The Danish query `hvordan sparer man penge til et hus` → `Sådan sparer du op til en bolig` first (0.893).
  - **M2 passed.** `mode=HYBRID`, no `mode` and `mode=KEYWORD` → `422` at `query.mode` with the fixed R-2 message; the body doesn't contain the query.
  - **M3 passed.** 500 more items uploaded; 20 searches ran while the job embedded them (273 of 510 items chunked when the searches ended). All `200`; median 346 ms, max 417 ms. About 300 ms of each request is the Firebase token check with `check_revoked` (the `422`s of M2 take as long), not search.
  - **M4 passed.** `docker compose logs api`: the 25 search requests appear as `GET /v1/items 200` / `422` without query strings; no query text, titles or snippets in the 314 log lines since the data was reset.
  - **M5 open:** needs this code deployed (BAC-54); to run after the merge.

## 2026-11-24 — Code brought in line with the reviewed spec

**Who:** Habib, on Samuel's PR #70.

**Why:** The review fixes from PR #64 merged after the code branch last took the spec in. R-9 and R-22 now ask how many items the `K` candidate chunks reach, §2 gained a test for that, and plan step 8 asks for a BAC-41 R-8 note.

**What changed:**
- Merged `main` into the code branch; this changelog, the top-level one and `validation.md` resolved keeping both sides.
- `tests/test_search_pg.py`: `test_k_chunks_can_reach_fewer_items_than_k` (R-6, R-9; the §2 row added in review).
- `validation.md` §4: the "Items reached" column. The bench corpus has one chunk per item, so it equals `K` in every row; a corpus with several chunks per item would show the R-9 effect, and the new test covers it. §4's measurement line names Samuel only. §5 ticks the agreed decisions and the BAC-41 note.
- BAC-41 `requirement.md` R-8: "(for `q`, replaced by BAC-56 R-2)", and a BAC-41 `CHANGELOG.md` line.
- Who line of the BAC-45 changelog entry without "(with Claude Code)".

## 2026-11-24 — Review fixes (PR #64), Decisions 1 and 2 and the R-12 interface agreed

**Who:** Habib, on Samuel's PR #64.

**Why:** Review of the spec. BAC-41 (#56, #57) merged on 2026-11-23, so the "not merged yet" lines were out of date. Step 1 keeps the best `K` chunks, not items, so a search could end below `MAX_RESULTS` without the spec saying so. The fused `HYBRID` list had no length limit. R-2 replaces BAC-41 R-8 for `q`, but only BAC-45's spec was due a note.

**What changed:** `requirement.md`: BAC-41 marked merged; R-9 says a search can return fewer than `MAX_RESULTS` items; R-13 cuts the fused list to `depth`; R-22 also records the distinct items the `K` candidates reach; Decisions 1 and 2 and the R-12 interface marked agreed. `validation.md` definition of done: decisions ticked. `plan.md`: BAC-41 merged, its risk row removed, `items.find_by_ids` is new, step 7 records items reached, step 8 adds a BAC-41 R-8 note. `validation.md`: a test for results ending below `MAX_RESULTS`, an "after BAC-55" test for the `HYBRID` length, an "Items reached" column in §4, the BAC-41 note in the definition of done.

## 2026-11-23 — Code: semantic search, ranker interface and RRF (plan steps 1–8)

**Who:** Samuel. Habib reviews in PR #70.

**Why:** BAC-56 implementation, following `requirement.md` R-1 to R-23 as proposed. The code follows Decisions 1, 2 and the R-12 interface as proposed; Habib agreed them in PR #64 on 2026-11-24.

**What changed:**
- Code started on BAC-41's code branch (PR #57) before it merged on 2026-11-23; with #57 on `main`, the diff is BAC-56 alone.
- `server/app/search/` (`hamming.py`, `rank.py`, `snippet.py`): pure Hamming top-K, cosine, best chunk per item, `fuse_rrf` (k = 60), snippet cut.
- `server/app/services/search_service.py`: `search()` for every mode, the `RANKERS` table (`SEMANTIC` only), `semantic_rank` (two-step search, `K` from `TOPICTRAIL_SEARCH_CANDIDATES`, default 200), `load_model` (lazy, R-20), one cipher per request.
- `server/app/repo/chunks.py` (`bins_for_search`, `embeddings_for`, `texts_for`) and `items.find_by_ids`, all filtered by `user_id`.
- `server/app/api/browse_routes.py`: `q` trimmed (blank → `422` at `query.q`), `KEYWORD`/`HYBRID`/no `mode` → `422` at `query.mode` with the fixed R-2 message, model unavailable → `503 UNAVAILABLE`; results carry `score` (6 decimals) and `matchedChunk`. `browse_cursor.py`: search cursor `s1.` + the offset.
- Tests: `test_search_pure.py`, `test_search_purity.py`, `test_search_pg.py`, `test_search_api.py`, `test_search_model.py` (marked `model`), `test_eval_search.py`; BAC-41's `q` test now checks the R-2 refusal.
- Scripts: `eval_search.py` (R-21) with the labelled set in `tests/fixtures/search_eval/` (115 items, 30 queries, English and Danish), `bench_search.py` (R-22).
- Small differences from `validation.md`: the statement capture for R-15 wraps `psycopg.Connection.execute`; the real-model search test uses its own `no_internet` guard, because `no_network` also blocks the local socket pair the test client needs; the eval smoke run is a pytest (`test_eval_search.py`) so CI runs it.
- `validation.md` §4 filled in with the real-model numbers (SEMANTIC recall@10 0.939, MRR 0.961, nDCG@10 0.882; at 25 000 chunks the two-step search takes 656 ms against 1 155 ms for all floats, with 0.92 of the float top-10 at `K` = 200 and 0.96 at 400, so `K` = 400 is recommended for review); §5 ticks what is done.

## 2026-11-23 — Spec first written

**Who:** Samuel. Habib reviews in the spec pull request; decisions 1 and 2 and the ranker interface (R-12) need his agreement, since they set what BAC-55 plugs into.

**Why:** BAC-45 stores encrypted chunk embeddings, and FR-5 asks for keyword, semantic and combined search compared against each other. Keyword search (BAC-55) hasn't started, so the spec has to say how semantic search ships alone and what `HYBRID` does meanwhile. Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-23; 6 proposed decisions: `KEYWORD` and `HYBRID` answer `422` until BAC-55 while RRF fusion is built now, a search without `mode` is `422` until then, the model loads lazily on the first search (changes BAC-45 R-23), two-step search with `K` = 200 to be settled by measurement, RRF with `k` = 60, no diagram or schema change), `plan.md` (steps 0–8, about 12 h, code stacked on BAC-41), `validation.md` (pure, PostgreSQL, API and privacy tests; manual checks M1–M5; tables for the FR-5 evaluation and the recall/latency measurement).
