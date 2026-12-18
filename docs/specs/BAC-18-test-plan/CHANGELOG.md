# BAC-18 – Test plan: change log

Changes to this feature's spec and deliverables. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-18 — TC-C04's expected result corrected (BAC-91)

**Who:** Samuel.

**Why:** TC-C04's expected result ("does not appear, about 10 s of active dwell") contradicted BAC-7 R-6, so the run marked a correct extension as Fail.

**What changed:**
- `test-cases.md` and `test-run-results.xlsx`: TC-C04 is now "Idle time adds no dwell", a positive boundary case. Expected result: the article appears, since the scrolling plus the 30 s after the last input give more than 30 s (BAC-7 R-6, R-8). Checks: R-6, R-8. Steps unchanged.
- The Actual result keeps the run's text and gets a dated note, as the run rules ask for re-runs; the status stays Fail until the case is run again by hand. The failures table says the same.
- `extension/lib/webpage/engagementProbe.test.ts` replays the steps with the deployed rule.

## 2026-12-10 — V13: TC-E01 and TC-E02 cite the popup code (Samuel)

**Who:** Samuel.

**Why:** V13 found that TC-E01 and TC-E02 quote popup text that no requirement states (PR #150). Their Checks column named only BAC-32 requirements, so the quoted text could not be traced.

**What changed:**
- `test-cases.md`: TC-E01 and TC-E02 also cite `extension/entrypoints/popup/MainScreen.tsx`, where the text is defined.
- `validation.md` §1: notes the citation. V13 stays not met, since no requirement states the text.

The expected results and verdicts of the run are unchanged.

**Backup:** Git history.

---

## 2026-12-09 — V1 to V16 checked (Samuel)

**Who:** Samuel.

**Why:** In PR #147, Habib asked for V1 to V16 to be checked. They weren't recorded in #137.

**What changed:**
- `validation.md` §1 has the results.
  - Pass: V1 to V3, V5 to V12, V14 and V15.
  - V16 passes once TC-J03 and TC-F02 are in its exception list.
  - V13 is not met: TC-E01 and TC-E02 quote popup text that no requirement states.
  - V4 needs both of us.
- `test-cases.md`: TC-J01's Checks column names BAC-59 R-29, which is where its message comes from.
- `evaluation-design.md` §1.1: tasks are written for one's own archive, not "for the other" (BAC-65 R-3, Decision 5).

The definition-of-done line for V1 to V16 stays unticked.

**Backup:** Git history.

---

## 2026-12-09 — Review of PR #147 (Habib)

**Who:** Habib.

**Why:** Samuel's review of PR #147 asked four questions.

**What changed:**
- `test-cases.md` and `test-run-results.xlsx`:
  - The run header says TC-E05 and TC-J03 used a second test account, not an own account (R-16).
  - TC-C04's Actual result says the idle time was 2 minutes, as the steps ask.
  - TC-F07's expected result now says the search rate-limit message (BAC-81 R-2) counts as the limit working, not an error. This was added after the run, on review; the run itself ended on that message. The row's Actual result has a dated note saying so, and its Checks column names BAC-81 R-2 (Samuel).
- `validation.md` §4: the run, V21 and the CI/Linear items are ticked. V1 to V16 stay open until both of us have checked them (V4 needs both).

**Backup:** Git history.

---

## 2026-12-09 — Run done (Habib)

**Who:** Habib.

**Why:** Plan step 4: the cases were run on the test account on 2026-12-08 and 2026-12-09.

**What changed:**
- `docs/testing/test-cases.md`: Actual result and Status for all 65 cases, the run header and the summary. 57 Pass, 3 Fail, 5 Blocker.
- Fail: TC-C04, where the expected result contradicts BAC-7 R-6 (a test case error, not a defect; BAC-91). TC-E05, where a kept item for another account is not uploaded when that account signs in again (BAC-89). TC-H05, where the deployed dashboard is older than main, so the backup note is missing (BAC-90).
- Blocker: TC-F09 (no account over 2 000 items), and TC-G02, G03, G06 and G07 (no summary endpoint yet; they run later).
- `docs/testing/test-run-results.xlsx` holds the same results. The free-text notes are written as behaviour only, with no URLs or emails.

**Backup:** Git history.

---

## 2026-12-08 — Run started (Habib)

**Who:** Habib.

**Why:** Plan step 4: Habib's BAC-65 session is done, and every case runs on the test account, so the run can start before Samuel's session. Summary cases wait until the endpoint runs.

**What changed:**
- `docs/testing/test-cases.md`: run header filled in (date, tester, deployed revision, dashboard deploy, extension build, summary endpoint off, BAC-65 status).
- The test account was added to the sign-up allow-list (secret version 2). The running API kept the old list, so revision `topictrail-api-00009-hzd` was made from the same image (no code change) to read it again; the run header names it. TC-E05 and TC-J03 used a second test account, not an own account (R-16).
- New `docs/testing/test-run-results.xlsx`: an Excel sheet for recording the run (first made as a Word file the same day, replaced so Status can colour itself). Tabs: Run (the header), one tab per area A to J (each case's ID, kind, title, precondition, test steps and expected result written as outcomes, an empty Actual result, and a Status drop-down with Pass green, Fail red, Blocker grey), Summary (counts per area by formula) and Failures. The results are copied into `test-cases.md` after the run.

**Backup:** Git history.

---

## 2026-12-07 — Review fixes (Samuel, PR #137)

**Who:** Samuel.

**Why:** Review of PR #137 against the code: some expected results could not happen as written.

**What changed:**
- `test-cases.md`:
  - J note and TC-J02: signing in again after deletion gets a new Firebase UID and at once a new, empty account (BAC-42 R-11). The 24 h tombstone only refuses old sessions.
  - TC-G04: the summary request is refused with `403 SUMMARIES_DISABLED`, so the panel says "Summaries are not switched on for this account." and has no Generate button.
  - TC-D03: each seconds step sets a valid percentage, because a refused save keeps the draft and the percentage is checked first; 105 % added.
  - TC-A01: tick the content types, then "Agree".
  - TC-A03, TC-A05: name the test account.
  - TC-E05: sign out offline, then sign in online.
  - TC-E02, TC-E04 and the timing note: reopen the popup after reconnecting, because failed syncs back off.
  - TC-G06: the rate limit is counted per instance (up to 2).
- `requirement.md`: R-10 gives the ID format used; R-12 names the four refused values; R-16 matches BAC-42 R-11.
- `validation.md` V16: a precondition may name the test account through "As TC-…" or "TC-… done".

**Backup:** Git history.

## 2026-12-06 — Own tasks (BAC-65 Decision 5) and every test on the test account

**Who:** Habib.

**Why:** BAC-65 changed the same day so that each person writes the tasks for their own archive (PR #139), with at least one full day before searching. The templates still described a writer swapping tasks with the owner. And running areas A to G on our own accounts before BAC-65's sessions would show us our own archives in that gap, and a capture or deletion could change a task's target.

**What changed:**
- Merged `habib/bac-65-own-tasks` into this branch. BAC-65 `plan.md` step 3 keeps the new own-tasks text plus the pointer to the templates; the BAC-65 changelog entry for the templates says they apply unchanged.
- `evaluation-design.md`: "writer" becomes "owner" in the templates; §1.3 is the checklist for each task, applied before the targets are hidden, with two new items (cue from memory, not a reworded title; hide the targets and wait a day) in place of "shared items only" and "owner may remove a task". §2 argues the own-tasks design: why the swap was dropped, the bias (the searcher knows the targets), how it is reduced, and why the comparison between modes still holds.
- `test-cases.md`: every case runs on the test account. New rules: fill the test account with about 15 public items first (topics need 10, BAC-57 R-6); run TC-G04 before adding the account to the summary allow-list; nothing deployed until both BAC-65 sessions are done. TC-E05 uses a second test account, or an own account after BAC-65; TC-F09 only after BAC-65. The run header has the new rows.
- `requirement.md`: background, R-2, R-3, R-6, R-16, R-17 and Decisions 3 and 4. `plan.md`: step 4 and Risks. `validation.md`: V2, V3, V16.

**Backup:** Git history.

## 2026-12-06 — Deliverables written (plan steps 1 to 3 and 5)

**Who:** Habib.

**Why:** Decisions agreed; the report is due 2026-12-10.

**What changed:**
- New `docs/testing/evaluation-design.md`: §1 templates K, S, M with invented examples and the writer's checklist (R-1 to R-5); §2 own-collection design (R-6); §3 counterbalancing, worked out from BAC-65's mode table: positions 1 to 9 are a 3 × 3 Latin square, each person has 4 tasks per mode, 2 in each half and 2 hot and 2 cold per mode, and every type meets every mode at least twice across both of us (R-7); §4 hot and cold (R-8); §5 what was dropped and what a user study would need (R-9).
- New `docs/testing/test-cases.md`: 65 cases in areas A to J, each area with positive, negative and destructive cases, boundary cases for every limit in R-12, a coverage table and an empty summary table (R-10 to R-16, R-18).
- Found while writing: the identity tombstone after account deletion lasts 24 h (BAC-42 Decision 3), not forever. R-16 corrected.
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
