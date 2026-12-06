# BAC-18 – Test plan: change log

Changes to this feature's spec and deliverables. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-06 — Deliverables written (plan steps 1 to 3 and 5)

**Who:** Habib.

**Why:** Decisions agreed; the report is due 2026-12-10.

**What changed:**
- New `docs/testing/evaluation-design.md`: §1 templates K, S, M with invented examples and the writer's checklist (R-1 to R-5); §2 own-collection design (R-6); §3 counterbalancing, worked out from BAC-65's mode table: positions 1 to 9 are a 3 × 3 Latin square, each person has 4 tasks per mode, 2 in each half and 2 hot and 2 cold per mode, and every type meets every mode at least twice across both of us (R-7); §4 hot and cold (R-8); §5 what was dropped and what a user study would need (R-9).
- New `docs/testing/test-cases.md`: 65 cases in areas A to J, each area with positive, negative and destructive cases, boundary cases for every limit in R-12, a coverage table and an empty summary table (R-10 to R-16, R-18).
- Found while writing: the identity tombstone after account deletion lasts 24 h (BAC-42 Decision 3), not forever, so the test account can be used again the next day. R-16 corrected.
- BAC-65 `plan.md` step 3 pointer, BAC-17 §8 tick, `OVERVIEW.md`, top-level `CHANGELOG.md` (R-19).

Still open: step 4, the run on the deployed system (R-17, R-18).

**Backup:** Git history.

## 2026-12-06 — Decisions agreed

**Who:** Habib.

**What changed:** Decision 1 changed from the proposal: the deliverables go to a new `docs/testing/` folder instead of this spec folder. Decisions 2 (run the test cases once and record results), 3 (deleting tests on a separate test account) and 4 (BAC-65 writers use the templates; the tasks haven't been written yet) as proposed. `requirement.md` §6 retitled "Decisions (agreed 2026-12-06)"; `plan.md` layout and `validation.md` V21 updated.

## 2026-12-06 — Spec first written

**Who:** Habib.

**Why:** The report's method section needs the evaluation design argued, and the supervisor's Testing Guide (2026-11-25) makes written manual test cases with recorded results mandatory. BAC-65 (merged 2026-12-02) already fixes the task mix and the mode table, so BAC-18 is cut to what is still missing (option b, agreed with Samuel): task script templates and the design argument, plus eight-part manual test cases. The recruitment and consent outline was dropped on 2026-11-10.

**What changed:** New `requirement.md` (R-1 to R-19, 4 decisions to confirm), `plan.md` (5 steps), `validation.md` (V1 to V21).

**Backup:** Git history.
