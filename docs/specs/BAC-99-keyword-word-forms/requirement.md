# BAC-99 – Keyword search: match word forms, and say why a keyword search is empty

Status: drafted 2026-12-31.

Builds on: BAC-55 (keyword search, `app/search/keyword.py`, R-3 "no stemming"), BAC-60 (dashboard search, R-7 empty-result message), BAC-56 (`eval_search.py`, the labelled set R-21).

## 1. Problem

BAC-55 matches whole words exactly. It has no stemming, because the archive mixes languages and a wrong stemmer is worse than none (BAC-55 R-3). On 2026-12-31, searching Habib's archive in the deployed dashboard showed what this costs:

| Keyword query | Found | Missed |
|---|---|---|
| `story` | 9 items | "How to Tell Better **Stories**…" |
| `stories` | 1 item | every "…**Story**" title |
| `animate` | 4 items | the many "**animation**" videos |
| `perceptrons` | nothing | 4 items about the **perceptron** |

When nothing matches, the dashboard says "No matching items. Recently captured items may not be searchable yet." (BAC-60 R-7). For keyword search that points to the wrong cause: the items are searchable, the words just don't match.

The archive is mostly English, Bengali, Urdu in Latin letters, Turkish and Arabic, with some Danish. That rules out a stemmer for one language.

## 2. Context

| Source | What it fixes for this issue |
|---|---|
| BAC-55 R-3, R-4 | Terms: NFKC, casefold, accents removed, split on non-alphanumerics, one-letter terms dropped. BM25 with title weight 2, `k1` 1.2, `b` 0.75. |
| BAC-55 R-13, R-20, Decision 1 | Ranked in memory over decrypted text. No stored index; per item, only counts of the query's terms outlive the batch. Candidate cap of 2 000 items, set from latency. |
| BAC-55 Decision 2 | BM25 is the baseline that FR-5 compares against. |
| BAC-60 R-7 | The empty-result message. |
| Report §5 (Search Quality) | Table of recall@10, MRR and nDCG@10 per mode, "for the deployed code". |

## 3. Scope

In: matching other forms of a query word in keyword and hybrid search, and the dashboard's empty-result message in keyword mode.

Out: synonyms, typo tolerance, phrase or boolean queries, compound splitting (Danish `vindmøllepark` does not match `vindmølle`; now BAC-100, which finds a query word inside a longer word), searching text the extension doesn't capture (BAC-75), and the semantic ranking.

## 4. Requirements

### Word forms (server)

- **R-1** Two different terms are *forms of one word* when all of these hold:
  1. both have at least `FORM_MIN` = 4 characters and contain letters only;
  2. their lengths differ by at most `FORM_MAX_EXTRA` = 3;
  3. one starts with the other's *stem*: the term minus its last two characters, but never shorter than `FORM_MIN`.

  Examples: `story`/`stories`, `animate`/`animation`, `perceptron`/`perceptrons`, `network`/`networks`, `vindmølle`/`vindmøller`. Not forms: `anime`/`animation` (lengths differ by 4), `run`/`running` (under 4 letters), `1920`/`19200` (digits).
- **R-2** In `make_doc`, an item term that is a form of a query term counts `FORM_WEIGHT` = 0.5 of what an exact match counts (title 1, description 0.5). An exact match counts as before. A term that matches a query term exactly is not also counted as a form of another query term.
- **R-3** Document frequency counts an item for a query term when it holds the term or a form of it. IDF, length normalisation, ordering, ties and `depth` are unchanged (BAC-55 R-5, R-6).
- **R-4** The rule depends only on the two strings, so it works the same for any language whose words change at the end. No word list, stemmer, language detection or model.
- **R-5** BAC-55's privacy and memory rules still hold: nothing is stored or logged, and per item only the counts of the query's terms outlive the batch. No cache of item terms.
- **R-6** The added cost of R-1 to R-3 stays within 10 % of the keyword ranking time at the 2 000-item cap, so the cap (BAC-55 R-20) stays valid without being measured again.

### Dashboard

- **R-7** When a search in `KEYWORD` mode returns nothing, the status line says: "No item contains these words. Try other words, or Semantic search to search by meaning." `SEMANTIC` and `HYBRID` keep BAC-60 R-7's text.

### Measurement and documents

- **R-8** A second labelled query file, `server/tests/fixtures/search_eval/queries_wordforms.tsv` (synthetic, no captured data), has queries that use another form of a word in their target items. `eval_search.py` can run it.
- **R-9** On the existing labelled set (`queries.tsv`), keyword recall@10, MRR and nDCG@10 are no lower than before. All three modes are measured again on both files.
- **R-10** BAC-55 R-3 and BAC-60 R-7 point to this issue. The report's Search Quality table and its text are updated with the new numbers, with the date.
- **R-11** Lint, tests and build pass in CI.

## 5. Decisions

1. **A string rule, not a stemmer** (R-1, R-4). Snowball has English and Danish stemmers but none for Bengali or Urdu in Latin letters, and choosing one per item would need language detection. The rule handles endings in any language. Cost: some false matches that share a beginning, such as `story`/`storage` and `care`/`career`. Rejected: prefix matching on the query only (`stories` would miss `story`); fuzzy or edit-distance matching (matches typos too, and costs more per term).
2. **Half weight for a word form** (R-2). Exact matches rank first, so the false matches of decision 1 fall below them. On `queries.tsv`, 0.25 lowered keyword recall@10 to 0.644, and 0.75 or 1.0 lowered MRR to 0.739; 0.5 was best on both (0.661, 0.748).
3. **`FORM_MAX_EXTRA` = 3** (R-1). With no length limit, keyword recall@10 on `queries.tsv` rose to 0.711, but long compounds and unrelated long words matched. With 3 it rose to 0.661, and on average 1.1 more items per query were returned (5.75 → 6.83), measured over both query files.
4. **The empty message names the mode's cause** (R-7). Keyword search finds nothing when no words match; that it's still embedding a new item applies to semantic search only.
