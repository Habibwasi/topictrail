# BAC-60 – Dashboard search: change log

## 2026-11-24 — Page size settled

**Who:** Samuel.

**Why:** Open question 1 in `plan.md`: 25 per page with Load more, or one page of up to 100.

**What changed:** `plan.md` §4 now records the answer: 25 per page with Load more, as R-3 and R-9 already say. No requirement changed.

**Backup:** Git history.

## 2026-11-24 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** BAC-60 is unblocked now that semantic search (BAC-56, #70) is merged and deployed. Spec-driven: requirements, plan and validation before code.

**What changed:** New `requirement.md` (R-1 to R-13, five decisions: search on submit, always `mode=SEMANTIC` until BAC-55, search text kept out of the URL and storage, no score in the UI, no diagram or API change), `plan.md` (6 steps, 5 h, code after BAC-59 #68 merges) and `validation.md` (unit tests, page tests, manual checks M1 to M7).

**Backup:** Git history.
