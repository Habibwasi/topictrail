# BAC-33 – Sync endpoints: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-10 — Decisions agreed

**Who:** Habib (with Claude Code); Samuel reviews in the pull request.

**Why:** The five decisions in section 6 of the draft needed answers before the code.

**What changed:** All five agreed as proposed. (1) Habib builds user provisioning in BAC-33, adding `email` to `FirebaseIdentity`. (2) `text` is renamed to `description` in migration 002, the data schema and the class diagram. (3) Article `engagementScore` is the best scroll depth, *proposed* until BAC-9. (4) `PATCH /v1/settings` refuses `trackingPaused: false` without consent (403). (5) The spec goes in its own PR; the code builds on `samuel/bac-31-token-verification`, and its PR opens after #18 and #28 are merged. Section 6 retitled "Decisions (agreed 2026-11-10)", the plan's risk table and the validation checklist updated to match.

**Backup:** Git history.

## 2026-11-10 — First draft of the spec

**Who:** Habib (drafted with Claude Code); review by Samuel pending.

**Why:** Spec-driven rule: the spec is written and agreed before the code. BAC-33 is next in the sprint; its blockers BAC-28 (PR #18) and BAC-31 (PR #28) are in review.

**What changed:** New `requirement.md` (R-1 to R-28, 5 decisions to confirm), `plan.md` (9 steps, 10 h), `validation.md` (unit, PostgreSQL integration and contract tests; manual checks M1–M9). Findings beyond the Linear text: no issue creates the user and key on first sign-in, and `FirebaseIdentity` has no email (Decision 1); the API says `description` but the schema and class diagram say `text` (Decision 2); `engagementScore` isn't defined for articles (Decision 3); the server must fill in the defaults for `continuationTimeSec` and `excludedSites`; FastAPI's default 422 body echoes captured values (R-25).

**Backup:** Git history.
