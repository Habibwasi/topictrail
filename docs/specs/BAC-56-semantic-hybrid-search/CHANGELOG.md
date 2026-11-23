# BAC-56 – Semantic and hybrid search: change log

## 2026-11-23 — Code: semantic search, ranker interface and RRF (plan steps 1–8)

**Who:** Samuel (with Claude Code). Habib reviews in the code pull request (stacked on the spec PR #64).

**Why:** BAC-56 implementation, following `requirement.md` R-1 to R-23 as proposed. Decisions 1, 2 and the R-12 interface are still waiting for Habib's agreement in PR #64; the code follows the proposals, so changing them later means changing the mode table and the R-2 check only.

**What changed:**
- Code stacks on BAC-41's code branch (PR #57, merged into this branch because it isn't on `main` yet; the plan said to start after it merges). Once #57 merges, this pull request's diff shrinks to BAC-56 alone.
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
