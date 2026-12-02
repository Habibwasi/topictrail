# BAC-65 – Evaluation on our own archives (team self-testing): requirements

Builds on: BAC-56 and BAC-55 (semantic, keyword and hybrid search, merged), BAC-60 (dashboard search, merged), BAC-57 and BAC-61 (topics and the topics view, merged), BAC-58 (summaries, merged), BAC-54 (the deployed system).
Plans from: Linear BAC-18 (task scripts) and BAC-65 (the own-archive design, decided 2026-11-10: we test it ourselves, no outside participants).
Companion files: `plan.md` (how to run it), `validation.md` (how each requirement is shown to be met).

## 1. Goal

The report's evaluation and Discussion chapters need real results. Both of us have used the extension in normal browsing since capture worked, so each of us has a real archive. This issue measures, on those archives:

1. **Retrieval** (FR-5, FR-6): whether the three search modes find what we look for, for the three task types: known-item, single-fact and multi-item.
2. **Topics** (FR-4): whether the topics the system made from our own items hang together.
3. **Summaries** (FR-7 to FR-9, NFR-4): how the summaries of our own topics rate on the BAC-17 spot-check scales.
4. **Usability and privacy controls** (NFR-5, NFR-8, NFR-9): how the system and its controls (pause, exclude, delete) felt in daily use.

Two developers testing their own system on their own data is a small, biased sample. The results are a feasibility check, not a user study, and the report says so (R-16).

## 2. Scope

| In | Out |
|---|---|
| Both team members, their own archives on the deployed system | Outside participants, recruitment, ethics approval (decided 2026-11-10) |
| Task-based retrieval in all three modes, rank metrics per mode | Learning outcomes (recall, transfer): BAC-17 Track 2, future work |
| Owner ratings of topics and summaries | RAGAS on captured data: BAC-17 R-20 keeps RAGAS on the offline set only |
| A short self-report on usability and the privacy controls | Tuning parameters during the evaluation |

## 3. Privacy rules for the evaluation

The repository is public, and the archives hold our real browsing.

- **R-1** Nothing from an archive is committed: no titles, URLs, queries, snippets, topic labels, summary text or item ids. The repository gets only counts, rates, means and the task type and age of each task (R-12).
- **R-2** The per-task sheets (tasks, queries, target items, ranks, times) stay in each person's own private storage outside the repository. They are deleted when the report is graded, or kept privately if both agree.
- **R-3** A task writer sees the other person's archive only through a period and a set of items the owner chose to share. The owner may remove any item or task before the session, without giving a reason.
- **R-4** Each person rates only their own topics and summaries (R-10, R-11). Summary text is not shown to the other person unless the owner chooses to.
- **R-5** The evaluation adds no new data flow. Summaries run on the endpoint under our own account, as already agreed for self-testing (`docs/proposals/hf-endpoint-region/`), and nothing is sent to another service.

## 4. Requirements

### Retrieval tasks (FR-5, FR-6)

- **R-6** Each person writes 12 tasks for the other, from the shared part of the other's archive: 4 known-item ("find the video about …"), 4 single-fact ("what did the article say about …") and 4 multi-item ("find everything you saw about …"). In each type, 2 tasks target items captured in the last 7 days (hot) and 2 target older items (cold). For each task the writer records the target items privately (R-2): one for known-item and single-fact, all relevant items for multi-item.
- **R-7** Each task is done in one assigned mode (KEYWORD, SEMANTIC or HYBRID). The modes are rotated so that each person does 4 tasks in each mode, with each task type in each mode at least once, in an order neither person chooses (`plan.md` step 3).
- **R-8** For each task the searcher records: success (found the target, or for multi-item the share of targets found), the time from reading the task to declaring it done or giving up (limit 3 minutes), and the number of queries typed.
- **R-9** The searcher's first query of each task is then run again in all three modes, and the rank of each target in the first 10 results is recorded. From these replays the evaluation reports, per mode, over all 24 tasks: Hit@1, Hit@10 and MRR@10 (first relevant result), and for multi-item tasks Recall@10. Because the same query goes to every mode, the comparison doesn't depend on which mode a task was assigned.

### Topics (FR-4)

- **R-10** Each person rates their own topics from the topics view: every topic with at least 5 items, or the 10 largest if there are more. For each: coherence on a 1 to 5 scale (5: all about one thing), and how many of the first 10 items they would move to another topic or to none. The evaluation reports mean coherence, the share of misplaced items, the number of topics, and the share of items left without a topic.

### Summaries (FR-7 to FR-9, NFR-4)

- **R-11** Each person rates the summaries of up to 6 of their own topics, using the BAC-17 `validation.md` §5 scales: Faithful, Relates ideas, Structured and Preview useful (1 to 5), and Links work (yes or no). Key points are left out because there are no reference key points for real topics. If the endpoint isn't running during the evaluation window, this part is reported as not run rather than replaced with something else.

### Usability and privacy controls (NFR-5, NFR-8, NFR-9)

- **R-12** Each person fills in the System Usability Scale (10 items), and answers 1 to 5 on: "I knew when TopicTrail was capturing", "Pausing and excluding sites worked as I expected", and "I trust that deleting removes my data". There is one free-text answer for each of the three. The results are reported per person, because two answers cannot be averaged into a finding.

### Reporting

- **R-13** Results are written to `docs/specs/BAC-65-self-evaluation/results.md` as tables of the measures above, with `n` for each value, split by task type and by hot and cold where the counts allow. It names no item and quotes no content (R-1).
- **R-14** The searches, topic ratings and summary ratings are done on the deployed system, through the dashboard and the extension as a user would use them, not through scripts against the database.
- **R-15** If something fails during a session (an error, a crash, a wrong result that looks like a bug), it is noted in `results.md` as an observation and filed in Linear. It is not fixed mid-session.
- **R-16** `results.md` states the limitations: two developer participants, their own system, a self-written task set swapped between them, a small `n`, and no statistical test across modes. A real user study is listed as future work.

## 5. Decisions (proposed, for review)

1. **The rank comparison replays the first query in all three modes** (R-9). It gives 24 queries per mode instead of 8, and the same query in each mode makes the comparison fair. The assigned-mode results (R-8) still show how each mode feels to use. Rejected: rank metrics from the assigned mode only (8 tasks per mode, different queries per mode).
2. **The dashboard gets a mode switch** (`plan.md` step 1). The dashboard sends `SEMANTIC` until the BAC-60 follow-up adds the switch, and the evaluation needs all three modes from the same screen. Default HYBRID, the API's own default since BAC-55. Rejected: replaying queries through a script with a copied token, which would not be a user's view (R-14) and puts a token in a terminal history.
3. **Owner ratings instead of V-measure or BCubed on real topics** (R-10). Those need a full reference labelling of every item, which is too much in the time left and would reveal the archive to whoever labels it. V-measure and BCubed stay with BAC-57's synthetic set.
4. **No RAGAS on real summaries** (R-11). BAC-17 R-20 keeps RAGAS on the offline set; a judge model would be another flow for captured text.
