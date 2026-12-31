# BAC-100 plan

1. **Spec** (this pull request, stacked on BAC-99's dashboard pull request #192): requirement, plan, validation, change log. BAC-99 §3 points to this issue (R-8).
2. **Server, tests first** (`server/tests/test_search_keyword.py`): `part_of` pairs from R-1; `make_doc` counts a part word at a quarter, a form is not also counted as a part word, one term can hold two query terms (R-2); `bm25` ranks exact, then form, then part word (R-3).
3. **`server/app/search/keyword.py`:** `PART_MIN`, `PART_WEIGHT`, `part_of`; `make_doc` checks part words after exact matches and forms. To keep R-5, a query term is only looked for inside the terms of a field when it occurs in the field's folded text at all (one string search per query term and field). `terms` is split into folding and splitting so `make_doc` folds each field once. `keyword_rank` doesn't change.
4. **Measure:** `queries_partwords.tsv` (R-6) and a test that each of its query words occurs in its targets only inside a longer word. Run all three modes on the three files with the real model against a local PostgreSQL, with part words off (BAC-99 alone) and on (R-7). Time `make_doc` and `bm25` over 2 000 synthetic items against BAC-99's code (R-5). Record in `validation.md`.
5. **Report:** rebase BAC-99's report pull request (#193) on the code pull request; its Search paragraph names part words and its table takes the numbers of step 4 (R-8). Top-level `CHANGELOG.md` entry with each pull request.
6. **Deploy** after merge, then search the real archive for `wasi` (M1).

| Risk | Handling |
|---|---|
| False matches (`king` in `baking`, `rust` in `trust`) push results down | Quarter weight puts them below exact matches and forms (decision 3); counted as extra results per query (validation §2). |
| The check slows keyword search past the cap's latency | The text pre-check in step 3; timed in step 4 (R-5). |
| Samuel's report pull request #195 says part words find nothing | Its sentence is reworded with him before either report pull request merges. |
