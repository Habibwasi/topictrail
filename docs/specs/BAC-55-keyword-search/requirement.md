# BAC-55 – Keyword search baseline: requirements

Builds on: BAC-41 (`GET /v1/items`, `SearchService`, `browse_routes.py`, merged 2026-11-23), BAC-56 (`search()`, the ranker interface R-12, `fuse_rrf` R-13, the search cursor, `eval_search.py`, merged in #70 and deployed 2026-11-24), BAC-29 (encryption module), BAC-54 (access log and Cloud Run log exclusion without query strings).
Unblocks: BAC-60 (dashboard search; its mode switch waits for this), and switches on `HYBRID`, which BAC-56 built but left at `422`.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

`GET /v1/items?q=…&mode=KEYWORD` returns the caller's items ranked by the words they share with the query, over the decrypted title and description. It works for every item from the moment it is uploaded, before any embedding exists. With keyword ranking in place, `mode=HYBRID` (the contract's default) is switched on as RRF fusion of keyword and semantic, so FR-5's three-way comparison can run and be recorded.

Must never happen:
- One user's search returns, scores or reveals another user's item, or lets term statistics of one user's archive influence another user's scores.
- Search text, its tokens, or decrypted titles and descriptions appear in a log line, an error body, a cursor or the database.
- Plaintext words, or a deterministic token of them, are stored anywhere (no search index at rest; Decision 1).
- `HYBRID` answers with keyword results alone when the semantic half fails, or the reverse, under the name `HYBRID`.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-55 | Keyword search with the browse filters and cursor pagination; normalisation of case, accents, simple tokenisation; compare in-memory ranking against a blind index and record the size limit; tests for FR-6 scenarios; latency at 1k and 5k items in `validation.md`; search text absent from logs in production (handed over from BAC-54 M7). |
| FR-3 (`Functional_requirements_TopicTrail.docx`) | Source URL, date and content type are captured "so that they are queryable in search". |
| FR-5 | "Implement keyword search as a baseline, add semantic matching, and compare both against the combination rather than assuming one wins." |
| FR-6 | Retrieval scenarios: known-item ("What article did I read last week?"), single-fact lookup ("What did I read about AI?"), multi-item gathering ("Show me everything I read about LLM"). |
| `openapi.yaml` `searchItems` | `q` 1–500 characters; `mode` `KEYWORD \| SEMANTIC \| HYBRID`, default `HYBRID`; `from`, `to`, `contentType`, `limit` 1–100, opaque `cursor`. `score`: higher is better, comparable only within one response. `matchedChunk` is described for "semantic or hybrid search". `title` ≤ 1 000, `description` ≤ 5 000 characters. |
| Class diagram v3 | `SearchService.keywordSearch(text)`, `semanticSearch(text)`, `search(userId, text, dateRange)`. |
| Tech stack decision, Layer 5 | Titles and descriptions are encrypted per user with Tink; PostgreSQL full-text search can't run over them. "Keyword search runs over decrypted text in memory." |
| BAC-56 spec and code | R-2 (fixed `422` for `KEYWORD`/`HYBRID`/no `mode` "until BAC-55"), R-3 (filters before ranking), R-9 (`MAX_RESULTS` = 100, offset cursor `s1`), R-11 (one `search()` for all modes), R-12 (`Ranker(ctx) -> list[RankedItem]`, `keyword_rank` may return `matched_chunk` `None`, agreed 2026-11-24), R-13 (`fuse_rrf`, `k` = 60, matched chunk from the semantic list), R-16 (query never logged or stored), R-21 (`eval_search.py`: "BAC-55 adds KEYWORD and HYBRID with the same script"). §4: about 25 µs per row to fetch and decrypt one small ciphertext. `RANKERS` in `search_service.py` already names the two lines BAC-55 adds. |
| BAC-41 | `items.list_page` filters (`captured_at` of the first capture, `content_type`), `_open` decrypts `source_url`, `title`, `description` with AD per field, `500` and a content-free log line on a decryption failure (Decision 4 there). |
| BAC-54 M7 | The production log check for search text, deferred to this issue. |

### What the request missed

1. **`HYBRID` is the contract's default and BAC-56 has merged.** BAC-56's out-of-scope table says whichever of the two merges second switches `HYBRID` on. That is now this issue, together with removing R-2's `422`. Without it the default URL keeps failing and FR-5's comparison stays two-way (R-10, R-11).
2. **`HYBRID` depends on the model.** If the model can't load, `HYBRID` can't fuse. It must not quietly fall back to keyword alone (R-12, Decision 5).
3. **Keyword search can find nothing.** Unlike semantic search, an item that shares no word with the query is not a result. An empty page with `nextCursor` `null` is the correct answer, not an error (R-6).
4. **The candidate sets differ by design.** Keyword sees every item; semantic sees only items with current chunks (BAC-56 R-5). FR-5's comparison must run on a set where every item is embedded, or recall differences would measure the embedding backlog, not the ranking (R-14).
5. **Term statistics leak across a shared index.** BM25's document frequencies are computed per request over the caller's own candidates only, so another user's archive never changes a score (R-5).
6. **The cost is decryption, not ranking.** BAC-56 measured about 25 µs per ciphertext. Keyword decrypts up to two per item (title, description), so 5 000 items cost roughly 250 ms before any tokenising. The size limit asked for in the issue is where this passes the target or the memory bound, and above it the answer is a fixed `422` (R-16, R-20, Decision 1).
7. **Danish letters.** "Strip accents" by Unicode decomposition turns `å` into `a` but leaves `ø` and `æ` alone, and conflates `år` (year) with `ar`. The spec states exactly what folds (R-3).
8. **No snippet for keyword-only results.** R-12 of BAC-56 lets `keyword_rank` return no chunk. A keyword result then has no `matchedChunk`, so the dashboard shows the title only (Decision 4).

## 3. In scope

- `mode=KEYWORD` on `GET /v1/items` with `q`, with `from`, `to`, `contentType` and cursor pagination.
- Normalisation and tokenisation as pure functions; BM25 ranking as a pure function.
- `keyword_rank` in `SearchService` against BAC-56's ranker interface.
- `mode=HYBRID` and the default `mode` switched on (RRF of keyword and semantic); BAC-56 R-2's `422` removed.
- Tests on a synthetic archive for the three FR-6 scenarios; KEYWORD and HYBRID rows in BAC-56's FR-5 evaluation.
- Latency at 1 000 and 5 000 items (and 25 000, to find the limit), recorded in `validation.md`.
- The production log check from BAC-54 M7.
- `openapi.yaml` description notes, notes in the BAC-56, BAC-41 and BAC-60 specs, server README, changelogs.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| A stored keyword index, blind or encrypted | Not planned (Decision 1). Revisit only if archives pass the R-16 limit and the fixed `422` of R-20 becomes a real problem; it needs a privacy argument and a schema change |
| Stemming, synonyms, fuzzy or prefix matching, phrase queries, boolean operators | Later, only if the FR-5 evaluation shows keyword losing on word forms (noted in R-3) |
| Searching the source URL or channel name | Later (Decision 3); FR-3's URL is shown and filterable by platform, not ranked |
| Caching decrypted titles across requests | BAC-76 (per-user cache of decrypted search data), which already covers semantic search |
| Dashboard mode switch and default `HYBRID` | BAC-60 follow-up (its requirement §4 waits for this issue) |
| `topicId` filter | BAC-57 |
| Snippets for keyword-only results | Later (Decision 4) |

## 5. Requirements

### Request

- **R-1** With `q` and `mode=KEYWORD`, `GET /v1/items` answers `200` with an `ItemPage` of the caller's items that share at least one query term, ranked by R-4. `q` is trimmed as today; blank after trimming, or over 500 characters, is `422` (unchanged from BAC-56 R-1). A `q` that yields no terms after R-3 (only punctuation, for example `"?!"`) answers `200` with no items.
- **R-2** `from`, `to` and `contentType` filter the candidate items **before** ranking, with BAC-41's rules, through the same `Filters` as semantic search (BAC-56 R-3). Keyword candidates are every item that passes the filters, embedded or not.

### Text and terms

- **R-3** A pure `terms(text) -> list[str]` turns text into terms, used for both the query and the items:
  1. Unicode NFKC, then `casefold()`.
  2. Decompose (NFD), drop combining marks (category `Mn`), recompose (NFC). So `café` → `cafe`, `Å` → `a`; `ø`, `æ`, `ß`→`ss` (by casefold) stay as letters.
  3. Split on every character that is not a letter or digit (`str.isalnum()` false); apostrophes and hyphens split too (`don't` → `don`, `t`; `e-mail` → `e`, `mail`).
  4. Drop terms of one character, except digits (so `c` is dropped, `5` kept).
  No stop-word list (BM25's IDF gives common words little weight) and no stemming, because the archive mixes English and Danish and a wrong stemmer is worse than none. This is a known limit: `running` does not match `run`. BAC-99 (2026-12-31) adds a language-neutral match for word forms at half weight, and BAC-100 a query word inside a longer word at a quarter; this rule for terms is unchanged. The same function runs over query and items, so matching is symmetric.
- **R-4** Ranking is BM25 over two fields, title and description (*proposed*: `k1` = 1.2, `b` = 0.75, title term frequency counted with weight 2, i.e. BM25F-simple: the item's term frequency is `2·tf_title + tf_description` and its length is `2·len_title + len_description`). A missing description counts as empty. Each query term counts once, even if repeated in `q`. Per item, the code keeps only the weighted count of each query term and the weighted length (a few integers); the decrypted title and description are dropped as soon as they are counted (R-20).
- **R-5** Document frequency, average length and item count are computed per request over that request's candidate items only (R-2). Nothing about one user's archive, and nothing from a previous request, enters another score.
- **R-6** Items with BM25 score 0 (no query term) are not results. An item's `score` is its BM25 score rounded to 6 decimals; items are ordered by score descending, then item `id` (as BAC-56 R-12). At most `MAX_RESULTS` (100) items, as for every mode.

### Ranker and response

- **R-7** `keyword_rank(ctx)` implements BAC-56's R-12 ranker interface and is registered in `RANKERS` as `KEYWORD`. After the count and cap of R-20, it reads the encrypted `title` and `description` of the candidate items with per-user queries in batches, decrypts them with the request's `UserCipher` (BAC-56 R-17), and returns `RankedItem(item_id, score, None)`, best first, at most `ctx.depth`.
- **R-8** `KEYWORD` results carry `matchedChunk` `null` (Decision 4). The rest of the response (paging, item fields, `Cache-Control`) is BAC-56's shared path, unchanged (BAC-56 R-11).
- **R-9** Pagination is BAC-56 R-9's offset cursor unchanged. Following `nextCursor` with the same `q`, `mode` and filters returns every result exactly once if nothing changed in between. In `HYBRID` this is much weaker than in `SEMANTIC`: the semantic half changes whenever an embedding job finishes (an item is keyword-only until it has chunks), and one new ranked item shifts every later position, so a page can repeat or skip an item. `openapi.yaml` says so for `HYBRID`, and BAC-60 gets a note (its "Load more" should drop an item it already shows).

### Hybrid and default mode

- **R-10** `HYBRID` = `fuse_rrf([keyword_rank(ctx), semantic_rank(ctx)])`, cut to `MAX_RESULTS` (BAC-56 R-13). Items found by semantic search carry its `matchedChunk`; items found only by keyword carry `null`. `hybrid_rank` loads the model and embeds the query **first**, before any item text is read: if that fails the request answers `503` (R-12) without a database read of titles or descriptions, and on a cold start the model load is not paid after the keyword pass. The query vector is passed on to the semantic half, so the query is embedded once. A query with no keyword hits still costs the model call (accepted: the semantic half is always needed).
- **R-11** BAC-56 R-2 is withdrawn: `mode=KEYWORD`, `mode=HYBRID` and a missing `mode` (meaning `HYBRID`) all answer `200`. The fixed message `MODE_UNAVAILABLE` and its tests are removed.
- **R-12** If the model can't load, `HYBRID` and the default answer `503 UNAVAILABLE` with BAC-56's fixed message, exactly as `SEMANTIC` does. `KEYWORD` never loads the model and keeps working (Decision 5).

### Privacy and isolation

- **R-13** Every SQL statement of the keyword path filters on the `user_id` of the verified token. The query text, its terms, and decrypted titles and descriptions are never logged at any level, never in an error body or exception message, and never stored (BAC-56 R-16 extended to the keyword path). A decryption failure logs operation, field and error type only, and answers `500` as BAC-41 Decision 4. No term, hash of a term or index is written to the database (Decision 1).

### Measurement

- **R-14** `scripts/eval_search.py` reports KEYWORD and HYBRID next to SEMANTIC on the committed labelled set, every item embedded first, so all three modes rank the same candidates. `validation.md` §4 records the three rows with date and model version.
- **R-15** A synthetic FR-6 archive in the tests (no captured data) proves the three scenarios in `KEYWORD` mode against PostgreSQL: known item (a distinctive title phrase plus a `from`/`to` week puts that item first), single fact (one item among many whose description holds a rare term is first), multi-item gathering (the query is `llm models`; every item labelled "LLM" is in the results, including one that has "LLM" only in its description; no unrelated item ranks above any of them, although about ten distractors share the common word "models" with the query and nothing else; an item with "LLM" in the title ranks above an otherwise equal item with "LLM" only in the description, R-4).
- **R-16** `validation.md` §4 records `KEYWORD` and `HYBRID` request latency at 1 000, 5 000 and 25 000 items (`HYBRID` up to 5 000 only: above the R-20 cap both modes answer `422`, so a 25 000-item `HYBRID` row would time a request the service refuses, and embedding that corpus on CPU takes hours; descriptions of realistic length, *proposed* 600 characters median, up to 5 000), split into fetch + decrypt + tokenise (read, decrypt and count in one batch loop), rank (BM25 and ordering), and total (for `HYBRID` also embed, Hamming and cosine), measured through `SearchService.search` with `limit` 25, with the R-20 cap raised for the bench only. That call includes the page's `_hits` decryption (25 items) and excludes HTTP and JSON serialisation, which are small next to it. The size limit for Decision 1 is the largest archive where `KEYWORD` stays under *proposed* 500 ms median on the same machine, the target BAC-56 used, **and** where the idle RSS plus the measured RSS increase stays under the bound in R-20.4. The result is written into Decision 1 and sets the cap in R-20.
- **R-17** In production, after deploying, a `KEYWORD` and a `HYBRID` search for a distinctive word leave no trace of it in the app's access log (`GET /v1/items 200`), Cloud Run's request log (the `run-requests-with-query` exclusion drops the entry), or any error or job log (BAC-54 M7). `gcloud logging read 'resource.type="cloud_run_revision" AND "<word>"' --project=topictrail --freshness=1h` returns nothing.

### Size and memory

- **R-20** The keyword path has a memory bound per request and a fixed answer above the size limit. The Cloud Run instance has 2 GiB, 1 CPU and `CONCURRENCY=20` (`server/deploy/env`) with the model resident, so a few concurrent searches over a large archive must not be able to exhaust it.
  1. `keyword_rank` first counts the candidates (R-2's filters, the caller's `user_id`) with one `SELECT count(*)`, before reading or decrypting any text.
  2. If the count is above `KEYWORD_MAX_CANDIDATES` (*proposed* 5 000 until R-16 measures it; the measured limit then replaces it; *measured 2026-11-28: 2 000*), the request answers `422` with one fixed message ("Too many items for keyword search; narrow the date range or use mode=SEMANTIC"). It contains no count, term or content. Because filters apply before the count, `from`/`to` or `contentType` can bring a large archive under the cap. `HYBRID` gets the same `422` (it must not silently drop its keyword half, Decision 5), after the model check in R-10, so `503` wins over `422`.
  3. Under the cap, texts are read in batches of 500 rows, each row decrypted, counted (R-4) and dropped before the next batch. At no point does the process hold more than one batch of plaintext, and nothing but the per-item integers of R-4 outlives the batch.
  4. `validation.md` §4 records the increase in process memory (RSS sampled during the searches, minus the RSS just before them) with the model loaded and 4 concurrent `KEYWORD` and `HYBRID` searches on 4 connections, at 1 000, 5 000 and 25 000 items (`HYBRID` up to 5 000, as in R-16). The cap is the smaller of the 500 ms limit and the size where the deployed app's idle RSS plus that increase stays under 1.5 GiB (*proposed*). A laptop only approximates Cloud Run's memory, so manual check M6 repeats it on Cloud Run before the cap is final.
  5. The count and the batch reads are separate statements, not one snapshot. The reads stop once `KEYWORD_MAX_CANDIDATES` items are decrypted, so items added between them never take the search past the cap; the last of them in ID order are then left out of that one ranking. A deleted one is dropped later by `_hits`. This is harmless and not worth a transaction.
  6. Known consequence: the default `mode` is `HYBRID`, so a default search over an archive above the cap answers `422` until the user adds a date filter or picks `SEMANTIC` (noted for BAC-60).

### Code and checks

- **R-18** Normalisation, tokenisation and BM25 live in `app/search/keyword.py` as pure functions (covered by BAC-56's purity test for `app/search/`). SQL stays in `app/repo/items.py`; orchestration in `app/services/search_service.py`.
- **R-19** Lint (`ruff check`, `ruff format --check`), tests including the PostgreSQL job, the OpenAPI lint and the Docker build pass in CI.

## 6. Decisions

Proposed by Habib; Samuel reviewed in the spec PR, since R-10 to R-12 change behaviour he built in BAC-56. *All six agreed: Samuel approved PR #93 on 2026-11-28, after the review fixes in `CHANGELOG.md`.*

1. **Rank in memory over decrypted text, no stored index** (issue option 1). Per request: fetch the candidates' encrypted title and description, decrypt, tokenise, BM25. It needs no schema change and stores nothing new, so the encryption and crypto-shredding argument (deleting a user's key makes all their content unreadable) stays as it is. The size limit is measured in R-16 and written here; above it the request answers a fixed `422` (R-20). Memory stays bounded because only per-item term counts are kept (R-4, R-20). For the limit, a candidate cap and a per-process concurrency limit would both work; the cap is chosen because it is stateless and gives the same answer to the same request. A per-process limit would answer differently depending on what other users are searching at that moment, which is both confusing and a small signal about other users' activity. Rejected: **a per-user blind index** (issue option 2: an HMAC of each term under a per-user key, stored per item). It is faster at large sizes, but anyone reading the database learns how often each hashed term occurs, which items share terms and how long items are; common terms can be guessed by frequency. It also adds a table and a key, must be rebuilt for every edit and deleted with the item, and BM25 still needs the per-item frequencies it would store. For personal archives of a few thousand items, the in-memory cost is in line with semantic search's, so the leak buys nothing yet. *Measured (validation §4, 2026-11-28): the limit is 2 000 candidate items (341 ms median; 2 500 take 577 ms), set by latency, not memory (at most 33 MiB more with 4 concurrent searches at 25 000 items). `KEYWORD_MAX_CANDIDATES` = 2 000. Larger archives search keyword or hybrid with a date range, or use `SEMANTIC`.*
2. **BM25 with a title weight of 2, no stemming, no stop words** (R-3, R-4). BM25 is the standard keyword baseline in the IR literature, which makes FR-5's comparison meaningful to a reader. Rejected: counting matched terms only (no length or rarity weighting, ties everywhere); TF-IDF cosine (weaker than BM25 on short texts and no more work to avoid). The parameter values are the common defaults and stay *proposed* until R-14.
3. **Title and description only.** The source URL is not searched: its path words are noisy (ids, slugs) and FR-3's "queryable" is met by the platform and content-type filters. Rejected: including the URL host and path as a third field, which adds a third decryption per item.
4. **No `matchedChunk` for keyword hits** (R-8), as BAC-56 R-12 allows. Chunks may not exist yet when keyword runs, and inventing a snippet from the description needs its own cut-around-the-match rule. Rejected: pointing at the chunk that contains the first matched term, which needs the chunk texts decrypted for every candidate.
5. **`HYBRID` fails with `503` when the model is down** (R-12), instead of returning keyword results. The same URL must mean the same ranking, otherwise results recorded under `HYBRID` can't be compared (BAC-56 Decision 1's reasoning). The dashboard can offer `KEYWORD` when it sees the `503`.
6. **No class-diagram or schema change.** `SearchService.keywordSearch` already exists; it is `keyword_rank`. No column or table is added.
