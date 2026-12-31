# BAC-101 validation

## 1. Automated tests

| ID | Test | Proves |
|---|---|---|
| T1 | `make_doc` marks `story` (only "stories") and `wasi` (only "Habibwasi") as inexact, `rust` (exact) not; an item with both "Story" and "stories" is exact | R-1 |
| T2 | `bm25`: a short item with "storage" five times ranks below a long item with "Story" once (the deployed `story` case; without the scaling the order is reversed); for `animate`, both items with the exact word rank above "Animation" and "animated" items | R-3 |
| T3 | `bm25`: the highest inexact score becomes `EXACT_MARGIN` of the lowest exact one and inexact scores keep their order; inexact scores already below are not changed; the share of another query term is not changed | R-2, R-3 |
| T4 | `make_doc` keeps no text; the new field holds query terms only (existing test, extended) | R-4 |
| T5 | Existing BAC-55, BAC-99 and BAC-100 tests pass unchanged (a hand-built `Doc` has no inexact terms) | R-3 |
| T6 | CI: lint, tests, build | R-8 |

## 2. Measurements

### Keyword, pure ranking (2026-12-31, with the spec)

Keyword ranking only, over the fixture without a database. "BAC-100" is the same code with the scaling switched off.

| Query file | Rule | recall@10 | MRR | nDCG@10 |
|---|---|---|---|---|
| `queries.tsv` (30) | BAC-100 | 0.678 | 0.748 | 0.621 |
| `queries.tsv` (30) | margin 0.5 / 0.9 / 0.99 | 0.678 | 0.748 | 0.621 |
| `queries_wordforms.tsv` (35) | BAC-100 | 1.000 | 1.000 | 0.996 |
| `queries_wordforms.tsv` (35) | margin 0.5 | 1.000 | 0.986 | 0.985 |
| `queries_wordforms.tsv` (35) | margin 0.9 or 0.99 | 1.000 | 1.000 | 0.996 |
| `queries_partwords.tsv` (12) | BAC-100 and every margin | 1.000 | 1.000 | 1.000 |

Rejected variants (decision 1), on `queries.tsv`: any exact word puts the item in a higher tier 0.644 / 0.733 / 0.602; tier by number of exact words 0.644 / 0.708 / 0.594; tier by number of matched words, then exact words 0.644 / 0.706 / 0.594. Only one-word queries tiered: same as BAC-100 (the file has no one-word query that changes).

Cost (R-5): `make_doc` and `bm25` over 2 000 synthetic items, best of 9, against BAC-100's code: −3 %, +3 % and +1 % for three queries, within run-to-run noise (measured while the evaluation below ran on the same laptop).

### All three modes (plan step 4)

To be filled in with the code pull request.

## 3. Manual checks

| ID | Check | Expected | Proves |
|---|---|---|---|
| M1 | After deploy, keyword search on the real archive for `story` and `animate` | Every item with the exact word ranks above "Google One storage management" (`story`) and above items with only "animation" (`animate`) | R-3 |

## 4. Checklist

- [ ] T1 to T6 pass
- [ ] All-mode measurement recorded
- [ ] Report updated (#193)
- [ ] M1 recorded
