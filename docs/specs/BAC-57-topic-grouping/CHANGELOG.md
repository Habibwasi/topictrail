# BAC-57 – Topic grouping: change log

## 2026-11-27 — Step 1 spike: BERTopic runs without PyTorch

**Who:** Habib.

**Why:** Decision 2 had to be settled before code: the `bertopic` package depends on sentence-transformers and PyTorch.

**What changed:**
- Spike in Docker on `python:3.12-slim` with 1 CPU and 2 GB (like Cloud Run), synthetic vectors only. `bertopic` 0.17.4 installed with `--no-deps` imports and fits with our own vectors; `torch`, `sentence_transformers` and `plotly` are not installed. Results in `validation.md` §4.1.
- Found: the extra libraries add 515 MB (mostly `llvmlite` and `scipy`). The first import takes 34 s on 1 CPU while numba compiles; once its cache is written, 2.4 s. 5 000 items peaked at 888 MB without the model, close to the limit once e5's ~1 GB is added.
- `requirement.md`: Decision 2 settled (`--no-deps`); new R-9a (pinned install, libraries imported only in the job, numba cache warmed in the Docker build); R-20 `MAX_ITEMS` proposed 3 000 instead of 5 000; R-27 states how `MAX_ITEMS` is chosen. `plan.md` step 1 marked done. `validation.md`: §4.1 filled in, a test for R-9a, done box for step 1 ticked.
- Still open: the synthetic clusters were too easy (V-measure 1.0 at every size); step 7's labelled set needs overlapping topics.

## 2026-11-27 — Decisions agreed

**Who:** Habib.

**Why:** The decisions had to be settled before code.

**What changed:** `requirement.md` §6 retitled "Decisions (agreed 2026-11-27)". Agreed as proposed: 1 (BERTopic in production, k-means baseline), 2 (no PyTorch; `--no-deps` or the parts-based pipeline, settled by plan step 1), 4 (stable IDs by Jaccard ≥ 0.5), 5 (no topics below 10 items; outliers stay without a topic), 6 (regroup after embed jobs and deletes, 60 s debounce). Decisions 3 (mean chunk vector) and 7 (no class-diagram change) were not asked and stand as proposed. `validation.md` §5 ticks the decisions box.

## 2026-11-27 — Spec first written

**Who:** Habib.

**Why:** BAC-57 is the next open server issue whose blocker (BAC-45, embeddings) is done, and BAC-58, BAC-61 and BAC-65 wait on it. The team works spec-first.

**What changed:** New `requirement.md` (R-1 to R-27, 7 decisions to confirm), `plan.md` (8 steps, about 16 h), `validation.md` (automated tests, manual checks M1–M7, measurement tables). Findings the issue didn't mention: the `bertopic` package pulls in PyTorch; regrouping must follow the embed jobs, not the uploads; topic IDs must survive rebuilds because BAC-17 R-14a ties summaries to memberships; HDBSCAN outliers need a place; seeds and a per-user lock are needed for an idempotent job; the export (BAC-44, PR #69) lists `"topics": []`.
