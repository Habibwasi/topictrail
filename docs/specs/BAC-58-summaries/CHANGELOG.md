# BAC-58 – Summaries: change log

Newest entries at the top.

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
