# BAC-63 – Security review: change log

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
