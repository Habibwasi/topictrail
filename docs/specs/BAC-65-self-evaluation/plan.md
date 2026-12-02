# BAC-65 – Evaluation on our own archives: plan

Companion files: `requirement.md` (what and why), `validation.md` (how each requirement is shown to be met).

Due 2026-12-04; the report is due 2026-12-10. Steps 1 and 2 can start before the deploy of the open security PRs; steps 3 to 6 need the deployed system.

### Step 1 – Mode switch in the dashboard (2 h)
`dashboard/src/search.ts` takes the mode as a parameter instead of the `SEARCH_MODE` constant; `SearchForm.tsx` gets a three-way choice (Hybrid, Keyword, Semantic), default Hybrid. A new search keeps the chosen mode; paging keeps the mode of the first page. Tests in `search.test.ts` and the form's tests. Own small PR, with a BAC-60 changelog entry (the follow-up its Decision 2 names). (Decision 2)

### Step 2 – Sheets and forms (1 h)
One private sheet per person (R-2) with these columns: task number, type, hot or cold, task text, target items, assigned mode, success, time, number of queries, first query, and the rank of each target in KEYWORD, SEMANTIC and HYBRID. Also a topic-rating tab (R-10), a summary-rating tab (R-11) and the SUS and privacy questions (R-12). A template with the headers only, and no content, goes into this folder as `sheet-template.md`.

### Step 3 – Write and swap the tasks (1 h each)
Each owner picks the period and items to share (R-3). The writer drafts 12 tasks in the order K, S, M, K, S, M, … (K known-item, S single-fact, M multi-item); within each type the first and third are hot, the second and fourth cold (R-6). The owner checks them and may remove any. The assigned mode for each position is fixed in advance, so nobody picks it (R-7):

| Position | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Type | K | S | M | K | S | M | K | S | M | K | S | M |
| Habib searches in | KW | SEM | HYB | SEM | HYB | KW | HYB | KW | SEM | KW | SEM | HYB |
| Samuel searches in | SEM | HYB | KW | HYB | KW | SEM | KW | SEM | HYB | SEM | HYB | KW |

Each row has 4 of each mode, and each type meets every mode at least once.

### Step 4 – Search sessions (1 h each)
The searcher does the 12 tasks in order on the dashboard, with the mode switch set as the table says, while the writer times them and fills in the sheet (R-8). After all 12, the first query of each task is run in all three modes and the target ranks in the top 10 are recorded (R-9). Errors or odd results are noted, not fixed (R-15).

### Step 5 – Topic and summary ratings (45 min each)
Each person, alone, rates their own topics in the topics view (R-10) and up to 6 of their topics' summaries (R-11), then fills in the SUS and privacy questions (R-12).

### Step 6 – Results (2 h)
A short script or spreadsheet formula computes Hit@1, Hit@10, MRR@10 and Recall@10 per mode, success and median time per mode and type, and the topic and summary means. Only these numbers go into `results.md`, with `n` (R-1, R-13), and its limitations section (R-16). Top-level and BAC-65 changelog entries; Linear BAC-65 links the PR.

## Risks

| Risk | Handling |
|---|---|
| The deploy of the open PRs slips past Dec 3 | The evaluation runs on the system as deployed now; nothing in it needs the open security PRs. `results.md` names the deployed version. |
| The summary endpoint is not running | R-11 is reported as not run (no substitute). |
| An archive is too small for 2 hot and 2 cold tasks per type | The writer uses what exists and `results.md` reports the real split. |
| A task reveals something private | The owner removes it before the session (R-3). |
