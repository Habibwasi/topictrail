# BAC-65 – Evaluation on our own archives: results

**Status: not run yet.** The tables are empty until both sessions are done (`plan.md` steps 3 to 5). An empty cell means not measured; it is never an estimate.

Only counts, rates, means, medians, scores and the kind of a failure go in here: no titles, URLs, queries, topic labels, summary text, item ids or free-text answers (R-1, R-13). Every value gets its `n`.

## 1. How it was run (R-3a, R-4, R-14)

| | Habib | Samuel |
|---|---|---|
| Day the tasks were written | | |
| Date of the searches | | |
| Date of the topic and summary ratings | | |
| Deployed revision | | |
| Deploy between the first session and the last rating | | |
| Searched alone | | |
| Own topics and summaries rated alone | | |
| Archive over the 2 000-item cap (`422` for KEYWORD and HYBRID) | | |
| Tasks written | | |
| At least one full day between writing and searching, target columns hidden (R-3a) | | |
| Tasks with no query | | |
| Hot and cold tasks: K, S, M | | |

## 2. Searching in the assigned mode (R-8)

Known-item and single-fact: share of tasks where the target was found. Multi-item: mean share of the targets found. A task that reaches 3 minutes counts as not found.

| Mode | `n` K + S | Found, K + S | `n` M | Mean share found, M | `n` time | Median time (s) | Median queries |
|---|---|---|---|---|---|---|---|
| KEYWORD | | | | | | | |
| SEMANTIC | | | | | | | |
| HYBRID | | | | | | | |

| Type | `n` | Found (K, S) or mean share (M) | Median time (s) | Median queries |
|---|---|---|---|---|
| Known-item | | | | |
| Single-fact | | | | |
| Multi-item | | | | |

Counts only (R-13), found / tasks for K and S and targets found / targets for M:

| Type | KEYWORD | SEMANTIC | HYBRID | Hot | Cold |
|---|---|---|---|---|---|
| Known-item | | | | | |
| Single-fact | | | | | |
| Multi-item | | | | | |

## 3. The first query replayed in all three modes (R-9)

Hit@1, Hit@10 and MRR@10 use the best rank of any target. A target outside the top 10 adds 0. A `422` counts as no result and is also counted in its own column. Tasks with no query have no replay.

| Mode | `n` | Hit@1 | Hit@10 | MRR@10 | `n` M | Recall@10, M | `422` |
|---|---|---|---|---|---|---|---|
| KEYWORD | | | | | | | |
| SEMANTIC | | | | | | | |
| HYBRID | | | | | | | |

Split by whether the mode was the one the first query was written in:

| Mode | Assigned: `n` | Hit@1 | Hit@10 | MRR@10 | `n` M | Recall@10, M | Not assigned: `n` | Hit@1 | Hit@10 | MRR@10 | `n` M | Recall@10, M |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| KEYWORD | | | | | | | | | | | | |
| SEMANTIC | | | | | | | | | | | | |
| HYBRID | | | | | | | | | | | | |

Split by task type:

| Type | Mode | `n` | Hit@1 (count) | Hit@10 (count) |
|---|---|---|---|---|
| Known-item | KEYWORD | | | |
| Known-item | SEMANTIC | | | |
| Known-item | HYBRID | | | |
| Single-fact | KEYWORD | | | |
| Single-fact | SEMANTIC | | | |
| Single-fact | HYBRID | | | |
| Multi-item | KEYWORD | | | |
| Multi-item | SEMANTIC | | | |
| Multi-item | HYBRID | | | |

Split by hot and cold:

| Age | Mode | `n` | Hit@1 (count) | Hit@10 (count) |
|---|---|---|---|---|
| Hot | KEYWORD | | | |
| Hot | SEMANTIC | | | |
| Hot | HYBRID | | | |
| Cold | KEYWORD | | | |
| Cold | SEMANTIC | | | |
| Cold | HYBRID | | | |

Hot targets in KEYWORD's top 10 but not in SEMANTIC's top 10 in the replay: (count) of (`n` hot targets in replayed tasks).

## 4. Topics (R-10)

| | Habib | Samuel |
|---|---|---|
| Topics rated (`n`) | | |
| All topics with at least 5 items, or the 10 largest | | |
| Mean coherence (1 to 5) | | |
| Items looked at (`n`) | | |
| Share of misplaced items | | |

## 5. Summaries (R-11)

| | Habib | Samuel |
|---|---|---|
| Summaries rated (`n`), or "not run" | | |
| Faithful (mean, 1 to 5) | | |
| Relates ideas (mean, 1 to 5) | | |
| Structured (mean, 1 to 5) | | |
| Preview useful (mean, 1 to 5) | | |
| Links work (yes / rated) | | |

## 6. Usability and privacy controls (R-12)

Per person; two answers are not averaged.

| | Habib | Samuel |
|---|---|---|
| SUS score (0 to 100) | | |
| I knew when TopicTrail was capturing (1 to 5) | | |
| Pausing and excluding sites worked as I expected (1 to 5) | | |
| I trust that deleting removes my data (1 to 5) | | |

## 7. Problems during the sessions (R-15)

| Kind of failure | Count | Linear issue |
|---|---|---|

## 8. Limitations (R-16)

- Two participants, who are also the developers, using their own system. This is a feasibility check, not a user study.
- Each person wrote the tasks for their own archive, so the searcher knew the targets beforehand (Decision 5). Success, time and first queries are likely better than a new user's, so the absolute numbers are an upper bound. Each person's modes were compared on the same tasks, so the bias applies to all three modes alike.
- The numbers are small: at most 24 tasks in total and 8 per mode. There is no statistical test across modes.
- The one-day gap and the hidden target columns (R-3a) reduce how fresh the tasks are, but the owners could still think about a query in advance.
- The first query was written while looking at the assigned mode's results, so the replay in section 3 may favour that mode. Section 3 shows the replay split by assigned and not assigned mode; with this `n` it can't measure the size of the effect, and the comparison is not bias-free.
- The target sets of multi-item tasks may be incomplete, because the owner may not remember every matching item they saw. Recall@10 is measured against that set.
- A hot target missing from SEMANTIC's top 10 may not have been embedded yet, or may only have ranked lower (count in section 3).
- A real user study is future work.
