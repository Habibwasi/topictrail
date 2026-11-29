# BAC-58 – Summaries: change log

Newest entries at the top.

## 2026-11-29 — Review fixes (PR #108 review, Samuel)

**Who:** Samuel.

**Why:** The PR #108 review requested four changes, and Habib had not replied 12 hours later, so Samuel made them (as agreed for stalled reviews).

**What changed:**
- R-11: the rebuild marker is set only on topics whose summary was just deleted, so a delete or regroup never starts a model call for a topic without a summary.
- R-5.1: the job also refuses accounts marked for deletion; R-11 and R-12 don't queue for them.
- R-5.2: the topic, members and chunks are read in one transaction under the topic lock; a stale topic ends `DONE`; a `NULL` marker ends the job.
- New R-5.8: every clear of the marker by the job is a compare-and-clear.
- R-7, R-12: the marker timeout is `SUMMARY_REQUEST_TIMEOUT`, not Cloud Run's `REQUEST_TIMEOUT`.
- §1 and R-6: two instances may run one topic's job at once; the store check keeps the result right.
- `validation.md`: rows for each of these.

**Backup:** Git history.

## 2026-11-29 — BAC-63 S-17: the endpoint token (BAC-87)

**Who:** Samuel.

**Why:** BAC-63 finding S-17 asked BAC-58 for three security requirements. Two were already here: no content or token in logs and errors (R-19, tested in `validation.md` §2) and per-user limits on `POST` and `expand` with `429` (R-9). The third, a token valid for the endpoint only, was missing.

**What changed:** New R-17a (fine-grained token with only the Inference Endpoints call permission, kept in Secret Manager, readable by `topictrail-api` only, revoked after the measured run) and a manual check for it in `validation.md` §3.

**Backup:** Git history.

## 2026-11-29 — Spec first written

**Who:** Habib.

**Why:** BAC-57 is merged, so summaries can be built per topic. BAC-17 fixed the prompt, output, checks and evaluation; BAC-58 needs storage, the job, queueing, the endpoints, the endpoint client, rate limits and a mock endpoint agreed before code, and BAC-17 left its contract questions 1, 2, 3, 12 and 13 to this issue.

**What changed:** New `requirement.md` (R-1 to R-24, seven points the request missed, answers to BAC-17's contract questions, seven proposed decisions, four open questions), `plan.md` (target layout, ten steps, risks) and `validation.md` (tests per requirement, manual checks, definition of done, the table for the measured run). The Linear scope's "summary marked `isStale` and may still contain deleted material" is replaced by BAC-17 R-14a (delete and rebuild). `openapi.yaml` and the diagrams change in plan step 1, in the code pull request.

**Backup:** Git history.
