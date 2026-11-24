# BAC-56 – Semantic and hybrid search: validation

How each requirement in `requirement.md` is proven. Automated tests cover the pure ranking functions, the per-user SQL, the search path with a fake embedder, the API rules and the logs. Recall, latency and the FR-5 numbers come from the real model in the scripts of §4.

## 1. Commands (same as CI)

```sh
cd server
ruff check .
ruff format --check .
pytest                                   # PostgreSQL tests need BAC28_TEST_DATABASE_URL
TOPICTRAIL_MODEL_DIR=… pytest -m model   # real-model tests, on demand
TOPICTRAIL_MODEL_DIR=… python scripts/eval_search.py
TOPICTRAIL_MODEL_DIR=… python scripts/bench_search.py
```

## 2. Automated tests

### `tests/test_search_pure.py`

| Test | Requirement |
|---|---|
| `hamming.top_k`: query bits equal to row 3's bits put row 3 first; distances match a slow reference on random 48-byte values; equal distances order by chunk id; `k` larger than the rows returns all | R-6 |
| `best_per_item`: three chunks of item A (0.4, 0.9, 0.1) and one of B (0.8) give A (0.9, its chunk) then B; equal scores order by item id | R-7 |
| `fuse_rrf([[A, B, C], [C, A]], k=60)`: A = 1/61 + 1/62, C = 1/63 + 1/61, B = 1/62; order A, C, B; matched chunk of A taken from the list that has one | R-13 |
| `fuse_rrf` with one empty list equals the other list's order | R-13 |
| `snippet.cut`: 120-char text unchanged; 400-char text cut at the last space before 300, ends with "…", length ≤ 300; a 350-char single word is cut hard at 299 + "…" | R-7 |

### `tests/test_search_purity.py`

| Test | Requirement |
|---|---|
| `app/search/*` imports none of psycopg, fastapi, onnxruntime, tokenizers, socket, urllib, httpx | R-20 |
| Only `app/embedding/model.py` imports `onnxruntime` or `tokenizers` (BAC-45 test still passes) | R-18, R-20 |

### `tests/test_search_pg.py` (PostgreSQL, fake embedder, local KEK)

| Test | Requirement |
|---|---|
| Users A and B each store "Rust ownership explained" plus other items; A's search returns only A's item ids, and the SQL log of the request (`psycopg` statement capture) shows `user_id` in every statement | R-15 |
| A chunk stored with an older `embedding_model_version` is not scanned; an item with only such chunks is absent from results and present in list mode | R-5 |
| Item with no chunks and an item marked in `embedding_skipped_version`: absent from results | R-5 |
| `from`/`to` and `contentType` exclude items before the scan: with `K` = 2 and two excluded items that would rank first, the two best allowed items still appear | R-3, R-6 |
| The fake embedder returns the stored vector of item X's description chunk as the query vector: X ranks first, `matchedChunk` = that chunk's position and `DESCRIPTION`, `score` = 1.0 | R-6, R-7 |
| `embed_query` called once, with the trimmed `q`; the query bits use the embedder's centre | R-4 |
| Chunk text decrypted only for items on the page (counting cipher wrapper: text decryptions = page size) | R-7 |
| The cipher is opened once per request (counting `open_user`) | R-17 |
| `MAX_RESULTS` = 5 with 8 chunked items and `limit=3`: page 1 has 3 items, page 2 has 2 and `nextCursor` `null` | R-9 |
| Paging: `limit=2` over 5 results returns each once in R-7 order | R-9 |
| `K` = 4, items A and B each with two chunks nearer the query than any other chunk: results are A and B only, `nextCursor` `null` | R-6, R-9 |
| A tampered chunk ciphertext → `500 INTERNAL`, log has error type and route only | R-19 |

### `tests/test_search_api.py`

| Test | Requirement |
|---|---|
| `?q=rust&mode=SEMANTIC` → `200`, items have `score` and `matchedChunk`, no `description` | R-1, R-7 |
| `?q=%20%20` → `422`; 501-char `q` → `422` | R-1 |
| `?q=rust&mode=KEYWORD`, `&mode=HYBRID` and no `mode` → `422` with the fixed message, body doesn't contain `rust` *(until BAC-55)* | R-2 |
| `?q=rust` without `mode` → `200` with fused results; `mode=KEYWORD` → `200` without `matchedChunk` *(after BAC-55, replaces the row above)* | R-11, R-13 |
| `HYBRID` with disjoint keyword and semantic lists of `MAX_RESULTS` items each holds `MAX_RESULTS` items in total *(after BAC-55)* | R-13 |
| List cursor with `q`, search cursor without `q`, garbage cursor → `422` | R-9 |
| Decoded search cursor contains only the prefix and an integer | R-10 |
| Embedder raises `ModelUnavailableError` → `503 UNAVAILABLE`, fixed message; list mode on the same app → `200` | R-19 |
| `Cache-Control: private, no-store` on a search response | R-19 |
| `/health` and a list request never load the model (counting loader stays at 0); the first search loads it once | R-20 |

### Privacy (`tests/test_search_api.py`, autouse log fixture)

| Test | Requirement |
|---|---|
| Search for `"zebra-quokka-7731"`: no captured log record (any level, any logger) and no `AccessFormatter` output contains it, nor the stored titles | R-16 |
| Embedder fails with the query in its exception message: response body and logs contain neither the query nor the user id | R-16 |
| After a search, no table in the database contains the query (scan of all text and bytea columns for the UTF-8 bytes) | R-16 |

### `tests/test_search_model.py` (marked `model`)

| Test | Requirement |
|---|---|
| Real model, `no_network` fixture: a search for "rust ownership" ranks "Rust ownership explained" above "Banana bread recipe" | R-4, R-18 |
| Query bits from the real model equal `binarize(embed_query(q), centre)` | R-4 |

## 3. Manual checks (Docker Compose, local KEK, synthetic data)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | `docker compose up --build`, migrate, upload 10 synthetic items, wait for their chunks, then `curl` `GET /v1/items?q=…&mode=SEMANTIC` with a dev token | Relevant items first, `matchedChunk` snippets readable, `score` descending | R-1, R-7 |
| M2 | Same `q` with `mode=HYBRID` and without `mode` | `422` with the fixed message | R-2 |
| M3 | Run 20 searches while the sweep re-embeds 500 items | Searches still answer; record latency | R-20, plan risks |
| M4 | `docker compose logs api` after M1–M3 | Access lines `GET /v1/items 200` without query strings; no query text, titles or snippets | R-16 |
| M5 | On the deployed service (BAC-54), one search from the dashboard's network panel with `mode=SEMANTIC` | `200`; Cloud Logging shows no query string | R-16, R-18 |

## 4. Measurements

To fill in during plan steps 6 and 7.

### FR-5 evaluation (`scripts/eval_search.py`)

| Mode | recall@10 | MRR | nDCG@10 | Date, model version |
|---|---|---|---|---|
| SEMANTIC | | | | |
| KEYWORD | not available (BAC-55) | | | |
| HYBRID | not available (BAC-55) | | | |

### Two-step recall and latency (`scripts/bench_search.py`)

| Chunks | K | Float top-10 found | Items reached | Hamming ms | Cosine ms | Total ms |
|---|---|---|---|---|---|---|
| 1 000 / 5 000 / 25 000 | 50 / 100 / 200 / 400 | | | | | |
| same | all floats, no Hamming | 1.00 | all | – | | |

Machine, Python and onnxruntime versions, and the corpus seed go with the table.

## 5. Definition of done

- [x] Decisions in `requirement.md` agreed (Habib for 1, 2 and the R-12 interface, 2026-11-24)
- [ ] All automated tests in §2 written and passing (rows marked "after BAC-55" excepted)
- [ ] Manual checks M1–M5 run and recorded in `CHANGELOG.md`
- [ ] §4 filled in; Decision 4's `K` settled
- [ ] `openapi.yaml`, BAC-45 R-23 note, BAC-41 R-8 note, `server/README.md`, `OVERVIEW.md` updated
- [ ] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
