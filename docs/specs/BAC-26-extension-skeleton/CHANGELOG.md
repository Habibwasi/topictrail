# BAC-26 – Extension skeleton: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-03 — Requirements replaced by BAC-32

**Who:** Habib (with Claude Code).

**Why:** BAC-32 adds sign-in, per-account storage and upload, which change three skeleton requirements.

**What changed:** `requirement.md` notes on R-1 (sign-in screen comes before consent), R-19 (storage is per account and `SyncClient` uploads it) and R-21 (permissions are now `storage`, `identity`, `alarms` and the API origin). The skeleton tests now run with a signed-in test account.

**Backup:** Git history.

## 2026-10-31 — Default continuation time set to 5 (BAC-39)

**Who:** Habib.

**Why:** BAC-39 settled the default `continuationTimeSec` at 5 seconds.

**What changed:** `requirement.md` R-18: fresh-install default 5 instead of 0. Code (`DEFAULT_SETTINGS`), the `ContentItem` field `text` renamed `description` in `lib/types.ts`, and the matching test updated. No validation row changed (the test asserts the new value).

**Backup:** Git history.

## 2026-10-31 — PR review: consent renewal and concurrent storage

**Who:** Samuel, during PR review.

**Why:** Renewed consent could inherit tracking on, and a module-local queue lock did not coordinate separate extension contexts.

**What changed:** Consent renewal pauses tracking; the badge checks current consent and watches consent changes. Storage uses a browser-managed Web Lock across extension pages and the service worker. Added consent, badge and independent-context queue regression tests and aligned the requirements, plan and validation notes. Future content scripts must route storage writes through the background context.

**Backup:** Git history.

---


## 2026-10-31 — Definition of done completed

**Who:** Recorded by Claude Code at Habib's request.

**Why:** CI passed on PR #10 and BAC-26 was moved to In Review.

**What changed:** `validation.md`: last two checklist items ticked.

---

## 2026-10-31 — Decisions confirmed

**Who:** Habib confirmed; recorded by Claude Code.

**Why:** Definition of done requires the section 6 decisions to be confirmed.

**What changed:** `validation.md` checklist ticked. The four decisions in `requirement.md` section 6 stand unchanged.

---

## 2026-10-31 — M11 expected text corrected

**Who:** Edited by Claude Code at Habib's request.

**Why:** In real Chrome the Details page does not list storage access, because `storage` has no permission warning. It shows "requires no special permissions" and "no additional site access", which satisfies R-21.

**What changed:** `validation.md`, check M11: expected text updated. M11 passed on 2026-10-31.

---

## 2026-10-31 — Code written (steps 1–8, except manual checks)

**Who:** Written by Claude Code at Habib's request.

**Why:** Implement the plan.

**What changed:**
- All code and automated tests from `plan.md` steps 1–7 are in `extension/`; `npm run lint`, `compile`, `test` (40 tests) and `build` pass locally.
- `requestOptIn(allowedTypes)` is now in the v3 class diagram (step 8). Manifest check (`manifest.test.ts`) reads `wxt.config.ts`; the built `manifest.json` was also inspected by hand.
- Still open: manual checks M1–M11 in real Chrome, the PR, and moving BAC-26 to In Review.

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
