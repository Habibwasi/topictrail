# BAC-101 – Keyword search: exact matches rank above word forms and part words

Status: drafted 2026-12-31.

Builds on: BAC-55 (BM25, `app/search/keyword.py`), BAC-99 (word forms at half weight), BAC-100 (part words at a quarter).

## 1. Problem

BAC-99 and BAC-100 were deployed on 2026-12-31 (revision `topictrail-api-00012`). BAC-99's manual check M1 on Habib's archive showed that exact matches do not always come first:

| Keyword query | Ranked too high | Below it, with the exact word |
|---|---|---|
| `story` | four "Google One storage management" items, places 2 to 5 (`storage` is a form of `story`) | "…Islamic Anime Story" titles |
| `animate` | "Moho Animation Software", place 3 | "[Adobe Animate Guide 2026]", place 4 |

Half and quarter weight only keep a form below the exact word in items of equal length (BAC-99 T4). BM25 favours short items and repeated terms, so a short item with a form five times beats a long item with the exact word once. Habib decided that exact matches must rank first.

## 2. Context

| Source | What it fixes for this issue |
|---|---|
| BAC-55 R-4 to R-6 | BM25: IDF, `k1` 1.2, `b` 0.75, length normalisation, scores rounded to 6 decimals, ties by item ID. |
| BAC-99 R-2, BAC-100 R-2 | A form counts half, a part word a quarter, in `make_doc`. |
| API contract (`openapi.yaml`, `score`) | "Higher is better; only comparable within one response." The order must follow the score. |

## 3. Scope

In: keyword ranking, and through it hybrid search's keyword list.

Out: removing false forms such as `storage` for `story` (they stay, below exact matches), the semantic ranking, the weights of BAC-99 and BAC-100.

## 4. Requirements

- **R-1** `make_doc` also records which query terms the item holds *only inexactly*: as a form or part word, never as the exact term. It records query terms only, never item text.
- **R-2** In `bm25`, for each query term: when the highest score that an item holding the term only inexactly gets for that term is more than `EXACT_MARGIN` = 0.9 of the lowest score an item holding it exactly gets, every inexact score for that term is multiplied by one factor, so the highest becomes `EXACT_MARGIN` of the lowest exact one. Inexact scores keep their order among themselves, and are never raised.
- **R-3** Other query terms and items holding the term exactly are not changed. So for a one-word query, every item with the exact word ranks above every item that has only a form or part of it. For a query of several words, each word's share follows the same rule, and the shares add up as before.
- **R-4** The score still decides the order (API contract). BAC-55's privacy and memory rules hold: nothing is stored or logged, and no text is kept per item.
- **R-5** The added cost stays within 10 % of `make_doc` and `bm25` time over 2 000 items.
- **R-6** On the three labelled query files, keyword recall@10 and MRR are no lower than with BAC-100 alone. All three modes are measured on the three files.
- **R-7** The report's Search paragraph says that exact matches of a word rank above its forms and part words, with the table numbers of R-6 (in BAC-99's report pull request #193). BAC-99 and BAC-100's validation files point to this issue.
- **R-8** Lint, tests and build pass in CI.

## 5. Decisions

1. **Per query word, not per item** (R-2, R-3). Putting every item with any exact query word in a higher tier lowered keyword recall@10 on `queries.tsv` from 0.678 to 0.644: in a query of several words, an item that holds one common word exactly jumped above relevant items that matched the rarer words as forms. Tiers by the number of matched words, then exact words, were as low (0.644). Scaling each word's inexact scores below its exact ones lost nothing on any file (validation §2).
2. **Scale, not cut off** (R-2). Scaling keeps the order among inexact matches and their BM25 information. A fixed cap would make all inexact matches of a word equal.
3. **`EXACT_MARGIN` = 0.9** (R-2). It leaves a clear gap after rounding to 6 decimals but shrinks inexact scores as little as needed: in a query of several words they still add to the item's score. On the labelled files 0.9 and 0.99 gave the same numbers as BAC-100; 0.5 lowered MRR on the word-form file from 1.000 to 0.986 (validation §2).
4. **The order stays in the score** (R-4). Sorting by tier and then score would break the contract's "higher is better" when scores are shown or compared.
