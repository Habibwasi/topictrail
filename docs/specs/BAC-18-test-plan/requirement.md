# BAC-18 – Test plan: task scripts, evaluation design and manual test cases: requirements

Builds on: BAC-65 (`docs/specs/BAC-65-self-evaluation/`, the own-archive evaluation, merged 2026-12-02), BAC-17 (`validation.md` §6, the Track 2 handover), and every merged feature spec whose behaviour the test cases check (listed in §2).
Companion files: `plan.md` (how), `validation.md` (how each requirement is shown to be met).

## 1. Goal

Two things the report needs and nobody has written yet:

1. **The evaluation design, argued.** BAC-65 already fixes *what* we do (12 tasks per person, each written by its owner (BAC-65 Decision 5), three task types, hot and cold, a mode table). BAC-18 adds a fill-in task script for each task type, and the argument for the design with its sources: why our own archives and not a benchmark, why the modes are rotated the way they are, and why hot and cold is a variable. The report's method section cites this.
2. **Manual test cases with recorded results.** The supervisor's Testing Guide (Amir Ghomashi, 2026-11-25, attached to Linear BAC-18) makes manual tests mandatory: written test cases in eight parts, recorded results, and normal, boundary and invalid inputs, grouped as positive, negative and destructive tests. Our specs have manual checks per feature, but no system-level test cases in that form.

What must never happen: archive content (titles, URLs, queries, snippets, topic labels, summary text) in the repository (BAC-65 R-1), or a destructive test that deletes an evaluation archive (Decision 3).

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-18 and its comment of 2026-11-10 | Deliverables (1) task scripts per taxonomy category, (2) counterbalancing plan; (3) recruitment and consent dropped, since we test it ourselves |
| Supervisor's Testing Guide, slides 3, 6, 7, 8 (screenshots in Linear BAC-18) | Mandatory manual tests; test cases with recorded results; normal, boundary and invalid inputs; the eight parts (ID, Title, Description, Precondition, Test steps, Expected result, Actual result, Status Pass/Fail/Blocker); positive (valid input, works), negative (invalid input, clear rejection, no crash), destructive (controlled stress or misuse to find failure modes, safe, with recovery) |
| BAC-65 `requirement.md` R-1 to R-16, `plan.md` step 3, `sheet-template.md` | The task mix, the mode table, the privacy rules, the 3-minute limit and the measures; BAC-18 doesn't change them |
| BAC-17 `validation.md` §6 | Track 2 (learning outcomes) handed to BAC-18 |
| `docs/report/References.bib`: `elsweiler2007towards`, `bendersky2025searching`, `dumais2003stuff`, `voorhees1999trec8qa` | Lookup / Item / Multi-item taxonomy, own-collection design, hot and cold tasks, privacy limits of personal test collections, MRR |
| FR-1 to FR-9, NFR-4 to NFR-9 (`docs/requirements/`) | What the test cases trace to |
| Feature specs: BAC-7, BAC-8, BAC-49 (capture rules); BAC-32, BAC-48 (sign-in, upload, extension privacy settings); BAC-55, BAC-56, BAC-60 (search); BAC-57, BAC-58, BAC-61 (topics, summaries); BAC-43, BAC-59 (deletion, dashboard privacy); BAC-44 (export); BAC-42 (account) | The exact limits, messages and error codes the expected results quote |

## 3. In scope

- `docs/testing/evaluation-design.md`: the three task script templates with the checklist for each task, the counterbalancing and hot-and-cold argument, and what was dropped and where it went.
- `docs/testing/test-cases.md`: manual system test cases in the eight-part form, for every user-facing feature, with their results after one run on the deployed system.
- A pointer from BAC-65's plan step 3 to the templates (one line, Decision 4).

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Running the retrieval tasks, topic and summary ratings, SUS | BAC-65 (Samuel) |
| Participant recruitment and consent outline | Dropped 2026-11-10 (team self-testing). A real user study is future work in the report; §5 R-9 names what it would need |
| Learning outcomes (recall, transfer), BAC-17 Track 2 | Future work, as BAC-65 §2 already says (R-9) |
| Automated unit, integration and end-to-end tests | Already in each feature spec and CI; the Testing Guide calls automated tests optional and says they don't replace manual ones |
| Load or performance testing against production | Not done: the destructive tests are controlled single-user misuse (R-14). Latency is measured in BAC-55 and BAC-56 `validation.md` §4 |
| Fixing bugs the run finds | Each gets its own Linear issue (R-17) |

## 5. Requirements

### Task scripts (deliverable 1)

- **R-1** `docs/testing/evaluation-design.md` has one task script template for each category of Elsweiler and Ruthven's taxonomy, named as BAC-65 and FR-6 name them: *Item* = known-item (K), *Lookup* = single-fact (S), *Multi-item* = multi-item (M).
- **R-2** Each template has the same parts: a short situation the searcher imagines (why they want it again), the cue (what the owner remembers about the target, in their own words), the completion rule (when the searcher may stop), and what the owner records in their sheet (the targets, as BAC-65 R-6 defines them).
- **R-3** A checklist, applied to every task before its targets are hidden (BAC-65 R-3a): no distinctive word from the target's title, and no site, channel or author name (so the text doesn't favour KEYWORD, BAC-65 R-6); no time cue such as "last week" (hot and cold is the variable measured, R-8, and a cue would differ between them); the cue written from memory of the item, not by rewording its title; one task per target; a single-fact task asks for a fact stated in the item, not an opinion.
- **R-4** The worked examples in the templates are invented. None comes from either archive (BAC-65 R-1).
- **R-5** The templates add wording rules only. BAC-65's numbers stay as they are: 12 tasks per person, 4 per type, 2 hot and 2 cold per type, the 3-minute limit, the mode table, the measures.

### Evaluation design (deliverable 2)

- **R-6** `evaluation-design.md` argues the own-collection design: each of us searches our own archive with tasks written from it, because shared test collections lose the personal context that makes re-finding realistic (`elsweiler2007towards`, `bendersky2025searching`, `dumais2003stuff`), and because the privacy limits of personal collections (`bendersky2025searching`) are why each of us writes and searches our own tasks alone and the sheets stay local (BAC-65 R-1 to R-3). It names the bias this brings (the searcher knows the targets), how it is reduced (one-day gap, hidden targets, own-words cue) and why the comparison between modes still holds (BAC-65 Decision 5, R-16).
- **R-7** It explains the counterbalancing in BAC-65's mode table: mode is varied within each person; each task is done in one mode only, because a second search for the same task would be helped by the first; modes rotate across positions so mode isn't confounded with order (practice or fatigue); positions 1 to 9 form a 3 × 3 Latin square of block by task type and positions 10 to 12 repeat its first row; the second person's table is the first one shifted by one mode. It gives the resulting counts (tasks per mode, per type and mode, per hot or cold and mode) and why a simple before-and-after design was rejected. It names the replay of the first query (BAC-65 R-9, Decision 1) as the within-query comparison, and its bias.
- **R-8** It explains hot and cold as a variable: the definition (BAC-65 R-6), Elsweiler and Ruthven's finding that recent lookup tasks were rated easier, and why the counts per hot or cold and mode are too small to compare, so they are reported as counts only (BAC-65 R-13).
- **R-9** It says what was dropped and where it went: the recruitment and consent outline (dropped 2026-11-10) and learning outcomes (BAC-17 Track 2), both future work. It lists in a few lines what a real user study would need: outside participants, informed consent, the DPIA and ethics check (Linear BAC-62), a DPA for the summary endpoint (AGENTS.md), and a pre-registered analysis with enough participants for a test across modes.

### Manual test cases (deliverable 3)

- **R-10** Each test case in `docs/testing/test-cases.md` has the Testing Guide's eight parts: Test case ID (`TC-` + area letter + two digits, e.g. `TC-A01`), Title, Description, Precondition, Test steps, Expected result, Actual result, Status (`Pass`, `Fail` or `Blocker`; `Blocker` when the test couldn't run, for example the summary endpoint was off). Each also has its kind (Positive, Negative or Destructive) and the requirement it checks (FR, NFR or a feature spec's R number).
- **R-11** The test cases cover these areas, and each area has at least one positive, one negative and one destructive case: (A) sign-in and consent; (B) video capture; (C) article capture; (D) privacy controls in the extension (pause, exclude a site, video rule, reminders); (E) upload and sync; (F) dashboard library and search in all three modes; (G) topics and summaries; (H) deleting items (one, a date range, all); (I) export; (J) account deletion.
- **R-12** Where a feature has a numeric limit, a boundary case tests both sides of it: the video rule (10 % and 5 s by default; the settings range 10 to 100 % and 5 to 120 s, tried at 5, 105, 4 and 121), the article rule (30 s active dwell and 25 % scroll depth), the search text (1 to 500 characters), the date range (first day not after the last), and the summary rate limit (10 requests an hour).
- **R-13** Expected results are exact where the specs give them: the message text, the HTTP status or problem code, what appears or doesn't appear in the dashboard. Each quotes its source requirement, so a mismatch can be traced.
- **R-14** Destructive tests are safe and controlled, as the Testing Guide says: repeated or interrupted actions by one user (going offline, closing the browser, signing out during a measurement, double clicks, many requests in a row), followed by a check that the system recovers. No load test, no requests outside our own accounts, nothing aimed at Google's, YouTube's or Hugging Face's services beyond normal use.
- **R-15** Test inputs are public or invented: `example.com`, a public Wikipedia article, any public YouTube video of a stated length. The Actual result records behaviour (the message, a count, "the item appears"), never a title, URL or query from a personal archive (BAC-65 R-1).
- **R-16** All test cases run on a separate test Google account on the sign-up allow-list (BAC-42 R-19), never on an account whose archive BAC-65 uses before both BAC-65 sessions are done (Decision 3). A case that needs a second account uses a second test account, or an own account after BAC-65; otherwise it is `Blocker`. The test account gets at least 10 public filler items first, so topics can form (BAC-57 R-6). A deleted account's old identity is tombstoned for 24 h (BAC-42 R-9 and Decision 3), which refuses its old sessions; signing in again with the same Google account gets a new Firebase UID and at once a new, empty account (BAC-42 R-11). `test-cases.md` says so and runs J last.
- **R-17** The test cases are run once on the deployed system with the current extension build, and the run's date, deployed revision and extension version are recorded at the top of `test-cases.md`. A `Fail` gets a Linear issue that names only the kind of failure (as BAC-65 R-15). Nothing is fixed during the run, and nothing is deployed until both BAC-65 sessions are done, so BAC-65 evaluates the system this run tested; a re-run after a fix is a new dated column or note.
- **R-18** `test-cases.md` ends with a summary table: per area, the number of cases and of `Pass`, `Fail` and `Blocker`, for the report.

### Documents

- **R-19** BAC-18 and top-level `CHANGELOG.md` entries; `OVERVIEW.md` lists the folder; BAC-17 `validation.md` §8's "BAC-18 has the handover" is ticked with a pointer to R-9; Linear BAC-18 links the pull request.

## 6. Decisions (agreed 2026-12-06)

1. **The deliverables live in a new `docs/testing/` folder** as `evaluation-design.md` and `test-cases.md`, because they are lasting project documents that the report cites, not part of one feature's spec. `OVERVIEW.md` lists the folder. Rejected: keeping them in this spec folder.
2. **BAC-18 runs the test cases once and records the results** (R-17), because the Testing Guide makes recorded results mandatory. Rejected: writing them only.
3. **All tests run on a separate test account** (R-16; agreed for deleting tests, widened to all areas on 2026-12-06). Delete-all and account deletion can't be undone, and BAC-65's archives must survive until its results are in. Since BAC-65 Decision 5, searching or browsing an own archive between writing and searching the BAC-65 tasks would also weaken the one-day gap (BAC-65 R-3a), so areas A to G moved to the test account too, and the run can happen before BAC-65's sessions. Rejected: our own accounts after BAC-65 (it would push the run to the last days before hand-in), and marking cases `Blocker` without running them.
4. **BAC-65's plan step 3 points to the templates**, and each of us uses them for our own tasks (BAC-65 Decision 5). BAC-65's numbers don't change (R-5).
