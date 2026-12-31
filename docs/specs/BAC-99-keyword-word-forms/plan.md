# BAC-99 plan

1. **Spec** (this pull request): requirement, plan, validation, change log. BAC-55 R-3 and BAC-60 R-7 get a pointer to this issue (R-10).
2. **Server, failing tests first** (`server/tests/test_search_keyword.py`): `same_word` pairs from R-1, both ways; `make_doc` counts a form at half weight (R-2), exact matches unchanged, no double count; `bm25` document frequency with forms (R-3); `test_no_stemming_is_a_known_limit` replaced by the word-form rules.
3. **`server/app/search/keyword.py`:** `FORM_MIN`, `FORM_MAX_EXTRA`, `FORM_WEIGHT`, `same_word`; `make_doc` counts forms. `Doc.counts` holds floats. To keep R-6, a term is only compared with the query terms when its first `FORM_MIN` characters equal a query term's; forms of one word always share those. `keyword_rank` doesn't change.
4. **Measure:** `queries_wordforms.tsv` (R-8); `eval_search.py` takes `--queries <file>` (default `queries.tsv`). Run all three modes on both files with the real model against a local PostgreSQL (R-9). Measure `make_doc` time over 2 000 synthetic items with and without forms (R-6). Record in `validation.md`.
5. **Dashboard, separate pull request:** `searchStatus` in `dashboard/src/App.tsx` picks R-7's text when the shown search's mode is `KEYWORD`; test in `App.test.tsx`. Screenshots at 1280 and 390 px with sample data.
6. **Report:** Search Quality table and paragraph with the new numbers and date (R-10); the Implementation paragraph on keyword search mentions word forms. Top-level `CHANGELOG.md` entry with each pull request.
7. **Deploy** after merge (server through the existing deploy, dashboard through Firebase Hosting), then repeat the four queries of requirement §1 on the real archive (M1, M2).

| Risk | Handling |
|---|---|
| False matches (`story`/`storage`) push results down | Half weight puts them below exact matches (decision 2); measured as extra results per query (decision 3). |
| The extra check slows keyword search past the cap's latency | The first-letters filter in step 3; measured in step 4 (R-6). |
| Better keyword numbers change the report's comparison | The table is measured again for all modes and both query files, not only keyword (R-9, R-10). |
