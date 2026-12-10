# BAC-63 – Security review: change log

## 2026-12-09 — S-1 closed

**Who:** Samuel.

**Why:** S-1 stayed open until BAC-54 check M18 (an account deleted end to end in production) passed. BAC-18 test cases TC-J01 to J03 ran it on 2026-12-09 (PR #147).

**What changed:** `findings.md`: S-1 in the status list is closed, with the evidence: two `202` responses logged as `account deleted` with no failed step, both KMS key versions `DESTROY_SCHEDULED`, and a new Firebase UID on signing in again. The pull-request table says M18 passed.

**Backup:** Git history.

## 2026-12-09 — S-13 confirmed

**Who:** Habib, Samuel.

**Why:** BAC-86: the budget can only be read from the billing account's owner. Habib checked it and asked for it to be recorded here.

**What changed:** `findings.md`: S-13 in the status list is confirmed (budget `topictrail`, 186 DKK a month, project only, 50, 90 and 100 %), with the two limits (credits count against spend; the alert email's delivery was not tested). The first check's "not checked" line points to it.

**Backup:** Git history.

## 2026-12-09 — Status brought up to date (review of PR #97)

**Who:** Habib, on Samuel's PR #97.

**Why:** Most fixes merged after the 2026-12-03 status list, and the report summary still described the state of 2026-11-28.

**What changed:** `findings.md`: section 8's status list is for 2026-12-09 and overrides the first outcomes; S-4 and S-7 say they were fixed; section 9 marks PRs #95 and #96 as merged and no longer lists S-4 and S-6 as accepted; section 10's summary (204 words) says what was fixed and what is still open. S-1 stays open until BAC-54 check M18 passes.

**Backup:** Git history.

## 2026-12-09 — R-6 wording and open question 2 (review of PR #88)

**Who:** Habib, on Samuel's PR #88.

**Why:** Finding S-14 showed that R-6 put the Firebase tokens in `chrome.storage.local`, where they are not. Open question 2 was still open, although the review had already read 7 and 30 days of logs.

**What changed:** `requirement.md`: R-6's storage check names the SDK's IndexedDB for the session; R-8 asks for at least 7 days of logs; open question 2 is answered. `validation.md`: the spec-agreed box is ticked.

**Backup:** Git history.

## 2026-12-03 — Status of the fixes

**Who:** Samuel.

**Why:** Several fixes have merged or been carried out since the findings were written.

**What changed:** `findings.md` section 8 gets a status list for 2026-12-03. The findings and their first outcomes stay as written.

**Backup:** Git history.

## 2026-12-03 — Spec brought up to date (review of PR #88)

**Who:** Samuel.

**Why:** Habib's review: later pull requests overtook the spec. BAC-81 (PR #112) adds per-user rate limits, BAC-83 (PR #107) answers open question 1, and the PRs listed as open have merged.

**What changed:** `requirement.md`: the PRs listed as running alongside are merged and read on `main`; Decision 4's outcome is the fix in BAC-81; open question 1 is answered by BAC-83; the Dockerfile and BAC-44 source rows and R-3 say what changed. `plan.md` step 1 and `validation.md` no longer name PR #69's head.

**Backup:** Git history.

## 2026-11-28 — Review carried out; findings written up

**Who:** Samuel.

**Why:** Plan steps 1 to 8, before the evaluation (BAC-65) puts real browsing history into the deployed system.

**What changed:** New `findings.md` with the threat model over the nine boundaries, the dependency audit, the endpoint table (all routes, PR #69's export included), the extension and dashboard checks, the read-only check of the deployed Google Cloud and Firebase settings, 19 numbered findings with outcomes, the Linear issues still to open, and the 150 to 250 word summary for the report. The commit under review is written at the top of the file.

- **One blocking finding (S-1):** the API's service account holds Firebase Authentication Viewer, which cannot delete Firebase users, so `DELETE /v1/account` would stop at its first step in production. Fix in PR #95 (custom role with only `firebaseauth.users.delete`); the owner still has to run `setup.sh` once and BAC-54's new check M18. No account has been deleted in production yet.
- **Fixed:** the development-only npm findings, in PR #96 (lock files only).
- **Accepted** (reasons in the file): the four high `@grpc/grpc-js` findings, which are not in either build (decision 3); no per-user rate limit while only two people use the system (decision 4); and several low items.
- **Linear issues opened (BAC-79 to BAC-87):** schedule the deletion reconciler, set the identity pepper in production, a per-user limit and a sign-up restriction before anyone else gets access, pin the Python dependencies (open question 1), require TLS on Cloud SQL, tidy project IAM, confirm the budget alert, and the extra requirements for BAC-58.
- **Not checked:** the budget alert (the billing account belongs to a second account), the OAuth consent screen's status, and the contents of the deployed image.
- Open question 2 (the log sample): the review read 7 and 30 days, counting matches only; none held captured content.

The review changed no deployed configuration. The audit tools ran outside the repository, and no raw cloud or log output was kept.

**Backup:** Git history.

## 2026-11-26 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** From the evaluation (BAC-65) on, the deployed system holds our own real browsing history, and the report makes privacy claims about it. Spec-driven: the scope and the "blocking" test are agreed before the review is carried out.

**What changed:** New files:
- `requirement.md`: R-1 to R-12, covering the threat model over nine trust boundaries, the dependency audit, the endpoint check, the clients, the read-only check of the deployed configuration, and the findings with their outcomes. It has 6 decisions to confirm (a document, not code; STRIDE per boundary; only shipped dependency findings can block; rate limiting accepted while only we use the system; the Hugging Face boundary becomes requirements for BAC-58; the blocking test instead of CVSS) and 2 open questions (a Python lock file; the log sample period).
- `plan.md`: 8 steps, about 4 h.
- `validation.md`: review checks on `findings.md` and the definition of done.

A pre-review run of the audit tools on 2026-11-26 gave this:
- `pip-audit`: no known vulnerabilities in the server's resolved dependencies.
- `npm audit`: 4 high and 8 moderate findings in the extension, and 4 high and 7 moderate in the dashboard. All four high findings come from `@grpc/grpc-js` under `firebase` → `@firebase/firestore`.
