# BAC-43 – Delete endpoints: change log

## 2026-11-15 — Decisions agreed

**Who:** Habib.

**Why:** The spec-first rule: decisions settled before code.

**What changed:** `requirement.md` section 6 retitled "Decisions (agreed 2026-11-15)", all three proposed options taken: a date range deletes items with any capture in it (contract and NFR-8 wording follow in plan step 6), a `404` doesn't raise `archiveGeneration`, receipts are deleted with the item. `validation.md` definition of done: decisions ticked.

## 2026-11-15 — Spec first written

**Who:** Habib (with Claude Code); decisions to be confirmed by Habib, Samuel reviews in the pull request.

**Why:** NFR-8 needs real delete controls as API endpoints, and BAC-59 (dashboard privacy page) is blocked on them. Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-17, 3 decisions to confirm: date-range matching for merged items, whether a `404` raises the generation, receipts deleted with the item), `plan.md` (7 steps, 8 h), `validation.md` (schema unit tests, PostgreSQL integration and contract tests, a catalogue test that every FK to `content_items` cascades, manual checks M1 to M5).
