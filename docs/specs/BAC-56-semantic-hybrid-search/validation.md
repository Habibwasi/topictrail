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
| `?q=rust&mode=KEYWORD`, `&mode=HYBRID` and no `mode` → `422` with the fixed message, body doesn't contain `rust` *(until BAC-55; removed in BAC-55)* | R-2 |
| `?q=rust` without `mode` → `200` with fused results; `mode=KEYWORD` → `200` without `matchedChunk` *(after BAC-55, replaces the row above; `test_hybrid_and_default_fuse_keyword_and_semantic` and `test_keyword_search_ranks_items_without_chunks` in BAC-55's `test_search_keyword_pg.py`)* | R-11, R-13 |
| `HYBRID` with disjoint keyword and semantic lists of `MAX_RESULTS` items each holds `MAX_RESULTS` items in total *(after BAC-55; `test_hybrid_of_disjoint_full_lists_holds_max_results`)* | R-13 |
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

Measured 2026-11-23 by Samuel on a MacBook (Apple silicon) running the x86-64 Python build under Rosetta, Python 3.12.0, onnxruntime 1.23.2, numpy 2.5.5, PostgreSQL 16.4 on the same machine, local KEK. Model version `614241f622f5|centre-1|chunker-2`. Rosetta makes these timings slower than native or Cloud Run CPUs; compare the rows with each other, not with the 500 ms target alone.

### FR-5 evaluation (`scripts/eval_search.py`)

115 items, 30 queries (`tests/fixtures/search_eval/`), `K` = 200, limit 10.

| Mode | recall@10 | MRR | nDCG@10 | Date, model version |
|---|---|---|---|---|
| SEMANTIC | 0.939 | 0.961 | 0.882 | 2026-11-23, `614241f622f5\|centre-1\|chunker-2` |
| KEYWORD | 0.583 | 0.698 | 0.559 | 2026-12-04, same; `K` = 400 (BAC-55) |
| HYBRID | 0.794 | 0.828 | 0.721 | 2026-12-04, same; `K` = 400 (BAC-55) |

The KEYWORD and HYBRID rows were measured 2026-12-04 by Samuel on main `fcc5320`, in a `python:3.12-slim` Linux x86-64 container with the image's `requirements.lock`, PostgreSQL 16 in Docker. SEMANTIC gave the same three numbers in that run. BAC-55 `validation.md` has the first measurement and what the numbers say.

### Two-step recall and latency (`scripts/bench_search.py`)

One-chunk synthetic items built from the labelled set's vocabulary (shuffled titles and descriptions plus random words, corpus seed 56), the 30 eval queries, limit 10. "Float top-10 found" is the mean share of the full-float top-10 items that the two-step search also returned; "worst" is the lowest share over the queries. Times are medians over the queries; "total" is the whole `SearchService.search` call (query embedding, both steps, item and snippet decryption for the page). "Items reached" is the number of distinct items the `K` candidate chunks belong to (R-9, R-22); every bench item has one chunk, so it equals `K` here. `test_k_chunks_can_reach_fewer_items_than_k` covers items with several chunks.

| Chunks | K | Float top-10 found | Worst | Items reached | Hamming ms | Cosine ms | Total ms |
|---|---|---|---|---|---|---|---|
| 1 000 | 50 | 0.913 | 0.50 | 50 | 23.9 | 2.9 | 34.1 |
| 1 000 | 100 | 0.960 | 0.60 | 100 | 24.1 | 4.8 | 36.5 |
| 1 000 | 200 | 0.987 | 0.80 | 200 | 24.0 | 8.3 | 40.0 |
| 1 000 | 400 | 1.000 | 1.00 | 400 | 24.2 | 15.6 | 48.2 |
| 1 000 | all floats, no Hamming | 1.00 | 1.00 | all (= chunks) | – | 36.9 | 51.9 |
| 5 000 | 50 | 0.887 | 0.10 | 50 | 115.9 | 2.9 | 127.5 |
| 5 000 | 100 | 0.927 | 0.30 | 100 | 118.1 | 4.9 | 131.8 |
| 5 000 | 200 | 0.943 | 0.30 | 200 | 115.4 | 8.7 | 132.8 |
| 5 000 | 400 | 0.977 | 0.50 | 400 | 115.1 | 16.1 | 140.2 |
| 5 000 | all floats, no Hamming | 1.00 | 1.00 | all (= chunks) | – | 188.4 | 225.4 |
| 25 000 | 50 | 0.720 | 0.10 | 50 | 628.7 | 3.0 | 647.0 |
| 25 000 | 100 | 0.850 | 0.10 | 100 | 628.7 | 5.1 | 649.2 |
| 25 000 | 200 | 0.923 | 0.20 | 200 | 629.5 | 9.0 | 655.8 |
| 25 000 | 400 | 0.960 | 0.30 | 400 | 631.8 | 16.7 | 664.7 |
| 25 000 | all floats, no Hamming | 1.00 | 1.00 | all (= chunks) | – | 990.5 | 1155.4 |

What the numbers say (Decision 4, agreed by Habib 2026-11-24: `K` = 400):
- **Keep the Hamming step.** At 25 000 chunks the two-step search with `K` = 400 takes 665 ms against 1 155 ms for decrypting every float embedding; at 1 000 chunks the two are close (48 vs 52 ms).
- **The Hamming step is almost all of the time** (about 25 µs per chunk: fetching and decrypting each 48-byte copy), and it doesn't depend on `K`. Raising `K` from 200 to 400 costs about 8 ms and lifts recall at 25 000 chunks from 0.92 to 0.96. So `K` = 400 is the default (`TOPICTRAIL_SEARCH_CANDIDATES`).
- **The 500 ms target (plan, risks) is missed at 25 000 chunks** on this machine. Per-row decryption is the cost, as `requirement.md` §2 point 4 expected. BAC-76 weighs a short per-user cache of decrypted bits against one encrypted blob of bits per user (a schema change).
- The worst-query shares are low because the synthetic corpus is made of shuffled near-duplicates, so many chunks tie near the 10th place; the means are the useful figure. A self-test on our own captures (plan risks) should confirm them.

## 5. Definition of done

- [x] Decisions in `requirement.md` agreed (Habib for 1, 2 and the R-12 interface, 2026-11-24)
- [x] All automated tests in §2 written and passing (rows marked "after BAC-55" excepted)
- [x] Manual checks M1–M5 run and recorded in `CHANGELOG.md` (all passed 2026-11-24, screenshots in `evidence/`)
- [x] §4 filled in; Decision 4's `K` settled (`K` = 400, agreed 2026-11-24)
- [x] `openapi.yaml`, BAC-45 R-23 note, BAC-41 R-8 note, `server/README.md`, `OVERVIEW.md` updated
- [x] Feature and top-level `CHANGELOG.md` entries written
- [x] CI green
