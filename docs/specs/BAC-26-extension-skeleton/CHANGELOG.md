# BAC-26 – Extension skeleton: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-10-31 — Warn before withdrawing consent deletes the queue

**Who:** Edited by Claude Code at Habib's request.

**Why:** The first draft emptied the pending queue silently when consent was withdrawn. Habib asked that the user be warned first.

**What changed:**
- `requirement.md`: new R-26 (warning with the number of pending items, "Cancel" and "Withdraw and delete"); R-5 says the queue is emptied only after that confirmation; decision 1 reworded.
- `plan.md`: step 4 notes `revoke()` does no asking; step 6 adds the `WithdrawWarning` view.
- `validation.md`: new popup tests and manual checks M9a/M9b for the warning; coverage table updated.

---

## 2026-10-31 — Spec first written

**Who:** Written by Claude Code at Habib's request.

**Why:** Spec-driven development: requirements, plan and validation before any code (BAC-26, sprint task 3).

**What changed:**
- New `requirement.md` (R-1 to R-25), `plan.md` (8 steps) and `validation.md` (automated tests, manual checks M1–M11).
- Repo-level: `AGENTS.md`, `OVERVIEW.md` and the top-level `CHANGELOG.md` now describe the `docs/specs/` convention.
- Open: the plan proposes `ConsentManager.requestOptIn` taking the chosen content types; the class diagram, CRC card and explainer are updated only when the code is written.
