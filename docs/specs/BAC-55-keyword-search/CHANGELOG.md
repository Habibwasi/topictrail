# BAC-55 – Keyword search baseline: change log

## 2026-11-28 — BAC-55: review fixes (PR #93)

**Who:** Habib; review fixes by Samuel.

**Why:** Review of the spec PR found two points to change before code and six smaller ones. Habib had not answered, so Samuel pushed the fixes; Habib can revert any he disagrees with.

**What changed:**
1. Memory and size limit: new R-20 (count first, fixed `422` above `KEYWORD_MAX_CANDIDATES`, texts read in batches of 500, only per-item term counts kept); R-4, R-7, R-16 and Decision 1 updated; peak RSS added to the §4 table. A candidate cap was chosen over a per-process limit because it is stateless and answers the same request the same way.
2. R-10: `hybrid_rank` embeds the query first, "keyword runs first" removed; plan step 3 splits `semantic_rank`; new validation rows (failing embedder never reads item text, one embed call, `503` before `422`).
3. Plan step 6 now lists the `bench_search.py` changes (`--mode`, the `KEYWORD_MAX_CANDIDATES` override so 25 000 items don't hit the `422`, `limit` 25, descriptions, HYBRID columns, the `--ks` sweep, 4 connections for the concurrent searches) and a valid memory method (sampled RSS minus the RSS before the searches, one process per size, instead of `ru_maxrss`). New check M6 repeats the memory check on Cloud Run, because laptop RSS only approximates it. Step 6 is 3.5 h; the total is 13 h (the sum of the steps).
9. Second round (re-review): step 2 says the filter builder is extracted from `list_page` (it builds the clauses inline), not reused, and is 1.5 h; step 6 and R-16 say where tokenising time is counted (in the fetch + decrypt + tokenise column); R-20 says the count and the batch reads are not one snapshot (harmless); R-20 and the BAC-60 note state that a default `HYBRID` search over an archive above the cap gets `422`; step 7 adds `docs/design/TopicTrail_High_Level_Architecture.md:358` ("keyword ranking is not implemented yet").
4. R-15 and validation: distractors that share only "models" with the query `llm models`, an LLM item with the term only in its description, and a field-weight row.
5. R-9: caveat that `HYBRID` paging is unstable while embedding jobs finish; plan steps 4 and 7 put it in `openapi.yaml` and the BAC-60 spec.
6. R-16: the 500 ms budget includes the `_hits` page decryption and excludes HTTP and JSON.
7. Plan step 7: update the stale comment in `dashboard/src/search.ts:6`.
8. Wording: the defensive-`422` sentence in plan step 3 is deleted; the "same function" validation row is split into a symmetry row and a no-stemming row.

**Backup:** Git history.

## 2026-11-27 — Spec written

**Who:** Habib.

**Why:** BAC-55 is next in the sprint and the spec must be agreed before code. BAC-56 merged and deployed on 2026-11-24, so this issue also switches `HYBRID` (the contract's default) on, which BAC-56 left at `422`.

**What changed:** `requirement.md` (R-1 … R-19, six proposed decisions: in-memory BM25 over decrypted title and description with no stored index, title weight 2, no stemming, no URL field, no `matchedChunk` for keyword hits, `HYBRID` answers `503` when the model is down), `plan.md` (steps 0–8, about 9 h), `validation.md` (tests, manual checks M1–M5 including the production log check handed over from BAC-54 M7, empty measurement tables). Samuel reviews in the spec PR.
