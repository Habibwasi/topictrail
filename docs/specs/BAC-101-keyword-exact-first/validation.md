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

### All three modes (plan step 4, 2026-12-31)

Through `SearchService.search` with the real model (`intfloat/multilingual-e5-small` at `614241f622f5`) against a local PostgreSQL 16. Unlike the earlier BAC-99 and BAC-100 runs, every setting is measured on **one** embedded corpus, so the item IDs that break ties (BAC-55 R-6) are the same for all three; the whole run was repeated on a second corpus. Each cell is recall@10 / MRR / nDCG@10.

| Query file | Setting | Corpus 1: KEYWORD | HYBRID | Corpus 2: KEYWORD | HYBRID |
|---|---|---|---|---|---|
| `queries.tsv` (30) | BAC-99 | 0.633 / 0.750 / 0.609 | 0.828 / 0.867 / 0.758 | 0.644 / 0.753 / 0.615 | 0.828 / 0.867 / 0.761 |
| `queries.tsv` (30) | BAC-100 | 0.650 / 0.750 / 0.613 | 0.828 / 0.867 / 0.760 | 0.661 / 0.753 / 0.620 | 0.828 / 0.867 / 0.764 |
| `queries.tsv` (30) | BAC-101 | 0.650 / 0.750 / 0.613 | 0.828 / 0.867 / 0.760 | 0.661 / 0.753 / 0.620 | 0.828 / 0.867 / 0.764 |
| `queries_wordforms.tsv` (35) | all three | 1.000 / 1.000 / 0.996 | 1.000 / 1.000 / 0.998 | same | same |
| `queries_partwords.tsv` (12) | BAC-99 | 0.250 / 0.194 / 0.208 | 0.917 / 0.686 / 0.741 | same | same |
| `queries_partwords.tsv` (12) | BAC-100 | 1.000 / 0.958 / 0.969 | 1.000 / 0.958 / 0.969 | 1.000 / 1.000 / 1.000 | 1.000 / 1.000 / 1.000 |
| `queries_partwords.tsv` (12) | BAC-101 | same as BAC-100 | same as BAC-100 | same as BAC-100 | same as BAC-100 |

Semantic search is the same in every row (0.939 / 0.961 / 0.882 on `queries.tsv`, 1.000 / 1.000 / 0.999 on the word-form file, 0.917 / 0.644 / 0.710 on the part-word file).

R-6 holds: BAC-101 gives exactly BAC-100's numbers on all three files in both corpora; on these sets the change only reorders items outside the targets. Its effect is the order of real archives' false forms (M1).

The paired runs also correct BAC-100's validation §2: its hybrid MRR gain on `queries.tsv` (0.844 → 0.867) came from comparing two runs with different tie orders. On one corpus, BAC-99 already reaches 0.867; BAC-100's real gain there is one more keyword target in the top ten (0.633 → 0.650, 0.644 → 0.661). The tie order alone moves keyword recall@10 by about 0.01 between corpora.

## 3. Manual checks

| ID | Check | Expected | Proves |
|---|---|---|---|
| M1 | After deploy, keyword search on the real archive for `story` and `animate` | Every item with the exact word ranks above "Google One storage management" (`story`) and above items with only "animation" (`animate`) | R-3 |

M1 passed on 2026-12-31 on revision `topictrail-api-00013-qkc` (`main` at `01992dc`), in the deployed dashboard on Habib's archive. `story`: the four titles with the word "Story" rank 1 to 4, and the four "Google One storage management" items 8 to 11 (before: 2 to 5); titles with only a form ("Stories", "Storytime", "Storyboard") rank below them. `animate`: the three titles with "animate" or "Animate" rank 1 to 3, including "Adobe Animate Guide" at 3, above "Moho Animation Software" at 5 (before the change, Moho ranked above the Adobe guide). Only titles were checked; whether an item holds the word in its description is not visible in the list.

## 4. Checklist

- [x] T1 to T6 pass (CI on `main` at `c935318` and `01992dc`)
- [x] All-mode measurement recorded
- [x] Report updated (#193)
- [x] M1 recorded (2026-12-31)
