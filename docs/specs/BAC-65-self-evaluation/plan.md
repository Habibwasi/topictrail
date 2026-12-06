# BAC-65 – Evaluation on our own archives: plan

Companion files: `requirement.md` (what and why), `validation.md` (how each requirement is shown to be met).

Due 2026-12-04; the report is due 2026-12-10. Steps 1 and 2 can start before the deploy of the open security PRs; steps 3 to 6 need the deployed system.

### Step 1 – Mode switch in the dashboard (2 h)
`dashboard/src/search.ts` takes the mode as a parameter instead of the `SEARCH_MODE` constant; `SearchForm.tsx` gets a three-way choice (Semantic, Keyword, Hybrid), default Semantic. A new search keeps the chosen mode; paging keeps the mode of the first page. Tests in `search.test.ts` and the form's tests. Own small PR, with a BAC-60 changelog entry (the follow-up its Decision 2 names). (Decision 2)

### Step 2 – Sheets and forms (1 h)
One private sheet per person (R-2) with these columns: task number, type, hot or cold, task text, target items, assigned mode, success, time, number of queries, first query, and the rank of each target in KEYWORD, SEMANTIC and HYBRID. Also a topic-rating tab (R-10), a summary-rating tab (R-11) and the SUS and privacy questions (R-12). A template with the headers only, and no content, goes into this folder as `sheet-template.md`.

### Step 3 – Write and swap the tasks (1 h each)
Each owner shows the period and items they chose to share on their own screen, in person (R-3). The writer drafts 12 tasks in a local file in the order K, S, M, K, S, M, … (K known-item, S single-fact, M multi-item); within each type the first and third are hot, the second and fourth cold (R-6). Each task follows the template for its type and the writer's checklist in `docs/testing/evaluation-design.md` §1 (BAC-18), which add wording rules only and change none of the numbers here. The writer hands the file over by AirDrop or USB and deletes their copy; the owner reads the task texts with the targets folded away and may remove any. The assigned mode for each position is fixed in advance, so nobody picks it (R-7):

| Position | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Type | K | S | M | K | S | M | K | S | M | K | S | M |
| Habib searches in | KW | SEM | HYB | SEM | HYB | KW | HYB | KW | SEM | KW | SEM | HYB |
| Samuel searches in | SEM | HYB | KW | HYB | KW | SEM | KW | SEM | HYB | SEM | HYB | KW |

Each row has 4 of each mode, and each type meets every mode at least once.

### Step 4 – Search sessions (1 h each)
Each owner, alone (R-3a), does the 12 tasks in order on the dashboard, with the mode switch set as the table says, timing each one and filling in the sheet; a task's targets are opened only after it is done (R-8). After all 12, the first query of each task is run in all three modes and the target ranks in the top 10 are recorded with the assigned mode (R-9). Problems are noted on the sheet; only their kind goes further (R-15).

### Step 5 – Topic and summary ratings (1.5 h each)
Each person, alone and in one sitting, rates their own topics in the topics view (R-10), requests the summaries of up to 6 of them from the topic page, rates each once it is ready (R-11), and fills in the SUS and privacy questions (R-12). The summary requests count against BAC-58's per-user limit (10 an hour), which is enough for 6.

### Step 6 – Results (2 h)
Spreadsheet formulas in the private sheet compute Hit@1, Hit@10, MRR@10 and Recall@10 per mode (also split by assigned and not assigned mode), success and median time per mode and per type, and the topic and summary means. Only these numbers go into `results.md`, with `n` (R-1, R-13), and its limitations section (R-16). Top-level and BAC-65 changelog entries; Linear BAC-65 links the PR.

## Risks

| Risk | Handling |
|---|---|
| The deploy of the open PRs slips past Dec 3 | The evaluation runs on the system as deployed now; nothing in it needs the open security PRs. `results.md` names the deployed version. |
| The summary endpoint is not running | R-11 is reported as not run (no substitute). |
| An archive has more than 2 000 items | KEYWORD and HYBRID answer `422` there (BAC-55 R-20, a measured memory bound that isn't raised for this). Before the tasks are written, each owner runs one Keyword search: the `422` message means the archive is over the cap; if it is over, that owner's replays count `422` as no result (R-9) and `results.md` says so. |
| The mode-switch PR isn't reviewed or deployed in time | It is built and tested in its own PR; the sessions wait for its deploy rather than run with SEMANTIC only, since R-7 needs all three modes. |
| A hot target hasn't been embedded | Hot items come from 1 to 7 days before the writing day (R-6); a target found by KEYWORD but never by SEMANTIC is listed as a limitation (R-16). |
| An archive is too small for 2 hot and 2 cold tasks per type | The writer uses what exists and `results.md` reports the real split. |
| A task reveals something private | The owner removes it before the session (R-3). |
