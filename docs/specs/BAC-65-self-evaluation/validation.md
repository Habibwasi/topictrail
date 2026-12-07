# BAC-65 – Evaluation on our own archives: validation

Companion files: `requirement.md`, `plan.md`.

## 1. Spec review

Habib reads the three files before the sessions. In particular he checks the privacy rules (R-1 to R-5), the task mix (R-6), the mode table (`plan.md` step 3) and Decisions 1 to 4. Samuel reviews the change to own tasks (R-3, R-3a, R-16, Decision 5), which Habib proposed on 2026-12-06.

## 2. Automated tests (CI)

| Test | Requirement |
|---|---|
| `search.test.ts`: the request carries the chosen mode (`KEYWORD`, `SEMANTIC`, `HYBRID`); the default is `SEMANTIC`; the next page keeps the first page's mode | Decision 2 |
| The search form's tests: the mode choice is a labelled control and is reachable by keyboard; changing it and searching sends that mode | Decision 2 |

## 3. Checks on the evaluation itself

| Check | How | Requirement |
|---|---|---|
| No archive content in the repository | Before the results PR, both read `results.md` and the diff for titles, URLs, queries, topic labels, item ids and summary text. The PR description says this was done. | R-1, R-13 |
| No new data flow | The sheets are local files outside the repository folder; the summaries came from our own endpoint; nothing was put in a cloud document, chat or email | R-2, R-5 |
| Sheets kept out of the repository | `git status` shows no sheet files; `sheet-template.md` holds headers only; no committed script reads a sheet | R-2 |
| Tasks written alone and ahead of the session | Each sheet's session tab gives the day the tasks were written and confirms at least one full day before the first search with the target columns hidden; no task file was sent to the other person | R-3, R-3a |
| The owner searched alone | Stated in `results.md` | R-3a |
| The task mix | Each sheet has 4 tasks of each type, 2 hot and 2 cold per type, with hot items from 1 to 7 days before the writing date (or the real split is reported) | R-6 |
| Mode assignment as planned | The sheet's assigned-mode column matches the table in `plan.md` step 3 | R-7 |
| Every task has success, time (at most 3 minutes, else not found) and number of queries; every first query has three ranks (or "not in top 10") and its assigned mode | Count the filled cells: 24 tasks, up to 72 replays (tasks with no query reported) | R-8, R-9 |
| Topic and summary ratings are done by the owner alone | Stated in `results.md` | R-4, R-10, R-11 |
| Topics rated as defined | Every topic with at least 5 items, or the 10 largest; their number is in `results.md` | R-10 |
| Self-report complete | Both SUS forms (10 items) and the three privacy questions are filled in; results per person | R-12 |
| Results come from the deployed system, through the user interface | `results.md` names the deployed revision and the dates; no deploy happened in between | R-14 |
| Nothing from an archive outside the sheets | Both read the results PR's description and any Linear issues from the sessions for content before posting | R-1 |
| Session problems recorded | Each noted problem has a Linear issue that names only the kind of failure | R-15 |
| Limitations stated | `results.md` has the limitations section | R-16 |

## 4. Done when

- The mode switch is merged and deployed.
- Both sessions, both rating rounds and both self-reports are done.
- `results.md` is merged with the measures from R-9 to R-12, `n` for each value, and the limitations.
- Changelog entries are written, and Linear BAC-65 is closed with a link to the PR.
