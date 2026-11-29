# BAC-56 – Semantic and hybrid search: requirements

Builds on: BAC-45 (chunks, embeddings, `embed_query`, merged), BAC-29 (encryption module, merged), BAC-54 (access log without query strings, merged).
Stacks on: BAC-41 (`GET /v1/items`, `SearchService`, `browse_routes.py`, the cursor; PRs #56/#57, merged 2026-11-23). The code for this issue builds on it.
Runs alongside: BAC-55 (keyword search, Habib, not started). Decisions 1 and 2 say how semantic search ships without it.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

`GET /v1/items?q=…&mode=SEMANTIC` returns the caller's items ranked by meaning, using the encrypted chunk embeddings from BAC-45 and the two-step search the design decided (Hamming scan over the 1-bit copies, then exact cosine over the best candidates). Each result says which chunk matched. The fusion that `HYBRID` needs is built and tested now, so `HYBRID` only has to be switched on when BAC-55 delivers keyword ranking. The three modes return results in the same shape over the same candidate items, so FR-5's comparison is fair, and an evaluation script measures them on the same labelled queries.

Must never happen:
- One user's search returns, scores or reveals another user's item or chunk.
- Search text, its embedding, or decrypted chunk text appears in a log line, an error body, a cursor or the database.
- Search text or any captured content is sent to an outside service (NFR-6). The query is embedded by our own process with the model baked into the image.
- `HYBRID` or `KEYWORD` answers as if it had searched when keyword search doesn't exist yet.
- Vectors of different model versions are compared with each other.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-56 | Semantic and hybrid search over the chunks from BAC-45; `matchedChunk` in results; recall of the binary search measured on real queries (handed over from BAC-45). |
| FR-5 (`Functional_requirements_TopicTrail.docx`) | "Implement keyword search as a baseline, add semantic matching, and compare both against the combination rather than assuming one wins." |
| `openapi.yaml` `searchItems` | `GET /v1/items`: `q` (1–500 chars), `mode` `KEYWORD \| SEMANTIC \| HYBRID` (default `HYBRID`, "so keyword, semantic and combined search can be compared"), `from`, `to`, `contentType`, `topicId`, `limit` (1–100, default 25), opaque `cursor`. `ItemPage` items carry `score` ("higher is better; only comparable within one response") and `matchedChunk { position, textOrigin, snippet ≤ 300 }` ("semantic or hybrid search"). Error codes include `UNAVAILABLE` (503). |
| Tech stack decision, Layer 5 | Every vector stays encrypted, no pgvector. Search runs per user in memory: Hamming over the 1-bit copies, exact cosine over the top 50. "Measure recall against a full float search; the top-50 cut-off may need tuning." Keyword search runs over decrypted text in memory. |
| Data schema | `content_chunks.embedding` 🔒, `embeddingBin` 🔒 (48 B), `embeddingModelVersion`. "Search decrypts all `embeddingBin`, ranks by Hamming distance, then re-ranks the top 50 by cosine." |
| Class diagram v3 | `SearchService.search(userId, text, dateRange)`, `semanticSearch(text)`. |
| BAC-45 (`app/embedding/`) | `multilingual-e5-small`, 384 dims, ONNX on CPU. `embed_query(text)` adds `query: ` (R-18). Bits are set against the committed centre vector (R-15a); queries must use the same centre. `MODEL_VERSION` = revision \| centre \| chunker. `embedding_skipped_version` marks items that can't be embedded. R-23: only the worker path loads the model. Step 1 finding 5: with centring, the Hamming top-50 held 0.82 of the float top-10 on synthetic data (worst query 0.5), so "keep more than 50 candidates". |
| BAC-41 spec (PR #56) | List mode, `(captured_at, id)` cursor with a version prefix, `from`/`to` on the first capture, one `UserCipher` per request, `422` for `q` "until BAC-55" (its R-8, Decision 3), `UNAVAILABLE` when KMS is down, `app/services/search_service.py`, `app/api/browse_routes.py`. |
| BAC-54 R-15 (`app/access_log.py`) | The access log keeps method, path and status only, because search text travels in the query string. |

### What the request missed

1. **Keyword search isn't there.** BAC-55 is a separate issue (Habib) and hasn't started. `HYBRID` is the contract's default, so without a decision every `?q=` without `mode` would either fail or silently be semantic-only (Decisions 1, 2).
2. **FR-5 needs a fair comparison, not only three switches.** If the modes filter different candidate sets, cut results at different depths or return different shapes, their numbers can't be compared. The ranker interface fixes that (R-12), and an evaluation script with a labelled query set produces the numbers (R-21).
3. **The API never loads the model today.** BAC-45 R-23 keeps the model out of API requests. Semantic search has to embed the query inside the request, so R-23 changes: the model may load on the first search (Decision 3).
4. **Every chunk is its own ciphertext.** The two-step design saves bytes (48 B instead of 1536 B per chunk), but each `embedding_bin` is still one AEAD decryption. Per-row overhead may dominate, so the measured gain of the Hamming step may be small. The plan measures both paths before fixing the candidate count (Decision 4, R-22).
5. **Items without current chunks are invisible to semantic search.** A new item has no chunks until its job runs (seconds); after a model or chunker change, items wait for the sweep. Mixing versions would compare vectors from different spaces (R-5).
6. **Semantic search always finds something.** Every item has some cosine with every query, so the result set needs a cap; otherwise pagination walks the whole archive (R-9).
7. **`matchedChunk.snippet` needs decrypted chunk text,** but only for the items on the page, not for every candidate (R-7).

## 3. In scope

- `mode=SEMANTIC` on `GET /v1/items` with `q`, with the existing filters (`from`, `to`, `contentType`) and pagination.
- `score` and `matchedChunk` for semantic results.
- The ranker interface shared by all modes, and Reciprocal Rank Fusion as a tested pure function, ready for `HYBRID`.
- `KEYWORD` and `HYBRID` answering `422` with a fixed message until BAC-55 (Decision 1).
- Recall of the two-step search against full float search, and latency, measured on a synthetic corpus and recorded in `validation.md`.
- An evaluation script for FR-5 that runs every available mode on the same labelled queries.
- `openapi.yaml` notes, the BAC-45 R-23 change, server README, changelogs.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Keyword ranking (`mode=KEYWORD`), its tokenising and scoring | BAC-55 (Habib). It plugs into the ranker interface from R-12 |
| Switching `HYBRID` on | Whichever of BAC-55 and BAC-56 merges second: one line in the mode table plus the tests in `validation.md` §2 marked "after BAC-55". Done in BAC-55 (R-10, R-11) |
| `topicId` filter | BAC-57 (stays `422` as in BAC-41 R-8) |
| Search box and mode switch in the dashboard | Dashboard issue (BAC-27 follow-up); this issue only checks the API |
| Caching decrypted vectors across requests | Later, only if R-22's latency says it's needed (Decision 4) |
| A minimum score threshold | Later, from the FR-5 evaluation if results show long irrelevant tails |
| Search history or saved searches | Never in this prototype (the query is not stored, R-16) |

## 5. Requirements

### Request

- **R-1** With `q` and `mode=SEMANTIC`, `GET /v1/items` answers `200` with an `ItemPage` of the caller's items ranked by semantic similarity. `q` is trimmed; a `q` that is empty after trimming is `422 VALIDATION_FAILED`. `q` longer than 500 characters is `422` (contract).
- **R-2** Until BAC-55 merges, `q` with `mode=KEYWORD`, `mode=HYBRID` or no `mode` is `422 VALIDATION_FAILED` with the fixed message "Keyword and hybrid search are not available yet; use mode=SEMANTIC" (Decisions 1, 2). The message never repeats `q`. This replaces BAC-41 R-8 for `q`; `topicId` stays as BAC-41 R-8 says. *(Withdrawn by BAC-55 R-11, 2026-11-28: all three modes and a missing `mode` answer `200`.)*
- **R-3** `from`, `to` and `contentType` filter the candidate items **before** ranking, with BAC-41's rules (R-4, R-5 there), so filtered-out items never take a candidate slot.

### Ranking

- **R-4** The query is embedded with `embed_query` (BAC-45 R-18, `query: ` prefix) and binarized with `vectors.binarize` and the same centre vector as the stored chunks (BAC-45 R-15a).
- **R-5** Only chunks whose `embedding_model_version` equals the running `MODEL_VERSION` are searched. Items with no current chunks (not embedded yet, waiting for the sweep after a version change, or marked in `embedding_skipped_version`) don't appear in semantic results. They still appear in list mode.
- **R-6** Step 1: decrypt the `embedding_bin` of every current chunk of the caller's filtered items, rank chunks by Hamming distance to the query bits, keep the best `K` (Decision 4: 400, setting `TOPICTRAIL_SEARCH_CANDIDATES`). Step 2: decrypt the float `embedding` of those `K` chunks and score each by cosine with the query vector. Ties are broken by chunk id, so the order is deterministic.
- **R-7** An item's score is the cosine of its best chunk, and that chunk is its `matchedChunk`. Items are ordered by score descending, then by item `id`. `score` is rounded to 6 decimals. `snippet` is the decrypted chunk text, whitespace already clean (BAC-45 R-3), cut at the last word boundary before 300 characters with "…" added when cut. Chunk text is decrypted only for the items on the returned page.
- **R-8** Ranking runs in memory in the API process. No vector, decrypted or not, leaves the server; the browser receives only the R-7 fields.

### Pagination

- **R-9** A search result set holds at most `MAX_RESULTS` items (*proposed* 100). Step 1 keeps the best `K` *chunks* (R-6) and an item can have many chunks, so a semantic search can return fewer than `MAX_RESULTS` items even when more items match; the last page then has `nextCursor` `null`. R-22 records how many distinct items the `K` candidates reach. `nextCursor` encodes only a version prefix for search (distinct from BAC-41's list cursor) and the offset into the ranked list. Each page re-runs the search; if nothing changes between requests, following `nextCursor` with the same `q`, `mode` and filters returns every result exactly once, in R-7 order. A list cursor used with `q`, a search cursor without `q`, or an undecodable cursor is `422`.
- **R-10** The cursor never contains the query, a vector, a score or a user ID. A search cursor reused with another `q` only moves the caller within their own results.

### Modes and comparison (FR-5)

- **R-11** All three modes go through one function, `SearchService.search(user_id, q, mode, filters, limit, cursor)`, that builds the candidate set (R-3), asks the mode's ranker for a ranked item list, and then does the same paging, decryption and response building for every mode. `mode` changes only which ranker runs.
- **R-12** A ranker takes the request context (connection, cipher, user id, `q`, filters, `depth`) and returns at most `depth` `RankedItem(item_id, score, matched_chunk | None)`, best first, ties by item id, containing only item ids from the candidate set. `depth` is `MAX_RESULTS` for every mode. BAC-55 implements `keyword_rank` against this interface; the semantic ranker is `semantic_rank`. `keyword_rank` may return `matched_chunk` `None`, or the chunk its words matched (*agreed by Habib, 2026-11-24*).
- **R-13** `fuse_rrf(rankings, k=60)` (*proposed*) combines ranked lists by Reciprocal Rank Fusion: an item's score is the sum of `1 / (k + rank)` over the lists it appears in (rank from 1). Ties by item id. `search` cuts the fused list to `depth` (R-12), so `HYBRID` never holds more than `MAX_RESULTS` items. `matchedChunk` comes from the semantic list when the item is in it. It is a pure function with unit tests now; `HYBRID` = `fuse_rrf([keyword_rank, semantic_rank])` once BAC-55 exists.
- **R-14** `score` keeps the contract's meaning (higher is better, comparable only within one response). The evaluation compares modes by rank metrics, never by raw scores across modes.

### Privacy and isolation

- **R-15** Every SQL statement in the search path filters on the `user_id` from the verified token, including the chunk scan, the embedding fetch for the top `K` and the text fetch for the page. A test with two users holding identical titles shows neither ever sees the other's items, chunk ids or scores.
- **R-16** The query text and the query vector are never logged at any level, never put in an error body or exception message, and never stored (no table, no cache keyed by the query). This adds to the access-log rule (BAC-54 R-15): a test checks the captured application logs and the formatted access line of a search with a recognisable query. A failure inside `embed_query` is logged by error type only.
- **R-17** Decryption happens on the server with the caller's `UserCipher`, opened at most once per request and not kept after it (BAC-29 R-13). Decrypted bits, vectors and texts live only in request-local variables; nothing is cached across requests (Decision 4).
- **R-18** The query is embedded by the in-process model, loaded from the files baked into the image with `HF_HUB_OFFLINE=1` (BAC-45 R-19). The search path makes no outside network call apart from Cloud KMS for the user's key.
- **R-19** Errors are `application/problem+json`. If the model can't be loaded, `mode=SEMANTIC` answers `503 UNAVAILABLE` with a fixed message, and list mode keeps working. If a chunk fails to decrypt, the request fails as in BAC-41 R-14 (`500`, log names error type and route, never content). Responses stay `Cache-Control: private, no-store`.

### Code and model loading

- **R-20** BAC-45 R-23 changes to: the model is loaded once per process, lazily, by the first embedding job **or the first semantic search**; list requests, `/health` and other routes never load it (Decision 3). Ranking helpers (Hamming top-K, cosine, RRF, snippet) live in `app/search/` as pure functions with no database, network or model imports (a purity test as in BAC-45 R-20). SQL stays in `app/repo/chunks.py` and `app/repo/items.py`; orchestration in `app/services/search_service.py`.

### Measurement

- **R-21** `scripts/eval_search.py` runs every available mode through `SearchService` on a committed synthetic labelled set (`tests/fixtures/search_eval/`: items, queries, relevant item ids; English and Danish) and reports recall@10, MRR and nDCG@10 per mode. Modes that aren't available yet are reported as "not available", not skipped silently. `validation.md` §4 records the SEMANTIC numbers; BAC-55 adds KEYWORD and HYBRID with the same script.
- **R-22** `validation.md` §4 records, for `K` ∈ {50, 100, 200, 400} and corpora of 1 000, 5 000 and 25 000 chunks: the share of the full-float top-10 items found by the two-step search, the number of distinct items the `K` candidates belong to (R-9), and the request latency split into Hamming step, cosine step and total. It also records the latency of decrypting all float embeddings directly (no Hamming step), so Decision 4 rests on numbers.
- **R-23** Lint (`ruff check`, `ruff format --check`), tests including the PostgreSQL job, the OpenAPI lint and the Docker build pass in CI. CI uses the fake embedder (BAC-45 R-24); real-model search tests are marked `model`.

## 6. Decisions (proposed, for review)

Proposed by Samuel; Habib reviews in the spec PR. Decisions 1 and 2 touch BAC-55 and BAC-41, which are Habib's, so they need his agreement before code. Habib agreed Decisions 1 and 2 and the R-12 interface on 2026-11-24.

1. **`HYBRID` and `KEYWORD` answer `422` until BAC-55 merges** (R-2), while RRF fusion and the ranker interface are built and tested now (R-12, R-13). Switching `HYBRID` on is then one line plus tests. Rejected: `HYBRID` falls back to semantic alone while keyword is missing. That would give two modes with identical results under different names and make FR-5's comparison meaningless without anyone noticing. Rejected: BAC-56 builds a minimal keyword ranker itself. That duplicates BAC-55, which has its own assignee. *Agreed by Habib, 2026-11-24.*
2. **A search without `mode` is `422` until BAC-55** (R-2), because the contract's default is `HYBRID`. Callers (the dashboard, the evaluation script) send `mode=SEMANTIC` explicitly in the meantime. Rejected: treat a missing `mode` as `SEMANTIC` for now. It is friendlier, but the same URL would change meaning when BAC-55 lands, and results recorded before and after couldn't be told apart. *Agreed by Habib, 2026-11-24.*
3. **The model loads lazily on the first semantic search** (R-20), in the same process as the job worker (BAC-45 Decision 4; the service already has 2 GiB). The first search after a cold start pays the load time (about 1.7 s in BAC-45 step 1). Rejected for now: preload at start-up, which makes every cold start slower, including those that only list or upload. BAC-54 can revisit with minimum instances.
4. **Keep the two-step search with `K` = 200 candidates as the starting point**, and no cross-request cache. R-22 decides the final `K`. If decrypting all float embeddings is about as fast as the two-step path at 25 000 chunks, drop the Hamming step and record why. Rejected: `K` = 50 as in the schema note, since BAC-45 step 1 found 0.82 recall@10 with a worst case of 0.5 at 50. *Settled by R-22 and agreed by Habib, 2026-11-24: `K` = 400. The Hamming step is kept (656 ms against 1 155 ms for all floats at 25 000 chunks), and 400 finds 0.96 of the float top-10 there against 0.92 at 200, for about 8 ms more. The 500 ms target is missed at 25 000 chunks; BAC-76 follows up.*
5. **Rank fusion by RRF with `k` = 60** (R-13): it uses ranks only, so keyword and cosine scores never need to share a scale. Rejected: a weighted sum of normalised scores, which needs a tuned weight and score normalisation per mode.
6. **No class-diagram or schema change.** `SearchService.search` and `semanticSearch` already exist; ranker, fusion and `K` are implementation details, and no column is added.
