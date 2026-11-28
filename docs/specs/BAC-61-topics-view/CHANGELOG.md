# BAC-61 – Dashboard topics view and topic summary: change log

## 2026-11-28 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** BAC-61 is spec-first. BAC-57 (topic grouping) has its spec merged and BAC-58 (summarizer endpoints) has none yet, so this spec says which parts lean on assumptions about BAC-58 and keeps the dashboard tolerant of them.

**What changed:** New `requirement.md` (R-1 to R-19, ten decisions to confirm, seven dependencies and assumptions), `plan.md` (steps 1 to 6, 8 h, `ItemRow` extracted from `App.tsx`, new `topics.ts`, `summary.ts`, `TopicsPage.tsx`, `SummaryPanel.tsx`) and `validation.md` (unit and page tests, manual checks M1 to M13). Points that need Habib's answer: per-section sources depend on an optional `sections[].sourceIds` (BAC-17 open question 1); polling limit 5 minutes; no Delete button on topic rows; no router.

**Backup:** Git history.
