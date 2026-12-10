# BAC-65 – Evaluation on our own archives: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its results. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-08 — Revision 00009-hzd: same image, no code change

**Who:** Habib.

**Why:** The BAC-18 test account was added to the sign-up allow-list, and the running API only reads that list when it starts. A new revision from the same image made it read the list again. R-14 asks for every deploy between the first session and the last rating to be recorded.

**What changed:** `results.md` section 1, Habib's "Deploy between the first session and the last rating": revision `topictrail-api-00009-hzd` at 2026-12-08 14:40, the same image as `00008-vl9` (`fcc5320`), after Habib's searches and topic ratings. Samuel's sessions run on the same code.

**Backup:** Git history.

## 2026-12-08 — Habib's search session and replay

**Who:** Habib.

**Why:** Plan step 4 is done for Habib's archive. Only counts, rates and medians leave Habib's private sheet (R-1, R-13).

**What changed:** `results.md`:
- Section 1: Habib's dates, deployed revision (`topictrail-api-00008-vl9`), no deploy from 2026-12-03 to 2026-12-08 (R-14), no `422`, 12 tasks with one full day between writing and searching, and how the tasks were searched.
- Section 2 (R-8): Habib's success, times and queries per mode and type. Deviation stated: Habib pasted each task's text as the only query and stopped after the first result page, so these numbers measure one result page. Multi-item counts are the targets on that page, confirmed by Habib after the session.
- Section 3 (R-9): Habib's replay in all three modes, all splits, and the hot-target count (0 of 19). The replay ran as a script in the dashboard that recorded the API's first page; `429` answers from the rate limit were waited out and re-run.
- Section 6 (R-12): Habib's SUS score (65.0) and the three privacy answers. Section 4 (R-10): Habib's archive has two topics, both rated: mean coherence 2.5 (1 and 4), 7 of 16 items looked at misplaced. Status line: counts are given over `n`; medians, MRR@10 and Recall@10 are recomputed when pooled. Section 8 adds that the task text (written to avoid title words) likely favours SEMANTIC over KEYWORD and HYBRID in the replay.
- Section 7: no failure during the session. Section 8: limitations for the pasted queries and the scripted replay.
- Sections 2 and 3 hold Habib's archive only until Samuel's session is in. Sections 4 and 6 hold Habib's values and are still open for Samuel; section 5 (summaries) is still open for both.

**Backup:** Git history.

## 2026-12-07 — results.md follows Decision 5 (own tasks)

**Who:** Samuel.

**Why:** #139 replaced the task swap with each person writing tasks for their own archive (R-3, R-3a, R-16, Decision 5). `results.md` still described the swap.

**What changed:** `results.md` section 1 asks for the tasks written and the one-day gap with hidden targets instead of tasks removed by the owner. Section 8 states that the searcher knew the targets, so the absolute numbers are an upper bound, and why multi-item target sets may be incomplete.

## 2026-12-06 — Task templates from BAC-18 (plan step 3)

**Who:** Habib (agreed with Samuel).

**Why:** BAC-18 wrote a task script template for each task type and a checklist, so both of us phrase tasks the same way and no task text favours KEYWORD or gives away hot or cold. Since Decision 5 each person writes their own tasks; the templates apply unchanged.

**What changed:** `plan.md` step 3 says each task follows the template for its type and the checklist in `docs/testing/evaluation-design.md` §1. No number, rule or measure in this spec changes.


**Backup:** Git history.

## 2026-12-06 — Own tasks instead of swapped tasks (Decision 5)

**Who:** Habib.

**Why:** Swapping tasks needed us to meet in person to look at each other's archives (R-3), and the evaluation was already past its due date of 2026-12-04. Sending tasks remotely would put archive content in chat or in the public repository (R-1, R-2).

**What changed:**
- `requirement.md`: R-3 says each person writes the tasks for their own archive, alone, in their private sheet. R-3a adds at least one full day between writing and searching, with the target columns hidden. R-6 drops the shared part of the other's archive. R-16 lists the new limitation that the searcher knew the targets. New Decision 5.
- `plan.md`: step 3 is "Write your own tasks". In Risks, the row about removing private tasks is replaced by one about knowing the targets.
- `validation.md`: Samuel reviews the change; the "owner approved each task" check becomes "tasks written alone and ahead of the session".
- `sheet-template.md`: no "Owner OK" column and no "removed task" rule; the session tab asks about the one-day gap instead of the writer's copy.

## 2026-12-02 — Results file, empty tables (plan step 6, first part)

**Who:** Samuel.

**Why:** The sessions are close to the due date. With the tables and the limitations ready, only the numbers are left to fill in.

**What changed:** New `results.md`: empty tables for R-8 to R-12 and R-15, what R-14 asks for, and the limitations (R-16). It says that nothing has been run yet.


**Backup:** Git history.

## 2026-12-02 — Sheet template (plan step 2)

**Who:** Samuel.

**Why:** Both people need the same sheet, so the results can be counted the same way.

**What changed:** New `sheet-template.md`: the headers for the tasks, topic ratings and summary ratings, the SUS and privacy questions, a session tab for the facts `results.md` has to state, and how to fill in the cells. No archive content.

**Backup:** Git history.

## 2026-12-02 — Search mode switch (BAC-65 Decision 2)

**Who:** Samuel.

**Why:** The BAC-65 evaluation compares KEYWORD, SEMANTIC and HYBRID from the dashboard, and the dashboard always sent SEMANTIC until the follow-up named in BAC-60 Decision 2 added a switch. The default stays SEMANTIC (Habib's review): KEYWORD and HYBRID answer `422` above BAC-55's candidate cap of 2 000 items.

**What changed:**
- `dashboard/src/search.ts`: `searchItems` takes the mode (default `SEMANTIC`) in place of the `SEARCH_MODE` constant.
- `SearchForm.tsx`: a "Mode" choice (Semantic, Keyword, Hybrid). Changing it doesn't search; the next search uses it.
- `App.tsx`: the shown and pending search keep their mode, so Load more and the re-run after a delete continue in the same mode.
- A first-page `422` in Keyword or Hybrid says "Too many items for Hybrid or Keyword search. Choose Semantic." instead of the text-length message (BAC-55 R-20's candidate cap); an account change resets the mode to Semantic.
- BAC-60 `requirement.md` R-3 and Decision 2, `plan.md`, `validation.md`, BAC-65 Decision 2, `plan.md`, `validation.md`, `dashboard/README.md`: describe the switch and the default.
- Tests in `search.test.ts` and `App.test.tsx`; the existing ones still expect `SEMANTIC` by default.

**Backup:** Git history.

## 2026-12-02 — Spec for the evaluation on our own archives

**Who:** Samuel.

**Why:** BAC-65 is due 2026-12-04 and had no spec. The report's evaluation and Discussion chapters need results from both archives, and the repository is public, so the rules for keeping archive content out of it have to be agreed before anyone writes a task.

**What changed:** New `requirement.md`:
- the privacy rules R-1 to R-5 (handover in person, sheets as local files, owners search alone);
- retrieval tasks R-6 to R-9 (12 per person, swapped; one assigned mode per task; the first query replayed in all three modes for Hit@k, MRR and Recall);
- topic ratings R-10, summary ratings R-11 and the self-report R-12;
- reporting R-13 to R-16;
- four proposed decisions.

`plan.md` covers six steps, including the dashboard mode switch and the fixed mode table. `validation.md` covers the tests and the checks on the evaluation itself.

**Review fixes (same day):** R-1 also covers PR text, issues and chat. Multi-item targets are capped at 10, and a miss adds 0 to MRR. BAC-55's `422` over 2 000 items counts as no result. The share of items without a topic is dropped, because the view doesn't show them. Ratings happen in one sitting with no deploy in the window. Fine splits give counts only. Step 5 requests the summaries.

**Backup:** Git history.
