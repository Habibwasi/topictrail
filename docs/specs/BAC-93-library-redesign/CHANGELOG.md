# BAC-93 – Library and Topics redesign: change log

## 2026-12-16 — Privacy page added to the scope (R-22)

**Who:** Habib.

**Why:** Habib asked for the dashboard's privacy page to look like the extension's privacy settings page (BAC-94), so both privacy pages look the same. The dashboard page keeps its own functions (delete data, export, account); only the look changes.

**What changed:** `requirement.md`: the goal and scope name the privacy page; new R-22 under "Privacy page"; Decision 2 adds a fifth PR. `plan.md`: PR 5 and `PrivacyPage.tsx` in the layout. `validation.md`: `PrivacyPage.test.tsx` rows and M9.

**Backup:** Git history.

## 2026-12-15 — Issue reassigned and rewritten

**Who:** Habib.

**Why:** Habib took over BAC-93 from Samuel, and the issue text still described a whole-dashboard redesign in one PR.

**What changed:** BAC-93 in Linear: retitled "Dashboard: Library and Topics redesign", description rewritten to this spec's scope and four PRs. `requirement.md`: the header names Habib as assignee; "What the handoff missed" 7 and 8, Decision 2 and the open questions follow the new issue text (the "who builds" question is gone). `REVIEW.md` and `OVERVIEW.md` likewise.

**Backup:** Git history.

## 2026-12-15 — Spec drafted from the design handoff

**Who:** Habib.

**Why:** BAC-93 asks for a spec before the dashboard is rebuilt. The design (card grid, list view, topic shelves) was approved on 2026-12-15 and handed over in `docs/proposals/library-redesign/`.

**What changed:** New `requirement.md` (R-1 to R-21, four decisions, three open questions), `plan.md` (four PRs) and `validation.md`. Checked against `main` at `26296fe`: the handoff missed that Delete, Mode and the `h1` of the Topics view are queried by tests, and that Privacy in the account menu would contradict image C.

**Backup:** Git history.
