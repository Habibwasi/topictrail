# BAC-99 validation

## 1. Automated tests

| ID | Test | Proves |
|---|---|---|
| T1 | `same_word` is true for `story`/`stories`, `animate`/`animation`, `perceptron`/`perceptrons`, `network`/`networks`, `vindmølle`/`vindmøller`, in both orders | R-1, R-4 |
| T2 | `same_word` is false for equal terms, `anime`/`animation`, `run`/`running`, `1920`/`19200`, `rust`/`trust` | R-1 |
| T3 | `make_doc`: a form in the title counts 1, in the description 0.5; an exact match counts as before; a term that equals one query term isn't also counted as a form of another | R-2 |
| T4 | `bm25`: an item with only a form of the query term is ranked, below an item of equal length with the exact term | R-2, R-3 |
| T5 | `make_doc` still keeps no text (existing test) | R-5 |
| T6 | Existing BAC-55 tests pass unchanged, apart from the replaced no-stemming test | R-3 |
| T7 | Dashboard: an empty `KEYWORD` search shows R-7's text; an empty `SEMANTIC` search keeps BAC-60 R-7's text | R-7 |
| T8 | CI: lint, tests, build | R-11 |

## 2. Measurements

### Keyword, pure ranking (2026-12-31, before the code pull request)

Keyword ranking only, computed over the fixture without a database (the same `make_doc` and `bm25` the service runs).

| Query file | Rule | recall@10 | MRR | nDCG@10 |
|---|---|---|---|---|
| `queries.tsv` (30) | exact (BAC-55) | 0.583 | 0.698 | 0.558 |
| `queries.tsv` (30) | word forms | 0.661 | 0.748 | 0.616 |
| `queries_wordforms.tsv` (35) | exact (BAC-55) | 0.686 | 0.686 | 0.671 |
| `queries_wordforms.tsv` (35) | word forms | 1.000 | 1.000 | 0.996 |

The word-form file was written knowing the rule, so its 1.000 is an upper bound. The evidence that matters is that `queries.tsv`, written before this issue, gets better and not worse (R-9).

Cost (R-6): `make_doc` over 2 000 synthetic items (10 title words, 95 description words, 3 query terms), laptop: about 200 ms both with and without forms, run to run noise larger than the difference. Without the first-letters filter of plan step 3 it was 642 ms against 291 ms.

### All three modes (plan step 4)

To fill in: `eval_search.py` with the real model, both query files.

| Query file | Mode | recall@10 | MRR | nDCG@10 |
|---|---|---|---|---|
| | | | | |

## 3. Manual checks

| ID | Check | Expected | Proves |
|---|---|---|---|
| M1 | After deploy, keyword search on the real archive for `story`, `stories`, `animate`, `perceptrons` | Each finds the items of requirement §1; exact matches first | R-1 to R-3 |
| M2 | A keyword search with no match | R-7's text | R-7 |

## 4. Checklist

- [ ] T1 to T8 pass
- [ ] All-mode measurement recorded
- [ ] Report updated
- [ ] M1, M2 recorded
