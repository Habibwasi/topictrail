# BAC-65 – Evaluation on our own archives: results

**Status: Habib's searches, replay, SUS and privacy answers done (2026-12-08); Habib's topics rated (2026-12-08); Habib's summaries and all of Samuel's sessions not run yet.** Sections 2 and 3 hold Habib's archive only (12 tasks) and are pooled with Samuel's once Samuel's session is in; counts are given over `n` so they can be added to Samuel's; medians, MRR@10 and Recall@10 are recomputed from both private sheets when pooled. An empty cell means not measured; it is never an estimate.

Only counts, rates, means, medians, scores and the kind of a failure go in here: no titles, URLs, queries, topic labels, summary text, item ids or free-text answers (R-1, R-13). Every value gets its `n`.

## 1. How it was run (R-3a, R-4, R-14)

| | Habib | Samuel |
|---|---|---|
| Day the tasks were written | 2026-12-06 | |
| Date of the searches | 2026-12-08 | |
| Date of the topic and summary ratings | topics 2026-12-08 12:55; summaries not run yet | |
| Deployed revision | `topictrail-api-00008-vl9` (main at `fcc5320`, deployed 2026-12-03) | |
| Deploy between the first session and the last rating | none from 2026-12-03 until after the topic ratings; 2026-12-08 14:40: `topictrail-api-00009-hzd`, the same image (`fcc5320`), made only so the API reads the sign-up allow-list again for the BAC-18 test account, no code change (summaries still to come) | |
| Searched alone | yes | |
| Own topics and summaries rated alone | yes for topics (2026-12-08 12:55); summaries not run yet | |
| Archive over the 2 000-item cap (`422` for KEYWORD and HYBRID) | no | |
| Tasks written | 12 | |
| At least one full day between writing and searching, target columns hidden (R-3a) | yes (written 2026-12-06, searched 2026-12-08: one full day between) | |
| Tasks with no query | 0 | |
| Hot and cold tasks: K, S, M | 2 + 2 each | |
| How the tasks were searched | task text pasted as the only query; stopped after the first result page (see below) | |

## 2. Searching in the assigned mode (R-8)

**Deviation (Habib):** each task's text was pasted into the search box as the first and only query, and the task ended with that first result page. So success here means "the target is on the first result page for the task text, in the assigned mode, and was noticed", and time is the time to scan one page, not a search that could be refined. Multi-item counts are the targets on that first page, confirmed by the owner after the session. The 3-minute limit was never reached.

Known-item and single-fact: share of tasks where the target was found. Multi-item: mean share of the targets found. A task that reaches 3 minutes counts as not found.

| Mode | `n` K + S | Found, K + S | `n` M | Mean share found, M | `n` time | Median time (s) | Median queries |
|---|---|---|---|---|---|---|---|
| KEYWORD | 3 | 2/3 | 1 | 0.00 (0/3) | 4 | 2.5 | 1 |
| SEMANTIC | 3 | 2/3 | 1 | 1.00 (8/8) | 4 | 4.5 | 1 |
| HYBRID | 2 | 1/2 | 2 | 0.36 (5/7, 0/5) | 4 | 4.0 | 1 |

| Type | `n` | Found (K, S) or mean share (M) | Median time (s) | Median queries |
|---|---|---|---|---|
| Known-item | 4 | 3/4 | 4.0 | 1 |
| Single-fact | 4 | 2/4 | 4.0 | 1 |
| Multi-item | 4 | 0.43 (13/23 targets; per task 5/7, 0/3, 8/8, 0/5) | 3.0 | 1 |

Counts only (R-13), found / tasks for K and S and targets found / targets for M:

| Type | KEYWORD | SEMANTIC | HYBRID | Hot | Cold |
|---|---|---|---|---|---|
| Known-item | 2/2 | 1/1 | 0/1 | 1/2 | 2/2 |
| Single-fact | 0/1 | 1/2 | 1/1 | 1/2 | 1/2 |
| Multi-item | 0/3 | 8/8 | 5/12 | 13/15 | 0/8 |

## 3. The first query replayed in all three modes (R-9)

Hit@1, Hit@10 and MRR@10 use the best rank of any target. A target outside the top 10 adds 0. A `422` counts as no result and is also counted in its own column. Tasks with no query have no replay.

Habib's replay was run on 2026-12-08 by a browser-automation script in the dashboard tab that set the mode, submitted the first query and recorded the API's first page; each rank was read twice. Searches answered `429` (BAC-81's 30 searches a minute) were waited out and re-run, never counted as misses.

| Mode | `n` | Hit@1 | Hit@10 | MRR@10 | `n` M | Recall@10, M | `422` |
|---|---|---|---|---|---|---|---|
| KEYWORD | 12 | 4/12 | 5/12 | 0.345 | 4 | 0.161 | 0 |
| SEMANTIC | 12 | 8/12 | 11/12 | 0.747 | 4 | 0.512 | 0 |
| HYBRID | 12 | 4/12 | 7/12 | 0.419 | 4 | 0.254 | 0 |

Split by whether the mode was the one the first query was written in:

| Mode | Assigned: `n` | Hit@1 | Hit@10 | MRR@10 | `n` M | Recall@10, M | Not assigned: `n` | Hit@1 | Hit@10 | MRR@10 | `n` M | Recall@10, M |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| KEYWORD | 4 | 2/4 | 2/4 | 0.500 | 1 | 0.000 | 8 | 2/8 | 3/8 | 0.268 | 3 | 0.214 |
| SEMANTIC | 4 | 3/4 | 4/4 | 0.833 | 1 | 1.000 | 8 | 5/8 | 7/8 | 0.703 | 3 | 0.349 |
| HYBRID | 4 | 1/4 | 2/4 | 0.375 | 2 | 0.071 | 8 | 3/8 | 5/8 | 0.442 | 2 | 0.438 |

Split by task type:

| Type | Mode | `n` | Hit@1 (count) | Hit@10 (count) |
|---|---|---|---|---|
| Known-item | KEYWORD | 4 | 2 | 2 |
| Known-item | SEMANTIC | 4 | 4 | 4 |
| Known-item | HYBRID | 4 | 2 | 2 |
| Single-fact | KEYWORD | 4 | 0 | 1 |
| Single-fact | SEMANTIC | 4 | 2 | 4 |
| Single-fact | HYBRID | 4 | 0 | 3 |
| Multi-item | KEYWORD | 4 | 2 | 2 |
| Multi-item | SEMANTIC | 4 | 2 | 3 |
| Multi-item | HYBRID | 4 | 2 | 2 |

Split by hot and cold:

| Age | Mode | `n` | Hit@1 (count) | Hit@10 (count) |
|---|---|---|---|---|
| Hot | KEYWORD | 6 | 3 | 3 |
| Hot | SEMANTIC | 6 | 6 | 6 |
| Hot | HYBRID | 6 | 3 | 5 |
| Cold | KEYWORD | 6 | 1 | 2 |
| Cold | SEMANTIC | 6 | 2 | 5 |
| Cold | HYBRID | 6 | 1 | 2 |

Hot targets in KEYWORD's top 10 but not in SEMANTIC's top 10 in the replay: Habib 0 of 19.

## 4. Topics (R-10)

| | Habib | Samuel |
|---|---|---|
| Topics rated (`n`) | 2 (of 2 topics) | |
| All topics with at least 5 items, or the 10 largest | all with at least 5 items (53 and 6 items) | |
| Mean coherence (1 to 5) | 2.5 (1 and 4) | |
| Items looked at (`n`) | 16 (10 + 6) | |
| Share of misplaced items | 7/16 = 0.44 (6/10 and 1/6) | |

Habib's archive formed only two topics: one of 53 items that mixes unrelated subjects (coherence 1) and one of 6 items (coherence 4).

## 5. Summaries (R-11)

| | Habib | Samuel |
|---|---|---|
| Summaries rated (`n`), or "not run" | not run yet | |
| Faithful (mean, 1 to 5) | | |
| Relates ideas (mean, 1 to 5) | | |
| Structured (mean, 1 to 5) | | |
| Preview useful (mean, 1 to 5) | | |
| Links work (yes / rated) | | |

## 6. Usability and privacy controls (R-12)

Per person; two answers are not averaged.

| | Habib | Samuel |
|---|---|---|
| SUS score (0 to 100) | 65.0 | |
| I knew when TopicTrail was capturing (1 to 5) | 5 | |
| Pausing and excluding sites worked as I expected (1 to 5) | 5 | |
| I trust that deleting removes my data (1 to 5) | 5 | |

## 7. Problems during the sessions (R-15)

| Kind of failure | Count | Linear issue |
|---|---|---|
| None during Habib's search session | 0 | |

## 8. Limitations (R-16)

- Two participants, who are also the developers, using their own system. This is a feasibility check, not a user study.
- Each person wrote the tasks for their own archive, so the searcher knew the targets beforehand (Decision 5). Success, time and first queries are likely better than a new user's, so the absolute numbers are an upper bound. Each person's modes were compared on the same tasks, so the bias applies to all three modes alike.
- The numbers are small: at most 24 tasks in total and 8 per mode. There is no statistical test across modes.
- The one-day gap and the hidden target columns (R-3a) reduce how fresh the tasks are, but the owners could still think about a query in advance.
- The first query was written while looking at the assigned mode's results, so the replay in section 3 may favour that mode. Section 3 shows the replay split by assigned and not assigned mode; with this `n` it can't measure the size of the effect, and the comparison is not bias-free.
- The target sets of multi-item tasks may be incomplete, because the owner may not remember every matching item they saw. Recall@10 is measured against that set.
- A hot target missing from SEMANTIC's top 10 may not have been embedded yet, or may only have ranked lower (count in section 3).
- Habib pasted each task's text as the only query and stopped after the first result page (section 2). Habib's R-8 numbers measure one result page for the task wording, not a search a user refines, and Habib's times are the time to scan that page. The replay in section 3 therefore uses the task text as the first query, which is phrased by the task templates (BAC-18) to avoid title words; it is not a query the owner formulated while searching. For the same reason the bias toward the assigned mode described above does not apply to Habib's replay. Because the task text avoids distinctive title words (R-6), it likely favours SEMANTIC over KEYWORD and HYBRID, so Habib's comparison between modes in section 3 is biased against KEYWORD and HYBRID.
- Habib's replay was run by a browser-automation script in the dashboard, with the same requests the dashboard sends; ranks are those of the API's first page.
- A real user study is future work.
