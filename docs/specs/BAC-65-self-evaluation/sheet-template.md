# BAC-65 – Evaluation on our own archives: sheet template

Headers and questions only. Each person copies these tables into a local spreadsheet outside the repository folder and outside any synced folder such as Dropbox or iCloud (R-2), one tab per section. A filled-in sheet is never committed, put in a cloud document, or sent by chat or email (R-1, R-2).

## Tab 1: Session

| Field | Value |
|---|---|
| Day the tasks were written (R-6) | |
| Keyword search gave the `422` message before the tasks were written: yes or no (`plan.md`, Risks) | |
| Deployed revision (R-14) | |
| Date and time of the first search | |
| Date and time of the topic and summary ratings (R-10) | |
| Deploy in between: yes or no (R-14) | |
| Searched alone: yes or no (R-3a) | |
| Topics and summaries rated by the owner alone: yes or no (R-4) | |
| Writer's copy deleted: yes or no (R-3) | |

## Tab 2: Tasks

One row per position, 1 to 12. Type and assigned mode come from the table in `plan.md` step 3.

The writer fills in the first six columns, and the owner marks "Owner OK" with the target and number columns hidden. The owner fills in the rest: each task's targets and their number are opened only after that task is done (R-3a), and the replay columns are filled in after all 12 (R-9).

| No. | Type (K, S, M) | Hot or cold | Task text | Target items (hidden until done) | Number of targets (hidden until done) | Owner OK | Assigned mode | Success (K, S: 1 or 0; M: targets found) | Time in seconds (180 at the limit) | Queries typed | First query | Ranks KEYWORD | Ranks SEMANTIC | Ranks HYBRID | Kind of problem (R-15) | Problem details (stay here, R-15) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|

How to fill in the cells:

- **Removed task:** "Owner OK" is "no", and the rest of the row stays empty.
- **Ranks:** one value per target, separated by semicolons (a comma can turn `1,10` into a number; format the three columns as plain text), in the order of the target column: 1 to 10, or `-` when the target isn't in the first 10 results. `422` when the mode answered with the candidate cap, and `none` when the task had no query (R-9).
- **Several captures of the same page or video** count as one target; its best rank is recorded (R-6).
- **Not done within 3 minutes:** success 0, also for M (R-8).

## Tab 3: Topics

Every topic with at least 5 items, or the 10 largest (R-10). Number the topics instead of copying their labels.

| Topic no. | Items in the topic | Coherence (1 to 5) | First items looked at (at most 10) | Items to move |
|---|---|---|---|---|

## Tab 4: Summaries

Up to 6 of the topics in tab 3, rated on the scales in BAC-17 `validation.md` §5 without Key points (R-11).

| Topic no. | Faithful (1 to 5) | Relates ideas (1 to 5) | Structured (1 to 5) | Preview useful (1 to 5) | Links work (yes or no) | Not run or failed (kind only) |
|---|---|---|---|---|---|---|

## Tab 5: System Usability Scale

1 (strongly disagree) to 5 (strongly agree). Statements from Brooke (1996).

| No. | Statement | Answer (1 to 5) |
|---|---|---|
| 1 | I think that I would like to use this system frequently. | |
| 2 | I found the system unnecessarily complex. | |
| 3 | I thought the system was easy to use. | |
| 4 | I think that I would need the support of a technical person to be able to use this system. | |
| 5 | I found the various functions in this system were well integrated. | |
| 6 | I thought there was too much inconsistency in this system. | |
| 7 | I would imagine that most people would learn to use this system very quickly. | |
| 8 | I found the system very cumbersome to use. | |
| 9 | I felt very confident using the system. | |
| 10 | I needed to learn a lot of things before I could get going with this system. | |

Score: the sum of (answer − 1) for the odd statements and (5 − answer) for the even ones, times 2.5. It is between 0 and 100 and is reported per person (R-12).

## Tab 6: Privacy controls

1 (strongly disagree) to 5 (strongly agree).

| Statement (R-12) | Answer (1 to 5) | Free text |
|---|---|---|
| I knew when TopicTrail was capturing. | | |
| Pausing and excluding sites worked as I expected. | | |
| I trust that deleting removes my data. | | |
