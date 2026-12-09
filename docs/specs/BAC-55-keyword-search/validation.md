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
| Query and item go through the same `terms`: an item titled `Café` is matched by the query `cafe`, an item titled `cafe` by the query `CAFÉ` | R-3 |
| No stemming (documented limit): an item titled `LLMs` is not matched by the query `llm` | R-3 |
| `make_doc` keeps no text: the returned `Doc` holds only `item_id`, the counts of the query terms (`2·tf_title + tf_description`) and the weighted length; terms not in the query are absent | R-4, R-20 |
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
| **FR-6 multi-item:** `llm models` returns all 6 items labelled LLM (5 with `LLM` in the title, 1 with it only in the description); about 10 distractors share only "models" (in their description) with the query, and none ranks above any LLM item | R-15 |
| Field weights: an item with `LLM` in the title ranks above an otherwise equal item with `LLM` only in the description | R-4, R-15 |
| A title that fails to decrypt → `500 INTERNAL`; the log line names operation and field, not the title | R-13 |
| `KEYWORD` with a fake embedder that raises on load still answers (model not touched) | R-12 |
| Cap (`KEYWORD_MAX_CANDIDATES` patched) below the candidate count: `KEYWORD` and `HYBRID` → `422` with the fixed message (no count, term or title in the body or logs) and `texts_for_search` is not called; a `from`/`to` filter under the cap → `200`; a cap equal to the count → `200` (the cap is inclusive) | R-20 |
| Items stored between the count and the reads (count patched to the cap) → no more than the cap are decrypted and ranked | R-20 |
| `count_for_search` and `texts_for_search` return only the caller's items, apply the filters, and `texts_for_search` yields batches of at most 500 that together cover every item once | R-2, R-13, R-20 |

### API tests: `tests/test_search_keyword_pg.py` (PostgreSQL), `tests/test_search_api.py`, `tests/test_browse_query.py`

| Test | Requirement |
|---|---|
| `mode=KEYWORD` → `200`, items with `score`, `matchedChunk` absent | R-1, R-8 |
| `q="?!"` with `mode=KEYWORD` → `200`, `items: []`, `nextCursor` `null` | R-1 |
| `mode=HYBRID` and no `mode` → `200`; an item found by both modes carries the semantic `matchedChunk`; an item found only by keyword has none; at most 100 items | R-10, R-11 |
| BAC-56's `422` tests for `KEYWORD`/`HYBRID`/no `mode` are replaced by the two rows above; `MODE_UNAVAILABLE` no longer exists in the code | R-11 |
| Failing embedder: `HYBRID` and no `mode` → `503 UNAVAILABLE` with BAC-56's fixed message; `KEYWORD` → `200` | R-12 |
| `HYBRID` with a failing embedder never reads item text: spies on `items.count_for_search` and `items.texts_for_search` are not called | R-10 |
| `HYBRID` embeds the query once (a counting fake embedder sees one `embed_query` call) | R-10 |
| Over the cap, `HYBRID` → `422` with the fixed message; over the cap with a failing embedder → `503` (model check first) | R-20, R-10 |
| Logs: a search with query `zebrafishxq` over a title containing it, in `KEYWORD` and `HYBRID`: captured app logs (all levels) and the formatted access line contain neither the word nor the title; access line is `GET /v1/items 200` | R-13 |
| Response keeps `Cache-Control: private, no-store` in all three modes | R-8 |
| `openapi.yaml` states the `HYBRID` paging caveat and the cap `422` (read in review; the OpenAPI lint in CI checks the syntax) | R-9, R-20 |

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
| M6 | **Cloud Run memory** (after deploy, with a test account holding about the cap's number of items): run 4 concurrent `KEYWORD` and `HYBRID` searches (`curl`, fresh token) and read the revision's memory utilisation metric in Cloud Monitoring for that window; also note its idle value with the model loaded | Peak stays under 1.5 GiB of the 2 GiB; if not, lower `KEYWORD_MAX_CANDIDATES` | R-20 |
| M5 | Must **not** happen: a search for a word that is only in another account's items | `200`, no items | R-13 |

## 4. Measurements

Measured 2026-11-28 by Habib on a Windows 11 laptop (Intel Core i7-10850H, 6 cores / 12 threads, 32 GB), Python 3.14.7, numpy 2.5.4, onnxruntime 1.32.0, psycopg 3.3.8, PostgreSQL 16.16 in Docker on the same machine, local KEK. Model version `614241f622f5|centre-1|chunker-2`. Not the CI Python (3.12) and not a Cloud Run CPU; compare the rows with each other first.

### FR-5 evaluation (`scripts/eval_search.py`)

115 items, 30 queries, every item embedded, `K` = 400, limit 10.

| Mode | recall@10 | MRR | nDCG@10 | Date, model version |
|---|---|---|---|---|
| KEYWORD | 0.583 | 0.703 | 0.562 | 2026-11-28, `614241f622f5\|centre-1\|chunker-2` |
| SEMANTIC | 0.939 | 0.961 | 0.882 | 2026-11-28, same (equal to BAC-56 §4) |
| HYBRID | 0.794 | 0.844 | 0.729 | 2026-11-28, same |

What the numbers say: on this set, semantic search wins and equal-weight RRF pulls `HYBRID` below `SEMANTIC`. The set was written for BAC-56 to test meaning (paraphrases, Danish queries for English items and the reverse), which keyword search can't match without shared words, so it favours semantic by design; it says little about known-item queries with exact title words (FR-6 known item), where keyword is strong (§2). FR-5 asks for the comparison, not a winner; the default stays `HYBRID` as the contract says, and a weighted fusion or a keyword-heavy query set is follow-up material for the report.

Re-run 2026-12-04 by Samuel on main `fcc5320`, in a `python:3.12-slim` Linux x86-64 container with the image's `requirements.lock`, PostgreSQL 16 in Docker, model version `614241f622f5|centre-1|chunker-2`, `K` = 400:

| Mode | recall@10 | MRR | nDCG@10 |
|---|---|---|---|
| KEYWORD | 0.583 | 0.698 | 0.559 |
| SEMANTIC | 0.939 | 0.961 | 0.882 |
| HYBRID | 0.794 | 0.828 | 0.721 |

Recall@10 and every SEMANTIC number are the same. KEYWORD's and HYBRID's MRR and nDCG@10 are slightly lower (MRR 0.005 and 0.016), so some target items moved down a rank or two while staying in the top 10. The run differs from the first in the code (the review fixes merged after it, such as cb349d8) and in the platform (Linux and Python 3.12 instead of Windows and Python 3.14). The cause wasn't traced. The conclusion above holds either way. These are the numbers for the code that is deployed.

### Latency (`scripts/bench_search.py --mode …`)

Synthetic items with descriptions (seeded lengths, median 600, max 5 000 characters), the 30 eval queries, limit 25, medians. Total is `SearchService.search`, including the page's `_hits` decryption, without HTTP and JSON. For `HYBRID` the extra columns are the embed, Hamming and cosine steps (as in BAC-56 §4); `n/a` for `KEYWORD`.

| Items | Mode | Fetch + decrypt + tokenise ms | Rank ms | Embed ms | Hamming ms | Cosine ms | Total ms | RSS increase MiB |
|---|---|---|---|---|---|---|---|---|
| 1 000 | KEYWORD | 161.5 | 1.0 | n/a | n/a | n/a | 165.5 | 3 |
| 2 000 | KEYWORD | 336.1 | 2.2 | n/a | n/a | n/a | 341.2 | 9 |
| 2 500 | KEYWORD | 570.1 | 3.4 | n/a | n/a | n/a | 576.8 | 9 |
| 3 000 | KEYWORD | 653.0 | 4.1 | n/a | n/a | n/a | 660.1 | 9 |
| 5 000 | KEYWORD | 1 038.3 | 7.6 | n/a | n/a | n/a | 1 048.8 | 13 |
| 25 000 | KEYWORD | 4 465.5 | 36.6 | n/a | n/a | n/a | 4 501.0 | 33 |
| 1 000 (2 300 chunks) | HYBRID | 254.3 | 1.4 | 7.3 | 72.6 | 36.6 | 381.1 | 13 |
| 2 000 (4 642 chunks) | HYBRID | 370.4 | 2.7 | 6.2 | 117.1 | 31.5 | 544.4 | 18 |
| 5 000 (11 390 chunks) | HYBRID | 985.4 | 5.9 | 6.3 | 331.7 | 31.6 | 1 393.2 | 34 |
| 25 000 | HYBRID | not run | | | | | | |

Baseline RSS before the searches: about 1.1 GiB for the KEYWORD runs (model loaded, corpus built), about 3.5 GiB for the HYBRID runs, because embedding the corpus in the same process grows the ONNX arena first. Neither is the deployed app's idle RSS; M6 reads that on Cloud Run.

The 2 000, 2 500 and 3 000 KEYWORD rows were added to find the limit between 1 000 and 5 000. HYBRID was run at 1 000, 2 000 (the cap) and 5 000 instead of 25 000: above the cap both modes answer the R-20 `422`, so a 25 000-item HYBRID row would time a request the service refuses, and embedding about 57 000 real chunks on this CPU takes hours. The bench can still produce it (`--mode HYBRID --sizes 25000`).

What the numbers say:
- **Latency sets the cap, not memory.** KEYWORD costs about 0.17–0.21 ms per item, mostly reading, decrypting (two ciphertexts per item) and tokenising, so the 500 ms median is crossed between 2 000 (341 ms) and 2 500 items (577 ms). Ranking itself is under 40 ms even at 25 000. Memory stays small because only term counts are kept: at most 33 MiB more with 4 concurrent searches at 25 000 items, far under the 1.5 GiB bound.
- **HYBRID at the cap is 544 ms**, over the 500 ms target (which R-16 sets for KEYWORD): its keyword half plus the Hamming scan of about 4 600 chunks. The keyword half was slower here than in the KEYWORD runs (254 vs 166 ms at 1 000), probably because the ONNX threads of the corpus build were still busy; the KEYWORD rows are the cleaner figure.
- **Where the time goes:** `_fold` was 3.4× faster after an ASCII fast path and a cached `translate` table (step 6); what is left is the regex split and the per-row decryption. A per-user cache of decrypted search data (BAC-76) would help both modes; a faster tokeniser could raise the cap somewhat.

Latency uses one search at a time (`limit` 25, 30 queries, medians); the bench raises `KEYWORD_MAX_CANDIDATES` above the largest size so no row is a `422`. RSS increase is the peak of the process's current RSS (sampled every 10 ms) during 4 concurrent searches of that mode on 4 connections, minus the RSS just before them (model loaded, corpus built); it is not `ru_maxrss`, which would include the corpus build. Each size runs in its own process. `HYBRID` rows use `K` = 400, and the existing `--ks` sweep stays available for the semantic half. Real embeddings at every size, so the HYBRID rows include a real semantic half.

Laptop figures approximate Cloud Run only; M6 repeats the memory check there.

Size limit for Decision 1 (largest archive with `KEYWORD` median under 500 ms and idle RSS + increase under 1.5 GiB): **2 000 items** on this laptop (341 ms; 2 500 items take 577 ms; the memory increase is 9 MiB). It is `KEYWORD_MAX_CANDIDATES` = 2 000 (R-20). M6 checks the memory side on Cloud Run; if Cloud Run's CPU is slower, the latency side may call for a lower value there.

## 5. Definition of done

- [x] Decisions in `requirement.md` §6 agreed (Samuel approved spec PR #93, 2026-11-28)
- [ ] §2 tests written and green in CI (written and green locally, 2026-11-28; CI on the code PR)
- [x] §4 filled in (latency and RSS increase); size limit written into Decision 1 and set as `KEYWORD_MAX_CANDIDATES` (2 000)
- [ ] M1–M3 and M5 run and recorded in `CHANGELOG.md`
- [ ] M4 and M6 run in production after deploy and recorded
- [x] `openapi.yaml`, BAC-56 and BAC-60 spec notes, server README updated
- [x] Feature and top-level `CHANGELOG.md` entries
