# BAC-54 – Deploy to Google Cloud (EU): change log

## 2026-11-17 — Project changed to `topictrail`; billing linked

**Who:** Habib decided and granted the access; Claude Code linked billing and updated the spec.

**Why:** `nomadic-raceway-515009-n8` had been picked only because billing was already on it. Keeping the server apart from Firebase meant CORS, a CSP change and a cross-project grant. Moving Firebase there would have meant setting up sign-in again. Linking the same trial billing account to `topictrail` keeps the free credits and avoids both.

**What changed:**
- Google Cloud: Habib gave his second Google account (the owner of the trial billing account) Owner on `topictrail`. Then `gcloud billing projects link topictrail --billing-account=01C2DD-3ABDC8-16BE0A` ran, and `billingEnabled: true` was confirmed. Firebase is now on the Blaze plan.
- Spec: Decision 1 is now `topictrail` for everything. R-2 and R-13 go back to the same-origin `/v1` Hosting rewrite. R-13a (CORS) and the dashboard API-base setting are removed. R-14 keeps the BAC-27 CSP unchanged. R-6a is now R-14a. R-4 has no cross-project grant. R-18 uses `https://topictrail.web.app`.
- `plan.md`: 8 steps, 13 h. `validation.md`: CORS tests replaced by a `no-store` test and a `firebase.json` rewrite test; M3, M10 and M11 back to the single-project form.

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
