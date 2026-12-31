# BAC-101 plan

1. **Spec** (this pull request): requirement, plan, validation, change log.
2. **Server, tests first** (`server/tests/test_search_keyword.py`): `make_doc` marks terms held only inexactly (R-1); the deployed `story` and `animate` cases rank exact matches first (R-3); scaling hits only inexact scores of that term, keeps their order and margin, and never raises them (R-2); the no-text test includes the new field (R-4).
3. **`server/app/search/keyword.py`:** `Doc.inexact` (a frozen set of query terms, empty by default so a `Doc` built by hand means exact matches, as before); `make_doc` fills it; `bm25` computes each item's per-term BM25 share, then scales the inexact shares per term (R-2), then sums. `EXACT_MARGIN` = 0.9. `keyword_rank` doesn't change.
4. **Measure:** run all three modes on the three query files with the real model against a local PostgreSQL, with the scaling off (BAC-100 alone) and on (R-6). Time `make_doc` and `bm25` over 2 000 synthetic items against BAC-100's code (R-5). Record in `validation.md`.
5. **Report:** update #193's Search paragraph and, if they change, the table numbers (R-7). Top-level `CHANGELOG.md` entry with each pull request.
6. **Deploy** after merge, then repeat `story` and `animate` on the real archive (M1).

| Risk | Handling |
|---|---|
| Exact-first hurts queries of several words | Applied per word, not per item (decision 1); measured on `queries.tsv` (R-6). |
| Scores no longer follow the order | The scaling changes the score itself (decision 4). |
