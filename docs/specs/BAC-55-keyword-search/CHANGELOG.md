# BAC-55 – Keyword search baseline: change log

## 2026-12-04 — BAC-55, BAC-56: FR-5 numbers for the deployed code; OVERVIEW to-dos

**Who:** Samuel.

**Why:** BAC-56 `validation.md` section 4 still listed KEYWORD and HYBRID as "not available", although BAC-55 is merged and deployed. `OVERVIEW.md` still listed BAC-55, the redeploy from `main` and BAC-41 as to-dos.

**What changed:**
- `scripts/eval_search.py` ran on main `fcc5320` with the real model, in the same Linux x86-64 setup as the image. Recall@10 and the SEMANTIC numbers match the earlier runs; KEYWORD's and HYBRID's MRR and nDCG@10 are slightly lower than BAC-55's first run.
- BAC-56 `validation.md`: the KEYWORD and HYBRID rows now hold the numbers.
- BAC-55 `validation.md`: the re-run and the difference.
- `OVERVIEW.md`: removed the done BAC-55 block and the BAC-41 line; the BAC-54 block says production runs `main` and gives the backup retention, which replaces the "set the backup retention" to-do.

**Backup:** Git history.

## 2026-11-28 — Review fixes (PR #105)

**Who:** Habib; review fixes by Samuel.

**Why:** Review of PR #105: the spec still asked for `HYBRID` at 25 000 items and a 5 000 cap; the combining-mark table grew with the characters of users' texts for the life of the process; the cap tests didn't cover the boundary or the logs; items stored between the count and the reads could be decrypted past the cap.

**What changed:**
- `requirement.md` R-16 and R-20.4: `HYBRID` is measured up to 5 000 items, with the reason. `plan.md`: the cap is 2 000 and the `HYBRID` bench sizes are the ones run. `validation.md`: the cap rows match the tests, and the API test heading names `test_search_keyword_pg.py`.
- `app/search/keyword.py`: `_marks()` is a fixed table of every combining mark, built once from Unicode data, instead of a per-character cache. `_fold` returns the same text.
- `keyword_rank` stops decrypting at `KEYWORD_MAX_CANDIDATES`, even if items arrived after the count. R-20.5 and the plan say so.
- Tests: `test_the_cap_is_inclusive_and_its_422_is_not_logged`, `test_items_stored_after_the_count_are_not_read_past_the_cap`.

## 2026-11-28 — Code (plan steps 1–7) and measurements

**Who:** Habib.

**Why:** Spec PR #93 merged and approved by Samuel on 2026-11-28; all six decisions agreed.

**What changed:**
- `app/search/keyword.py` (terms, BM25), `items.filter_clauses` / `count_for_search` / `texts_for_search`, `keyword_rank`, `hybrid_rank`, `RANKERS` with all three modes; BAC-56 R-2's `422` removed. Tests: `test_search_keyword.py`, `test_search_keyword_pg.py`, updated BAC-56 tests. Locally 595 passed, 11 skipped; 2 failures in `test_crypto_kek.py` are POSIX file-mode checks that can't pass on Windows (code untouched; CI runs Linux).
- Step 6: `_fold` 3.4× faster (ASCII fast path, cached `translate` table). FR-5: KEYWORD 0.583 / SEMANTIC 0.939 / HYBRID 0.794 recall@10. Keyword latency 165 ms at 1 000 items, 341 ms at 2 000, 577 ms at 2 500, 4.5 s at 25 000; memory increase at most 33 MiB. **Cap set to 2 000** (not the proposed 5 000); HYBRID at the cap is 544 ms. HYBRID 25 000 not run (above the cap; hours of embedding). Details in `validation.md` §4.
- Step 7: `openapi.yaml`, architecture guide, READMEs, `dashboard/src/search.ts` comment, notes in the BAC-41, BAC-56 and BAC-60 specs.

- Samuel's four wording nits from the PR #93 review: "RSS increase" instead of "peak RSS" / "peak process memory" in R-16, the validation definition of done and plan (layout, step 6, risks); plan step 6 says the bench starts one process per `--sizes` value; item 9 of the review entry moved to the end.

**Still open:** M1–M3, M5 (local Docker with a real sign-in), M4 and M6 (production, after deploy).

## 2026-11-28 — BAC-55: review fixes (PR #93)

**Who:** Habib; review fixes by Samuel.

**Why:** Review of the spec PR found two points to change before code and six smaller ones. Habib had not answered, so Samuel pushed the fixes; Habib can revert any he disagrees with.

**What changed:**
1. Memory and size limit: new R-20 (count first, fixed `422` above `KEYWORD_MAX_CANDIDATES`, texts read in batches of 500, only per-item term counts kept); R-4, R-7, R-16 and Decision 1 updated; peak RSS added to the §4 table. A candidate cap was chosen over a per-process limit because it is stateless and answers the same request the same way.
2. R-10: `hybrid_rank` embeds the query first, "keyword runs first" removed; plan step 3 splits `semantic_rank`; new validation rows (failing embedder never reads item text, one embed call, `503` before `422`).
3. Plan step 6 now lists the `bench_search.py` changes (`--mode`, the `KEYWORD_MAX_CANDIDATES` override so 25 000 items don't hit the `422`, `limit` 25, descriptions, HYBRID columns, the `--ks` sweep, 4 connections for the concurrent searches) and a valid memory method (sampled RSS minus the RSS before the searches, one process per size, instead of `ru_maxrss`). New check M6 repeats the memory check on Cloud Run, because laptop RSS only approximates it. Step 6 is 3.5 h; the total is 13 h (the sum of the steps).
4. R-15 and validation: distractors that share only "models" with the query `llm models`, an LLM item with the term only in its description, and a field-weight row.
5. R-9: caveat that `HYBRID` paging is unstable while embedding jobs finish; plan steps 4 and 7 put it in `openapi.yaml` and the BAC-60 spec.
6. R-16: the 500 ms budget includes the `_hits` page decryption and excludes HTTP and JSON.
7. Plan step 7: update the stale comment in `dashboard/src/search.ts:6`.
8. Wording: the defensive-`422` sentence in plan step 3 is deleted; the "same function" validation row is split into a symmetry row and a no-stemming row.
9. Second round (re-review): step 2 says the filter builder is extracted from `list_page` (it builds the clauses inline), not reused, and is 1.5 h; step 6 and R-16 say where tokenising time is counted (in the fetch + decrypt + tokenise column); R-20 says the count and the batch reads are not one snapshot (harmless); R-20 and the BAC-60 note state that a default `HYBRID` search over an archive above the cap gets `422`; step 7 adds `docs/design/TopicTrail_High_Level_Architecture.md:358` ("keyword ranking is not implemented yet").

**Backup:** Git history.

## 2026-11-27 — Spec written

**Who:** Habib.

**Why:** BAC-55 is next in the sprint and the spec must be agreed before code. BAC-56 merged and deployed on 2026-11-24, so this issue also switches `HYBRID` (the contract's default) on, which BAC-56 left at `422`.

**What changed:** `requirement.md` (R-1 … R-19, six proposed decisions: in-memory BM25 over decrypted title and description with no stored index, title weight 2, no stemming, no URL field, no `matchedChunk` for keyword hits, `HYBRID` answers `503` when the model is down), `plan.md` (steps 0–8, about 9 h), `validation.md` (tests, manual checks M1–M5 including the production log check handed over from BAC-54 M7, empty measurement tables). Samuel reviews in the spec PR.
