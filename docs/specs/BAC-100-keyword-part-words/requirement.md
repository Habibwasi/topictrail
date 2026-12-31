# BAC-100 – Keyword search: find a query word inside a longer word

Status: drafted 2026-12-31.

Builds on: BAC-55 (keyword search, `app/search/keyword.py`), BAC-99 (word forms, stacked below this issue), BAC-56 (`eval_search.py`, the labelled set R-21).

## 1. Problem

On 2026-12-31 a keyword search for `wasi` in Habib's archive found nothing, although "Habibwasi" is in the item's title (the GitHub repository `Habibwasi/topictrail`); `Habib` found items only where it stands as a word of its own. Keyword search splits text into words, so `Habibwasi/topictrail` gives the terms `habibwasi` and `topictrail`, and a query term must equal a term (BAC-55) or be a form of it (BAC-99: same start, lengths at most 3 apart). A name joined to another word, or part of a compound, never matches:

| Keyword query | Item word | Matched before |
|---|---|---|
| `wasi`, `habib` | Habibwasi | no |
| `loven` | Persondataloven | no |
| `vindmølle` | Havvindmølleparker | no (BAC-99 left compounds out) |
| `frames` | dataframes | no |

To the user, `wasi` and `Habibwasi` are the same name, so the search should find the item.

## 2. Context

| Source | What it fixes for this issue |
|---|---|
| BAC-55 R-3 to R-6, R-20 | Terms, BM25 with title weight 2, in-memory ranking over decrypted text, the 2 000-item cap. |
| BAC-99 R-1 to R-6 | Word forms count half; the first-four-letters filter; the 10 % cost limit. |
| BAC-99 §3 | Compound splitting was out of scope there; this issue covers it. |
| Report §5 (Search Quality) | Table "for the deployed code"; BAC-99's report pull request (#193) updates it. |

## 3. Scope

In: matching a query term that occurs inside a longer term of the title or description, in keyword and hybrid search.

Out: the reverse (a query `habibwasi` finding an item with `Habib Wasi`), searching the source URL, typo tolerance, the semantic ranking.

## 4. Requirements

- **R-1** A query term is *part of* an item term when the query term has at least `PART_MIN` = 4 characters, contains letters only, and occurs anywhere inside the longer item term. Examples: `wasi` and `habib` in `habibwasi`, `loven` in `persondataloven`, `vindmølle` in `havvindmølleparker`. Not part words: equal terms (an exact match), `was` (under 4 letters), `2026` in `x2026` (digits), `habibwasi` against `wasi` (only the query term is looked for inside the item term).
- **R-2** In `make_doc`, a part word counts `PART_WEIGHT` = 0.25 of an exact match (title 0.5, description 0.25). Each item term counts once, for its best match: exact first, then a form (BAC-99), then a part word. One item term can hold several query terms (`persondataloven` for `persondata loven`).
- **R-3** Document frequency counts an item for a query term when it holds the term, a form of it, or the term inside a longer term. IDF, length normalisation, ordering, ties and `depth` are unchanged.
- **R-4** BAC-55's privacy and memory rules still hold: nothing is stored or logged, per item only the counts of the query's terms outlive the batch, no cache of item terms.
- **R-5** The added cost stays within 10 % of `make_doc` and `bm25` time over 2 000 items (BAC-99 R-6), so the cap (BAC-55 R-20) stays valid.
- **R-6** A third labelled query file, `server/tests/fixtures/search_eval/queries_partwords.tsv` (synthetic, no captured data), has queries whose words occur in their targets only inside a longer word. `eval_search.py --queries` runs it.
- **R-7** On `queries.tsv` and `queries_wordforms.tsv`, keyword recall@10 and MRR are no lower than with BAC-99 alone. All three modes are measured on the three files.
- **R-8** The report's Search paragraph says that a query word inside a longer word counts a quarter, and the Search Quality table gets the new numbers (in BAC-99's report pull request, rebased on this one). BAC-99 §3 points to this issue.
- **R-9** Lint, tests and build pass in CI.

## 5. Decisions

1. **Anywhere inside, not only at the start or end** (R-1). `wasi` is at the end of `habibwasi`, `vindmølle` in the middle of `havvindmølleparker`. Rules for start or end only would miss the middle of compounds and would not remove the false matches either: most of them are at the end (`king` in `baking`, `rust` in `trust`).
2. **4 letters at least** (R-1). `wasi` has 4. With 5, the name in §1 would still be missed; with 3, short words like `art` would match inside hundreds of words.
3. **A quarter weight** (R-2). Part words are noisier than word forms (`king` in `baking`, `arch` in `search`), so they rank below forms (0.5) and exact matches (1). On the labelled set 0.25 and 0.5 gave the same numbers (validation §2); 0.25 keeps the order exact, form, part.
4. **Only the query term inside the item term** (§3). The reverse would need splitting the query into possible words, and the user's case is the first direction.
