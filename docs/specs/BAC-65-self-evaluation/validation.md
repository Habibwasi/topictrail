# BAC-65 – Evaluation on our own archives: validation

Companion files: `requirement.md`, `plan.md`.

## 1. Spec review

Habib reads the three files before the sessions. In particular he checks the privacy rules (R-1 to R-5), the task mix (R-6), the mode table (`plan.md` step 3) and Decisions 1 to 4.

## 2. Automated tests (CI)

| Test | Requirement |
|---|---|
| `search.test.ts`: the request carries the chosen mode (`KEYWORD`, `SEMANTIC`, `HYBRID`); the default is `HYBRID`; the next page keeps the first page's mode | Decision 2 |
| The search form's tests: the mode choice is a labelled control and is reachable by keyboard; changing it and searching sends that mode | Decision 2 |

## 3. Checks on the evaluation itself

| Check | How | Requirement |
|---|---|---|
| No archive content in the repository | Before the results PR, both read `results.md` and the diff for titles, URLs, queries, topic labels, item ids and summary text. The PR description says this was done. | R-1, R-13 |
| Sheets kept out of the repository | `git status` shows no sheet files; `sheet-template.md` holds headers only | R-2 |
| The owner approved each task | Each sheet has an "owner OK" mark per task before its session | R-3 |
| Mode assignment as planned | The sheet's assigned-mode column matches the table in `plan.md` step 3 | R-7 |
| Every task has success, time and number of queries; every first query has three ranks (or "not in top 10") | Count the filled cells: 24 tasks, 72 replays | R-8, R-9 |
| Topic and summary ratings are done by the owner alone | Stated in `results.md` | R-4, R-10, R-11 |
| Results come from the deployed system, through the user interface | `results.md` names the deployed revision and the dates | R-14 |
| Session problems recorded | Each noted problem has a Linear issue | R-15 |
| Limitations stated | `results.md` has the limitations section | R-16 |

## 4. Done when

- The mode switch is merged and deployed.
- Both sessions, both rating rounds and both self-reports are done.
- `results.md` is merged with the measures from R-9 to R-12, `n` for each value, and the limitations.
- Changelog entries are written, and Linear BAC-65 is closed with a link to the PR.
