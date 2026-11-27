# BAC-55 – Keyword search baseline: validation

How each requirement in `requirement.md` is proven. Unit tests cover tokenising and BM25 with hand-computed scores; PostgreSQL tests cover per-user SQL, filters and the FR-6 scenarios; API tests cover the modes, errors and logs. The FR-5 numbers and latency come from the scripts in §4; the production log check is M4.

## 1. Commands (same as CI)

```sh
cd server
ruff check .
ruff format --check .
pytest                                   # PostgreSQL tests need BAC28_TEST_DATABASE_URL
TOPICTRAIL_MODEL_DIR=… python scripts/eval_search.py
TOPICTRAIL_MODEL_DIR=… python scripts/bench_search.py --mode KEYWORD
TOPICTRAIL_MODEL_DIR=… python scripts/bench_search.py --mode HYBRID
npx @redocly/cli lint docs/design/api/openapi.yaml
```

## 2. Automated tests

### `tests/test_search_keyword.py` (pure)

| Test | Requirement |
|---|---|
| `terms("Café CRÈME, s'il vous plaît!")` → `["cafe", "creme", "il", "vous", "plait"]` (`s` dropped) | R-3 |
| `terms("Århus og Ærø, Straße")` → `["arhus", "og", "ærø", "strasse"]`: `å`→`a`, `æ` and `ø` kept, `ß`→`ss` | R-3 |
| `terms("GPT-4 vs. C++ in 2024")` → `["gpt", "4", "vs", "in", "2024"]`; `"?!"` → `[]`; fullwidth `ＬＬＭ` → `["llm"]` (NFKC) | R-3 |
| Query and item use the same function: an item titled `LLMs` is not matched by `llm` (no stemming, documented limit) | R-3 |
| `bm25` on three hand-built docs matches scores computed by hand to 1e-6 (one-term and two-term query) | R-4 |
| A term in the title outscores the same term in the description of an equal-length item | R-4 |
| A repeated query term (`llm llm`) scores the same as `llm` | R-4 |
| Adding unrelated docs to the candidate list changes IDF and so the scores (statistics are per candidate set) | R-5 |
| Docs with no query term are absent; equal scores order by item id; scores rounded to 6 decimals; at most `depth` returned | R-6 |
| Missing description counts as empty, no error | R-4 |

### `tests/test_search_keyword_pg.py` (PostgreSQL)

| Test | Requirement |
|---|---|
| Two users with the identical title "Rust ownership explained": each user's `KEYWORD` search returns only their own item; user B's extra items don't change user A's scores | R-5, R-13 |
| Items without chunks (no embedding job run) are found by `KEYWORD` | R-2 |
| `from`/`to` and `contentType` exclude items before ranking: a filtered-out item never appears and doesn't change IDF | R-2, R-5 |
| Paging with `limit` 2 over 7 hits returns every hit once in order; last page has `nextCursor` `null` | R-9 |
| **FR-6 known item:** "kubernetes operator tutorial" with `from`/`to` around last week → the one item of that week with that title is first, although an older item has the same words | R-15 |
| **FR-6 single fact:** among 40 items, the one whose description mentions "photosynthesis" is first for `photosynthesis` | R-15 |
| **FR-6 multi-item:** `llm` returns all 6 items labelled LLM (title or description holds `LLM`), and no unrelated item ranks above any of them | R-15 |
| A title that fails to decrypt → `500 INTERNAL`; the log line names operation and field, not the title | R-13 |
| `KEYWORD` with a fake embedder that raises on load still answers (model not touched) | R-12 |

### `tests/test_search_api.py`, `tests/test_browse_query.py`

| Test | Requirement |
|---|---|
| `mode=KEYWORD` → `200`, items with `score`, `matchedChunk` absent | R-1, R-8 |
| `q="?!"` with `mode=KEYWORD` → `200`, `items: []`, `nextCursor` `null` | R-1 |
| `mode=HYBRID` and no `mode` → `200`; an item found by both modes carries the semantic `matchedChunk`; an item found only by keyword has none; at most 100 items | R-10, R-11 |
| BAC-56's `422` tests for `KEYWORD`/`HYBRID`/no `mode` are replaced by the two rows above; `MODE_UNAVAILABLE` no longer exists in the code | R-11 |
| Failing embedder: `HYBRID` and no `mode` → `503 UNAVAILABLE` with BAC-56's fixed message; `KEYWORD` → `200` | R-12 |
| Logs: a search with query `zebrafishxq` over a title containing it, in `KEYWORD` and `HYBRID`: captured app logs (all levels) and the formatted access line contain neither the word nor the title; access line is `GET /v1/items 200` | R-13 |
| Response keeps `Cache-Control: private, no-store` in all three modes | R-8 |

### CI

| Check | Requirement |
|---|---|
| `ruff check`, `ruff format --check`, `pytest` with PostgreSQL, OpenAPI lint, Docker build | R-19 |
| `test_search_purity.py` covers `app/search/keyword.py` (no psycopg, fastapi, network or model imports) | R-18 |

## 3. Manual checks

| # | Check | Expected | Requirement |
|---|---|---|---|
| M1 | Docker Compose, real sign-in, upload the 115 synthetic items of `tests/fixtures/search_eval/items.tsv`; search `borrow checker` with `mode=KEYWORD` **before** the embedding jobs finish | Rust items first, `matchedChunk` absent; `SEMANTIC` at the same moment finds fewer items | R-1, R-2, R-8 |
| M2 | Same, after embedding: `mode=HYBRID` and no `mode` | `200`, items with and without `matchedChunk`; scores descending | R-10, R-11 |
| M3 | Stop the model from loading (unset `TOPICTRAIL_MODEL_DIR`, restart): `HYBRID`, no `mode`, `KEYWORD` | `503`, `503`, `200` | R-12 |
| M4 | **Production** (after deploy): `KEYWORD` and `HYBRID` search for a distinctive word in a test item; then `gcloud logging read 'resource.type="cloud_run_revision" AND "<word>"' --project=topictrail --freshness=1h` and the same for `cloud_run_job` | Both searches `200`; app access lines read `GET /v1/items 200`; no request-log entry for the URL (exclusion `run-requests-with-query`); both `gcloud` reads return nothing | R-17 |
| M5 | Must **not** happen: a search for a word that is only in another account's items | `200`, no items | R-13 |

## 4. Measurements

To be filled in step 6. Machine, Python, numpy and PostgreSQL versions, local KEK, model version as in BAC-56 §4.

### FR-5 evaluation (`scripts/eval_search.py`)

115 items, 30 queries, every item embedded, `K` = 400, limit 10.

| Mode | recall@10 | MRR | nDCG@10 | Date, model version |
|---|---|---|---|---|
| KEYWORD | | | | |
| SEMANTIC | | | | |
| HYBRID | | | | |

### Latency (`scripts/bench_search.py --mode …`)

Synthetic items with descriptions (seeded lengths, median 600, max 5 000 characters), the 30 eval queries, limit 25, medians.

| Items | Mode | Fetch + decrypt ms | Tokenise + rank ms | Total ms |
|---|---|---|---|---|
| 1 000 | KEYWORD | | | |
| 5 000 | KEYWORD | | | |
| 25 000 | KEYWORD | | | |
| 1 000 | HYBRID | | | |
| 5 000 | HYBRID | | | |
| 25 000 | HYBRID | | | |

Size limit for Decision 1 (largest archive with `KEYWORD` median under 500 ms): _to fill_.

## 5. Definition of done

- [ ] Decisions in `requirement.md` §6 agreed (Samuel, in the spec PR)
- [ ] §2 tests written and green in CI
- [ ] §4 filled in; size limit written into Decision 1
- [ ] M1–M3 and M5 run and recorded in `CHANGELOG.md`
- [ ] M4 run in production after deploy and recorded
- [ ] `openapi.yaml`, BAC-56 and BAC-60 spec notes, server README updated
- [ ] Feature and top-level `CHANGELOG.md` entries
