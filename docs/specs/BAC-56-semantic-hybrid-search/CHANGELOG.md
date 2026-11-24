# BAC-56 – Semantic and hybrid search: change log

## 2026-11-24 — Review fixes (PR #64), Decisions 1 and 2 and the R-12 interface agreed

**Who:** Habib, on Samuel's PR #64.

**Why:** Review of the spec. BAC-41 (#56, #57) merged on 2026-11-23, so the "not merged yet" lines were out of date. Step 1 keeps the best `K` chunks, not items, so a search could end below `MAX_RESULTS` without the spec saying so. The fused `HYBRID` list had no length limit. R-2 replaces BAC-41 R-8 for `q`, but only BAC-45's spec was due a note.

**What changed:** `requirement.md`: BAC-41 marked merged; R-9 says a search can return fewer than `MAX_RESULTS` items; R-13 cuts the fused list to `depth`; R-22 also records the distinct items the `K` candidates reach; Decisions 1 and 2 and the R-12 interface marked agreed. `validation.md` definition of done: decisions ticked. `plan.md`: BAC-41 merged, its risk row removed, `items.find_by_ids` is new, step 7 records items reached, step 8 adds a BAC-41 R-8 note. `validation.md`: a test for results ending below `MAX_RESULTS`, an "after BAC-55" test for the `HYBRID` length, an "Items reached" column in §4, the BAC-41 note in the definition of done.

## 2026-11-23 — Spec first written

**Who:** Samuel. Habib reviews in the spec pull request; decisions 1 and 2 and the ranker interface (R-12) need his agreement, since they set what BAC-55 plugs into.

**Why:** BAC-45 stores encrypted chunk embeddings, and FR-5 asks for keyword, semantic and combined search compared against each other. Keyword search (BAC-55) hasn't started, so the spec has to say how semantic search ships alone and what `HYBRID` does meanwhile. Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-23; 6 proposed decisions: `KEYWORD` and `HYBRID` answer `422` until BAC-55 while RRF fusion is built now, a search without `mode` is `422` until then, the model loads lazily on the first search (changes BAC-45 R-23), two-step search with `K` = 200 to be settled by measurement, RRF with `k` = 60, no diagram or schema change), `plan.md` (steps 0–8, about 12 h, code stacked on BAC-41), `validation.md` (pure, PostgreSQL, API and privacy tests; manual checks M1–M5; tables for the FR-5 evaluation and the recall/latency measurement).
