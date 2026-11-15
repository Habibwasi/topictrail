# BAC-45 – Chunking and CPU embeddings background job: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-15 — Decisions agreed

**Who:** Habib (decided), with Claude Code.

**Why:** The spec needs its decisions settled before code is written.

**What changed:** `requirement.md` §6 is now "Decisions (agreed 2026-11-15)". Decisions 1–5 were taken as proposed: multilingual-e5-small, ONNX Runtime instead of PyTorch, a sweep instead of an outbox, the worker in the API service, and the Cloud Tasks adapter built now and tested with fakes. Decision 6 (`textOrigin` on `ContentChunk`) wasn't asked and stands as proposed until the PR review. Step 1's measurements can still revise decisions 1 and 2. `validation.md`: the first definition-of-done item is ticked.

**Backup:** Git history.

## 2026-11-15 — Spec first written

**Who:** Habib (with Claude Code).

**Why:** BAC-45 is the first background job, and it is what topics (BAC-57), semantic search (BAC-56) and, through them, summaries depend on. The spec is agreed before the code (AGENTS.md).

**What changed:** New `requirement.md` with R-1 to R-26, eight points the request missed and six decisions to confirm (model, runtime, sweep instead of outbox, worker in the API service, Cloud Tasks adapter now, `textOrigin` in the class diagram). New `plan.md` with steps 0–9, about 17 h. New `validation.md` with automated tests per requirement, manual checks M1–M8 and empty measurement tables for the model comparison and throughput.

**Backup:** Git history.
