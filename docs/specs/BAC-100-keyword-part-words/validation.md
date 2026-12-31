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

### All three modes (plan step 4)

To be filled in with the code pull request.

## 3. Manual checks

| ID | Check | Expected | Proves |
|---|---|---|---|
| M1 | After deploy, keyword search on the real archive for `wasi` | Finds the `Habibwasi/topictrail` item; items with `Wasi` as a word of its own rank above it | R-1 to R-3 |

## 4. Checklist

- [ ] T1 to T8 pass
- [ ] All-mode measurement recorded
- [ ] Report updated (in BAC-99's report pull request)
- [ ] M1 recorded
