# BAC-100 validation

## 1. Automated tests

| ID | Test | Proves |
|---|---|---|
| T1 | `part_of` is true for `wasi`/`habibwasi`, `habib`/`habibwasi`, `vindmølle`/`havvindmølleparker`, `loven`/`persondataloven`, `rust`/`trust`; `terms("Habibwasi/topictrail")` stays `habibwasi`, `topictrail` | R-1 |
| T2 | `part_of` is false for equal terms, `habibwasi` against `wasi`, `was` (3 letters), `2026`/`x2026`, `wasi`/`habib` | R-1 |
| T3 | `make_doc`: a part word in the title counts 0.5, in the description 0.25; a form is not also counted as a part word; `persondataloven` counts for both `persondata` and `loven` | R-2 |
| T4 | `bm25`: for `wasi`, "Wasi notes" ranks above "Wasis notes" (form), which ranks above "Habibwasi notes" (part word) | R-2, R-3 |
| T5 | `make_doc` still keeps no text (existing test) | R-4 |
| T6 | `queries_partwords.tsv`: every query word occurs in its targets only inside a longer word (`test_eval_search.py`) | R-6 |
| T7 | Existing BAC-55 and BAC-99 tests pass unchanged | R-3 |
| T8 | CI: lint, tests, build | R-9 |

## 2. Measurements

### Keyword, pure ranking (2026-12-31, with the spec)

Keyword ranking only, computed over the fixture without a database (the same `make_doc` and `bm25` the service runs). "BAC-99" is the same code with part words switched off. The last column is the average number of items a query returns.

| Query file | Rule | recall@10 | MRR | nDCG@10 | results |
|---|---|---|---|---|---|
| `queries.tsv` (30) | BAC-99 | 0.661 | 0.748 | 0.616 | 13.37 |
| `queries.tsv` (30) | part words, 0.25 | 0.678 | 0.748 | 0.621 | 13.77 |
| `queries.tsv` (30) | part words, 0.5 | 0.678 | 0.748 | 0.621 | 13.77 |
| `queries_wordforms.tsv` (35) | BAC-99 | 1.000 | 1.000 | 0.996 | 2.29 |
| `queries_wordforms.tsv` (35) | part words, 0.25 | 1.000 | 1.000 | 0.996 | 2.40 |
| `queries_partwords.tsv` (12) | BAC-99 | 0.250 | 0.194 | 0.208 | 0.67 |
| `queries_partwords.tsv` (12) | part words, 0.25 | 1.000 | 1.000 | 1.000 | 1.42 |

The part-word file was written knowing the rule, so its 1.000 is an upper bound. What matters is that the two earlier files do not get worse (R-7): `queries.tsv` gains one more target in the top 10 and MRR is unchanged. The cost is about 0.4 more results per query, ranked below exact matches and forms. With `PART_MIN` = 5 the numbers were the same as BAC-99 on `queries.tsv`, but `wasi` (requirement §1) would be missed (decision 2).

Cost (R-5): `make_doc` and `bm25` over 2 000 synthetic items (10 title words, 95 description words), best of 9, laptop, against BAC-99's code: 106 → 114 ms (+7 %) for `wasi story network`, 106 → 110 ms (+5 %) for `rust borrow checker`, 100 → 102 ms (+1 %) for `data`. A first version that compared every term with every query term cost +11 % to +12 %; the text pre-check of plan step 3 brought it under 10 %.

### All three modes (plan step 4, 2026-12-31)

`eval_search.py --queries <file>` with the real model (`intfloat/multilingual-e5-small` at `614241f622f5`, fetched with `scripts/fetch_model.py`) against a local PostgreSQL 16, through `SearchService.search`. "Before" is the same code with part words switched off (`PART_MIN` set out of reach), so it is BAC-99's behaviour.

| Query file | Mode | Before: recall@10 / MRR / nDCG@10 | After: recall@10 / MRR / nDCG@10 |
|---|---|---|---|
| `queries.tsv` (30) | KEYWORD | 0.644 / 0.748 / 0.612 | 0.667 / 0.750 / 0.621 |
| `queries.tsv` (30) | SEMANTIC | 0.939 / 0.961 / 0.882 | 0.939 / 0.961 / 0.882 |
| `queries.tsv` (30) | HYBRID | 0.828 / 0.844 / 0.751 | 0.828 / 0.867 / 0.762 |
| `queries_wordforms.tsv` (35) | KEYWORD | 1.000 / 1.000 / 0.996 | 1.000 / 1.000 / 0.996 |
| `queries_wordforms.tsv` (35) | SEMANTIC | 1.000 / 1.000 / 0.999 | 1.000 / 1.000 / 0.999 |
| `queries_wordforms.tsv` (35) | HYBRID | 1.000 / 1.000 / 0.998 | 1.000 / 1.000 / 0.998 |
| `queries_partwords.tsv` (12) | KEYWORD | 0.250 / 0.194 / 0.208 | 1.000 / 1.000 / 1.000 |
| `queries_partwords.tsv` (12) | SEMANTIC | 0.917 / 0.644 / 0.710 | 0.917 / 0.644 / 0.710 |
| `queries_partwords.tsv` (12) | HYBRID | 0.917 / 0.686 / 0.741 | 1.000 / 1.000 / 1.000 |

R-7 holds: nothing gets worse. Correction (2026-12-31, BAC-101 validation §2): measured on one corpus, so that ties are ordered the same, hybrid MRR on `queries.tsv` is 0.867 with BAC-99 alone too; the hybrid gain above comes from different tie orders between the two runs. The real gain on `queries.tsv` is one more keyword target in the top ten. Unlike word forms, semantic search does not find part words well either (MRR 0.644 on the part-word file), so hybrid search gains most. The "before" keyword row (0.644 / 0.748) differs slightly from BAC-99's recorded 0.650 / 0.744: ties are ordered by item ID (BAC-55 R-6), and the IDs are new in every run.

## 3. Manual checks

| ID | Check | Expected | Proves |
|---|---|---|---|
| M1 | After deploy, keyword search on the real archive for `wasi` | Finds the `Habibwasi/topictrail` item; items with `Wasi` as a word of its own rank above it | R-1 to R-3 |

**Results (2026-12-31, revision `topictrail-api-00012`, Habib's archive in Chrome):** M1 passed. Keyword search for `wasi` returned 24 items, all with "Habibwasi" in the title (GitHub pages of `Habibwasi/topictrail`, and the Wikipedia page "Hello, Habibwasi!"); before the deploy it returned nothing. No item has `Wasi` as a word of its own, so the ranking part of M1 couldn't be seen on the archive; T4 covers it. Forms and part words could still outrank exact matches in items of different length (BAC-99 M1); BAC-101 fixes that.

## 4. Checklist

- [x] T1 to T8 pass
- [x] All-mode measurement recorded
- [x] Report updated (BAC-99's report pull request #193)
- [x] M1 recorded
