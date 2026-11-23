# BAC-44 – Data export: change log

## 2026-11-23 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** GDPR Art. 15 and 20 need a way for the user to get all their data as a readable, machine-readable file, and the dashboard's "Export my data" button (BAC-59 R-14) is disabled until this endpoint exists. Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-16; 7 decisions to confirm: synchronous export, one JSON document built in memory and sent in chunks, what is included and left out, a read-only snapshot without the settings lock, `200` with a fixed filename and no redirect, a `formatVersion` field, no rate limiter in the app; 3 open questions), `plan.md` (7 steps, 4 h, with the `openapi.yaml` changes: `500`/`503` responses, `Content-Disposition` header, `formatVersion`, the list of what is left out), `validation.md` (document unit tests, PostgreSQL integration and contract tests, manual checks M1 to M9).
