# BAC-55 – Keyword search baseline: plan

Requirements: `requirement.md` (R-1 … R-19). Proof: `validation.md`.
Estimate: about 9 h (Linear: 6 points). The code goes on a branch from `main` after the spec PR is agreed. Each step ends with `ruff check`, `ruff format --check` and `pytest` green.

## 1. Target layout

```
server/
  app/
    search/keyword.py                 # R-3, R-4, R-5, R-6: terms(), bm25() (pure, new)
    repo/items.py                     # R-2, R-13: texts_for_search() (new)
    services/search_service.py        # R-7, R-10, R-11: keyword_rank, RANKERS gets KEYWORD + HYBRID
    api/browse_routes.py              # R-11, R-12: R-2's 422 removed, comment updated
  scripts/
    eval_search.py                    # R-14: no change expected; KEYWORD and HYBRID now run
    bench_search.py                   # R-16: --mode KEYWORD/HYBRID, items with descriptions
  tests/
    test_search_keyword.py            # R-3 … R-6 (pure, new)
    test_search_keyword_pg.py         # R-2, R-7, R-9, R-13, R-15 (PostgreSQL, new)
    test_search_api.py                # R-1, R-10 … R-13: 422 tests replaced
    test_browse_query.py              # R-11: 422 tests replaced
  README.md                           # modes and the size limit
docs/design/api/openapi.yaml          # R-11: mode description; matchedChunk for KEYWORD
docs/specs/BAC-56-semantic-hybrid-search/requirement.md   # note: R-2 withdrawn by BAC-55 R-11
docs/specs/BAC-60-dashboard-search/requirement.md         # note: KEYWORD and HYBRID available
```

## 2. Steps

### Step 0 – Agree the spec (0.5 h)
Samuel reviews the spec PR, especially Decisions 1 and 5 and R-10 to R-12 (they change what BAC-56 ships). Record the answers in `requirement.md` §6 and `CHANGELOG.md`.

### Step 1 – Terms and BM25, test first (2 h) — R-3 to R-6, R-18
- `keyword.terms(text) -> list[str]`: NFKC, casefold, NFD, drop `Mn`, NFC, split on non-alphanumerics, drop one-letter non-digit terms.
- `keyword.Doc(item_id, title_terms, description_terms)`; `keyword.bm25(query_terms, docs, k1=1.2, b=0.75, title_weight=2) -> list[RankedItem]`: unique query terms; `df` and average length over `docs`; IDF `ln(1 + (N − df + 0.5) / (df + 0.5))` (non-negative variant); score 0 dropped; rounded to 6 decimals; ordered with `rank.ordered`.
- Unit tests with hand-computed scores (validation §2). Purity: `test_search_purity.py` already scans `app/search/`.

### Step 2 – Repository read, test first against PostgreSQL (1 h) — R-2, R-13
- `items.texts_for_search(conn, user_id, *, start, end, content_type) -> list[(id, title, description)]`: one `SELECT id, title, description FROM content_items WHERE user_id = %s` plus BAC-41's `captured_at` and `content_type` conditions (reuse its WHERE builder from `list_page` so the filters can't drift).
- Tests: two users with identical titles; filters exclude before ranking; items without chunks are included.

### Step 3 – `keyword_rank`, HYBRID, mode table (1.5 h) — R-7 to R-12
- `keyword_rank(ctx)`: `terms(ctx.q)`; empty → `[]` without touching the database; fetch, decrypt title and description with AD `(user, "content_items", id, field)` (BAC-41's `_open` rules, decrypt failure → content-free log + `500`), `bm25`, cut to `ctx.depth`. Record `fetch_decrypt_ms` and `rank_ms` in `ctx.timings` for the bench.
- `hybrid_rank(ctx) = fuse_rrf([keyword_rank(ctx), semantic_rank(ctx)])[: ctx.depth]`.
- `RANKERS = {"KEYWORD": keyword_rank, "SEMANTIC": semantic_rank, "HYBRID": hybrid_rank}`; remove `MODE_UNAVAILABLE` and the unreachable branch in `search()` (keep a defensive `422` for an unknown mode only if `Mode` validation could ever let one through; it can't, so drop it).
- `browse_routes.py`: update the `mode` comment; nothing else changes (default `HYBRID` now works).

### Step 4 – API tests and contract (1 h) — R-1, R-8, R-11, R-12, R-13
- Replace BAC-56's `422` tests for `KEYWORD`/`HYBRID`/no `mode` with `200` tests; add `503` for `HYBRID` and no `mode` with a failing embedder, and `KEYWORD` `200` with the same failing embedder (it never calls it).
- Log test as BAC-56 R-16: a recognisable query and title, captured app logs and formatted access line contain neither, for `KEYWORD` and `HYBRID`.
- `openapi.yaml`: `mode` description says all three work; `matchedChunk` absent for keyword-only hits; `503` also for `HYBRID`. `npx @redocly/cli lint` green.

### Step 5 – FR-6 archive tests (1 h) — R-15
- `test_search_keyword_pg.py`: about 40 synthetic items over three weeks (English and Danish), built in the test, no fixtures from captures. Three tests named after the scenarios (validation §2).

### Step 6 – Evaluation and latency (1.5 h) — R-14, R-16
- `eval_search.py` with the real model: KEYWORD, SEMANTIC, HYBRID rows (it already loops over `MODES`; check "not available" now never prints).
- `bench_search.py --mode KEYWORD|HYBRID`: items with synthetic descriptions (lengths drawn from a seeded distribution, median 600, max 5 000 characters), sizes 1 000, 5 000, 25 000; median of the 30 eval queries; split fetch + decrypt / tokenise + rank / total. Fill `validation.md` §4 and write the size limit into Decision 1.

### Step 7 – Documents (0.5 h) — R-11
- Notes in BAC-56 `requirement.md` R-2 ("withdrawn by BAC-55 R-11") and its out-of-scope row; BAC-60 `requirement.md` §4 row ("KEYWORD and HYBRID available since BAC-55"); feature changelogs of BAC-56 and BAC-60 get one line each.
- `server/README.md`: the three modes and the measured size limit. Top-level `CHANGELOG.md`; `OVERVIEW.md` if a to-do changes.

### Step 8 – Deploy and production log check (0.5 h) — R-17
- After merge, deploy with `server/deploy/deploy.sh`; run one `KEYWORD` and one `HYBRID` search from the dashboard's network or `curl` with a fresh token for a word that exists in a test item; run the `gcloud logging read` from R-17 plus the same filter on `resource.type="cloud_run_job"`. Record the revision and results in `CHANGELOG.md` (validation M4).

## 3. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Decryption dominates at 5 000+ items (≈ 25 µs per ciphertext, two per item) | `KEYWORD` and `HYBRID` slower than the 500 ms target for large archives | Measure in step 6; the limit goes into Decision 1; BAC-76's cache covers both modes |
| `HYBRID` pays both costs (≈ semantic + keyword) | Default mode is the slowest | Recorded in §4; dashboard keeps `SEMANTIC` until BAC-60's follow-up decides the default |
| No stemming hurts recall on word forms | KEYWORD looks worse than it would with a stemmer | Recorded as a known limit in R-3; the FR-5 evaluation shows how much |
| Removing R-2's `422` changes BAC-56 behaviour | A caller relying on the `422` breaks | Only the dashboard calls search and it sends `mode=SEMANTIC`; notes in BAC-56 and BAC-60 specs |
