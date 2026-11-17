# BAC-54 – Deploy to Google Cloud (EU): change log

## 2026-11-17 — Decisions agreed

**Who:** Habib decided; Claude Code updated the spec.

**Why:** The scripts create billed resources, so project, billing, Postgres version and timing had to be settled first.

**What changed:**
- Project: `nomadic-raceway-515009-n8` for the server (it has billing and KMS); Firebase Auth and Hosting stay in `topictrail`. This replaced the proposed same-origin Hosting rewrite with cross-origin calls. New R-13 (dashboard API base URL), R-13a (CORS allow-list), R-6a (`no-store` moved from Hosting into the API); R-14 now adds the Cloud Run origin to the CSP. R-4 gains Firebase Authentication Viewer on `topictrail`. R-2 and R-18 updated.
- Billing: existing account, €25 per month budget.
- PostgreSQL 16 in Cloud SQL, CI and docker-compose.
- Deploy now from a local integration branch with the open server PRs; redeploy from `main` after #48 and #53 merge.
- Defaults taken without separate questions: Cloud SQL connector over a public IP with no authorised networks; search text kept out of logs by our logging, not by an API change.
- `plan.md` rewritten to 8 steps (15 h); `validation.md` gains CORS and dashboard API-base tests, and M3, M10 and M11 are changed for the two-project setup.

## 2026-11-17 — Spec first written

**Who:** Habib (with Claude Code).

**Why:** BAC-54 needs a deployed system for BAC-63 and BAC-65. Several choices (project, billing, database networking, Postgres version, search text in logs) must be agreed before scripts create real, billed resources.

**What changed:** New `requirement.md` (R-1 to R-24, 6 decisions to confirm, 6 points the issue missed: search text in request logs, Hosting needs the same project, public Cloud Run service, Postgres 14 end of life, port 8000, the 60 s Hosting limit), `plan.md` (7 steps, 14 h), `validation.md` (automated tests for the access log and Hosting config, manual checks M1 to M16).

Google Cloud state at the time of writing: Firebase project `topictrail` has no billing linked; `nomadic-raceway-515009-n8` has billing and Cloud KMS (BAC-47 live tests); `topictrail-515009` is unused.
