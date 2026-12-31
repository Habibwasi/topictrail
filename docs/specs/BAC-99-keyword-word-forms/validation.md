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

### All three modes (plan step 4, 2026-12-31)

`eval_search.py --queries <file>` with the real model (`614241f622f5|centre-1|chunker-2`, K = 400) against a local PostgreSQL 16, through `SearchService.search`. "Before" is the same code with the word-form rule switched off (`FORM_MAX_EXTRA = -1`), so it is BAC-55's behaviour.

| Query file | Mode | Before: recall@10 / MRR / nDCG@10 | After: recall@10 / MRR / nDCG@10 |
|---|---|---|---|
| `queries.tsv` (30) | KEYWORD | 0.583 / 0.698 / 0.557 | 0.650 / 0.744 / 0.612 |
| `queries.tsv` (30) | SEMANTIC | 0.939 / 0.961 / 0.882 | 0.939 / 0.961 / 0.882 |
| `queries.tsv` (30) | HYBRID | 0.794 / 0.828 / 0.718 | 0.828 / 0.844 / 0.746 |
| `queries_wordforms.tsv` (35) | KEYWORD | 0.686 / 0.686 / 0.671 | 1.000 / 1.000 / 0.996 |
| `queries_wordforms.tsv` (35) | SEMANTIC | 1.000 / 1.000 / 0.999 | 1.000 / 1.000 / 0.999 |
| `queries_wordforms.tsv` (35) | HYBRID | 1.000 / 0.986 / 0.986 | 1.000 / 1.000 / 0.998 |

R-9 holds: keyword gets better on `queries.tsv` and nothing gets worse. Semantic search already finds word forms, so the change matters for keyword and hybrid search. Through the service, keyword recall@10 on `queries.tsv` is 0.650, not the 0.661 of the pure run above: ties are ordered by item ID (BAC-55 R-6), and the IDs differ between the two runs. The "before" row matches the report's table (0.583 / 0.698 / 0.559) up to the same tie order.

## 3. Manual checks

| ID | Check | Expected | Proves |
|---|---|---|---|
| M1 | After deploy, keyword search on the real archive for `story`, `stories`, `animate`, `perceptrons` | Each finds the items of requirement §1; exact matches first | R-1 to R-3 |
| M2 | A keyword search with no match | R-7's text | R-7 |

**Results (2026-12-31, revision `topictrail-api-00012`, Habib's archive in Chrome):**

| Query | Before (requirement §1) | After |
|---|---|---|
| `story` | 9 items | 25+ items: the "Story" titles and "How to Tell Better **Stories**…" |
| `stories` | 1 item | 11 items: "Better Stories" first, then the four "…**Story**" titles |
| `animate` | 4 items | 25+ items, mostly "**animation**" videos; the two titles with "Animate" rank first |
| `perceptrons` | nothing | 3 items about the perceptron |

M1 finds every item of requirement §1, but "exact matches first" does **not** always hold. For `story`, four copies of "Google One storage management" (`storage` is a form of `story` under R-1, a known false match of decision 1) rank 2nd to 5th, above "…Islamic Anime Story" titles that hold the exact word. For `animate`, "Moho Animation Software" ranks above "[Adobe Animate Guide 2026]". BM25 favours short items with many forms over long items with one exact word; half weight only puts a form below the exact word in items of equal length (T4). Other false matches seen: `animals` and `Animes` for `animate`. BAC-101 (2026-12-31) fixes the order: per query word, exact matches score above forms and part words.

M2 passed: a keyword search for a nonsense word showed "No item contains these words. Try other words, or Semantic search to search by meaning."

## 4. Checklist

- [ ] T1 to T8 pass (T1 to T6 and T7 pass locally; CI pending)
- [x] All-mode measurement recorded
- [x] Report updated (pull request; merge after deploy)
- [x] M2 recorded
- [x] M1 recorded (passes on recall; exact matches were not always first, see above; fixed by BAC-101)
