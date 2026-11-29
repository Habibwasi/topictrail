# BAC-58 – Summaries: change log

Newest entries at the top.

## 2026-11-29 — Review fixes in the code (PR #109 review, Samuel)

**Who:** Samuel.

**Why:** The PR #109 review requested changes, and Habib had not replied 12 hours later, so Samuel made them (as agreed for stalled reviews), following the spec fixes in PR #108.

**What changed:**
- `jobs/summarize_topic.py`: the topic, members and chunks are read in one transaction under `topics.lock_user` (R-5.2), so a summary can't be built from a name that a delete cleared. An account marked for deletion (no usable UID) is refused before any read, again under the topic lock, before each model call and in the store step. Clearing the marker is a compare-and-clear with the value the job read (R-5.8).
- `repo/summaries.py`: `delete_for_topics` sets the marker only on topics whose summary it deleted, with a new value (R-11, R-5.8); `clear_request` takes the expected value; `lost_requests` skips accounts marked for deletion (R-12); `TopicInput.requested_at`.
- `repo/users.py`: `firebase_uid` is `None` for an account marked for deletion, so the allow-list refuses it in the job, after a regroup and in the sweep (R-5.1).
- `summary/limits.py`, `jobs/sweep.py`, `services/summary_service.py`: `REQUEST_TIMEOUT` is now `SUMMARY_REQUEST_TIMEOUT`.
- `api/openapi.yaml`: the `202` description is quoted (the api-spec lint failed on the comma).
- Tests: `test_an_account_marked_for_deletion_causes_no_call`, `test_a_failing_job_keeps_a_request_made_while_it_ran`, `test_the_read_waits_for_the_topic_lock`, `test_a_deletion_marked_during_the_job_stops_the_next_call` (`test_summarize_pg.py`); `test_a_topic_without_a_summary_gets_no_request_when_it_loses_a_member`, `test_nothing_is_queued_for_an_account_marked_for_deletion`, `test_a_delete_during_a_failing_job_keeps_its_rebuild` (`test_summary_lifecycle_pg.py`).

**Backup:** Git history.

## 2026-11-29 — Code, plan steps 1 to 8 and 10

**Who:** Habib.

**Why:** The spec (PR #108) is written; Habib asked to start the code while Samuel reviews it.

**What changed:**
- `server/`: migration `008_summaries`; `app/summary/` (prompt, segmentation, validator, mapping, language rule, mock output, endpoint client and `FakeModel`); the `summarize_topic` job, its queue methods, internal route and sweep part; summaries deleted or marked stale by deletes and regroups, with rebuilds queued after the regroup; the three routes with the allow-list (`403 SUMMARIES_DISABLED`) and in-process rate limits; `hasSummary`; summaries in the export; `scripts/mock_llm.py` and the `mock-llm` compose service. README section "Summaries (BAC-58)".
- `openapi.yaml`: the §6 answers (`sections[].sourceIds`, `omittedItemCount`, `403 SUMMARIES_DISABLED`, the *Deleting* text, `hasSummary`, `isStale`, FR-O/FR-P/FR-Q named). The FR/NFR spreadsheet has only letter IDs, so §6.3 stands.
- Schema diagram: `summaries` same-owner FK and `sections` contents, `summary_sources.position`, `topics.summaryRequestedAt`, the delete note. Class diagram: `Summary.omittedItemCount`.
- `requirement.md` R-5.2: a job whose request was already answered makes no call, so a regroup that queues a pending request again can't build twice. R-5.6: a failed job reports `DONE` to the queue. `validation.md`: a row for R-5.2, and §6 (status).

**Not done:** step 9 (offline set, eval script, measured run) and the §3 manual checks.

**Backup:** Git history.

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
