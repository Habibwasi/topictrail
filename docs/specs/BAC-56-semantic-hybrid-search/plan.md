# BAC-56 – Semantic and hybrid search: plan

Requirements: `requirement.md` (R-1 … R-23). Proof: `validation.md`.
Estimate: about 12 h. BAC-41 (PRs #56/#57) merged on 2026-11-23; the code goes on a branch from `main`. Each step ends with `ruff check`, `ruff format --check` and `pytest` green.

## 1. Target layout

```
server/
  app/
    search/
      __init__.py
      hamming.py                      # R-6: popcount distances, top-K with chunk-id tie-break (pure)
      rank.py                         # R-7, R-12, R-13: RankedItem, best-chunk-per-item, fuse_rrf (pure)
      snippet.py                      # R-7: cut at a word boundary before 300 chars (pure)
    services/search_service.py        # R-3, R-9, R-11, R-12: search(), semantic_rank(), mode table
    repo/chunks.py                    # R-5, R-15: bins_for_search, embeddings_for, texts_for
    browse_cursor.py                  # R-9, R-10: search cursor (new version prefix)
    api/browse_routes.py              # R-1, R-2, R-19: q + mode handling, 503 for model errors
    embedding/model.py                # R-20: docstring of get_embedder (search may load it)
  scripts/
    eval_search.py                    # R-21
    bench_search.py                   # R-22
  tests/
    fixtures/search_eval/             # R-21: synthetic items, queries, relevance labels
    test_search_pure.py
    test_search_purity.py
    test_search_pg.py
    test_search_api.py
    test_search_model.py              # marked `model`
docs/design/api/openapi.yaml          # R-2, R-19
docs/specs/BAC-45-chunking-and-embeddings/requirement.md  # R-20 note on R-23
docs/specs/BAC-41-browse-endpoints/requirement.md        # R-2 note on R-8
```

## 2. Steps

### Step 0 – Agree the spec (0.5 h)
Settle the decisions in `requirement.md` §6 with Habib, especially 1 and 2 (they set what BAC-55 plugs into) and the `RankedItem` interface in R-12. Record the answers there and in `CHANGELOG.md`.

### Step 1 – Pure ranking functions, test first (2 h) — R-6, R-7, R-13, R-20
- `hamming.top_k(query_bits, rows, k)`: rows are `(chunk_id, item_id, bits)`; XOR plus popcount on 48-byte values (numpy `unpackbits` or `int.bit_count`), ties by chunk id.
- `rank.best_per_item(scored_chunks)` → `RankedItem` list; `rank.fuse_rrf(rankings, k=60)`.
- `snippet.cut(text, 300)`.
- Purity test: `app/search/*` imports no psycopg, fastapi, onnxruntime, tokenizers, socket, urllib or httpx.

### Step 2 – Repository reads, test first against PostgreSQL (1.5 h) — R-3, R-5, R-15
- `chunks.bins_for_search(conn, user_id, model_version, filters)`: `SELECT c.id, c.content_item_id, c.embedding_bin FROM content_chunks c JOIN content_items i ON (i.user_id, i.id) = (c.user_id, c.content_item_id) WHERE c.user_id = %s AND c.embedding_model_version = %s` plus BAC-41's `captured_at` and `content_type` conditions.
- `chunks.embeddings_for(conn, user_id, chunk_ids)` and `chunks.texts_for(conn, user_id, chunk_ids)` (both with `user_id = %s AND id = ANY(%s)`).
- `items.find_by_ids(conn, user_id, ids)` for the page's item fields (new: BAC-41 has only `list_page` and `find_one`).
- Tests: two users, same title; a chunk with an old model version; filters exclude items before the scan.

### Step 3 – Semantic ranker and `SearchService.search` (2.5 h) — R-4 … R-12, R-17
- `semantic_rank(ctx)`: embed the query (`get_embedder().embed_query`), binarize with the embedder's centre, decrypt bins with AD `(user, "content_chunks", chunk id, "embedding_bin")`, `top_k`, decrypt the `K` float embeddings, cosine, `best_per_item`, cut to `depth`.
- `search(...)`: candidate filters, mode table `{SEMANTIC: [semantic_rank]}` (KEYWORD and HYBRID absent → `ModeUnavailable`), page by offset, fetch item fields and chunk texts for the page only, build the response. One `UserCipher` per request, opened only if there is something to decrypt.
- Wrap `ModelUnavailableError` and any exception from `embed_query` in an error that carries no text.

### Step 4 – Route, cursor, contract (1.5 h) — R-1, R-2, R-9, R-10, R-19
- `browse_routes.py`: replace BAC-41's "search not available" `422` for `q` with: trim `q`; `mode` SEMANTIC → `search`; KEYWORD, HYBRID or missing → fixed `422` (R-2). `ModelUnavailable` → `503 UNAVAILABLE`.
- `browse_cursor.py`: `encode_search(offset)` / `decode_search` with prefix `s1`; list and search prefixes are rejected in the wrong mode.
- `openapi.yaml`: `q` and `mode` descriptions say KEYWORD and HYBRID are "not available yet (BAC-55)" and that a missing `mode` with `q` is `422` until then; add `503` to `searchItems`; `matchedChunk` description notes it is from the best-scoring chunk. BAC-55 removes the notes.

### Step 5 – Privacy tests (1 h) — R-15, R-16, R-18
A search with a recognisable query (`"zebra-quokka-7731"`) and recognisable stored titles; assert on `caplog` (all levels) and on `AccessFormatter` output for the same request. Failing embedder whose exception message contains the query: response body and logs don't. `no_network` fixture around a model-marked search.

### Step 6 – Evaluation set and script (1.5 h) — R-21
`tests/fixtures/search_eval/`: about 120 synthetic items (titles and descriptions, English and Danish, several near-topics so ranking matters) and 30 queries with 1–5 relevant item ids each, written by hand, no captured data. `scripts/eval_search.py` loads them for a throw-away user in a test database, runs each available mode through `SearchService.search`, and prints recall@10, MRR and nDCG@10 per mode. With the fake embedder it runs in CI as a smoke test (numbers meaningless); with `TOPICTRAIL_MODEL_DIR` it gives the real numbers.

### Step 7 – Recall and latency measurement (1.5 h) — R-22, Decision 4
`scripts/bench_search.py`: synthetic corpora of 1 000 / 5 000 / 25 000 chunks for one throw-away user, real model, local KEK. For each `K`: two-step top-10 vs full-float top-10 overlap over the eval queries, and timings per step, and the number of distinct items the `K` chunks belong to (R-9). Also time "decrypt all floats, cosine". Record in `validation.md` §4 and settle `K` in Decision 4.

### Step 8 – Docs and wrap-up (0.5 h) — R-20, R-23
BAC-45 `requirement.md` R-23: add "(changed by BAC-56 R-20: the first semantic search may also load it)" and a BAC-45 `CHANGELOG.md` line. BAC-41 `requirement.md` R-8: add "(for `q`, replaced by BAC-56 R-2)" and a BAC-41 `CHANGELOG.md` line. `server/README.md`: search section and `TOPICTRAIL_SEARCH_CANDIDATES`. `OVERVIEW.md` to-dos: replace the BAC-56 list with what remains for BAC-55 (implement `keyword_rank`, switch `HYBRID` on, run `eval_search.py`). Top-level and feature `CHANGELOG.md`.

### Later – Switching `HYBRID` on (after BAC-55, about 0.5 h)
Add `KEYWORD: [keyword_rank]` and `HYBRID: fuse_rrf([keyword_rank, semantic_rank])` to the mode table, drop the R-2 `422` and the contract notes, run the "after BAC-55" tests in `validation.md` and `eval_search.py` for all three modes. Done in whichever PR merges second.

## 3. Risks

| Risk | Handling |
|---|---|
| BAC-55 designs a different interface | Step 0 agrees `RankedItem` with Habib; the interface is small enough to adapt in the switch-on PR |
| Per-row decryption of every `embedding_bin` is slow at 25 000 chunks | Step 7 measures it against a target of 500 ms per search (*proposed*). Fewer AEAD calls would need a schema change (one blob per user), so if the target is missed, a short per-user cache or that schema change becomes a follow-up issue |
| First search after a cold start is slow (model load) | Decision 3 accepts it; BAC-54 can set minimum instances |
| Search and embedding jobs compete for the CPU in one instance | ONNX sessions are thread-safe; measure in M3. BAC-45 Decision 4's alternative (separate worker service) stays open |
| A chunker or model change hides items from semantic search until the sweep re-embeds them | R-5 accepts it; the sweep's throughput (BAC-45 §4) re-embeds a self-test archive in minutes |
| The synthetic eval set flatters or punishes one mode | It is a smoke check of the pipeline; the report's evaluation adds a self-test on our own captures, recording aggregate numbers only |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, recall and latency are recorded, Decision 4's `K` is settled, and the contract, README, OVERVIEW and changelogs agree with the code.
