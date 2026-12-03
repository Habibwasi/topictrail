# BAC-63 – Security review: change log

## 2026-12-03 — Spec brought up to date (review of PR #88)

**Who:** Samuel.

**Why:** Habib's review: later pull requests overtook the spec. BAC-81 (PR #112) adds per-user rate limits, BAC-83 (PR #107) answers open question 1, and the PRs listed as open have merged.

**What changed:** `requirement.md`: the PRs listed as running alongside are merged and read on `main`; Decision 4's outcome is the fix in BAC-81; open question 1 is answered by BAC-83; the Dockerfile and BAC-44 source rows and R-3 say what changed. `plan.md` step 1 and `validation.md` no longer name PR #69's head.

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
