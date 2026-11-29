# BAC-58 – Summaries: change log

Newest entries at the top.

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
