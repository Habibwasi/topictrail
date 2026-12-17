# TopicTrail – Folder Overview

All documents are in `docs/`; the code goes in `extension/`, `dashboard/` and `server/`. The project changed architecture partway through: the current (web app + server) design is in `docs/design/`, and the old Electron design is in `docs/archive/` so the two are never mixed up.

## Old design vs. new design

| | **Old** — `docs/archive/electron-design/` | **New (current)** — `docs/design/` |
|---|---|---|
| Dashboard / UI | **Electron desktop app** the user installs | **Web app** in the browser (`WebApp` class) |
| Where data is stored | **On the device**: `chrome.storage.local` (CSV/JSON), "data never leaves the device" | **On the server**: PostgreSQL, synced over HTTPS |
| Extension → dashboard link | Service worker → `storage.local` → **native messaging** (local socket) → Electron | `SyncClient` → **HTTPS** → `SyncService` |
| Search & summaries | Planned to run locally on the user's machine | Server-side background jobs; summaries use a **managed Hugging Face inference endpoint** on AWS in Ireland under our own account (planned) |
| Login | None (single local user) | **OAuth 2.0**; a token on every request |
| Privacy approach | Data stays local | Per-user encryption, deleting the account destroys the key, data minimization, pause / exclude / delete / export |
| GDPR role | Limited controller exposure | Team is the **data controller**; hosting provider is a processor (DPA, EU region) |

**Why it changed:** embeddings, semantic search and summaries need more computing power than a browser or desktop app reliably has. A web app also avoids asking users to install a separate desktop program. See `CHANGELOG.md`.

## What's in each folder

| Folder | What it holds |
|---|---|
| `docs/project/` | Project proposal and research themes 1–6. |
| `docs/requirements/` | PRD, functional and non-functional requirements, user stories, the FR/NFR spreadsheet and ToS Feasibility (.odt), with PDF exports of the PRD and ToS Feasibility. All updated to the server design. |
| `docs/design/` | The current design: diagrams, the API spec, class diagram explainer and the tech stack decision. |
| `docs/specs/` | One folder per issue, written before the code: `requirement.md`, `plan.md`, `validation.md` and a `CHANGELOG.md` for that feature (the top-level `CHANGELOG.md` covers the whole repo). Currently `BAC-7-engagement-thresholds/`, `BAC-8-youtube-capture/`, `BAC-9-webpage-engagement/`, `BAC-17-summarization-design/`, `BAC-18-test-plan/`, `BAC-26-extension-skeleton/`, `BAC-27-dashboard-skeleton/`, `BAC-28-backend-database/`, `BAC-29-encryption-module/`, `BAC-31-firebase-token-verification/`, `BAC-32-extension-sign-in-and-upload/`, `BAC-33-sync-endpoints/`, `BAC-41-browse-endpoints/`, `BAC-42-account-endpoints/`, `BAC-43-delete-endpoints/`, `BAC-44-data-export/`, `BAC-45-chunking-and-embeddings/`, `BAC-47-cloud-kms-backend/`, `BAC-48-extension-privacy-settings/`, `BAC-49-webpage-capture/`, `BAC-54-deploy-google-cloud/`, `BAC-55-keyword-search/`, `BAC-56-semantic-hybrid-search/`, `BAC-57-topic-grouping/`, `BAC-58-summaries/`, `BAC-59-dashboard-privacy-settings/`, `BAC-60-dashboard-search/`, `BAC-61-topics-view/`, `BAC-63-security-review/`, `BAC-65-self-evaluation/`, `BAC-72-youtube-description/`, `BAC-78-article-scroll-depth/`, `BAC-80-identity-pepper/`, `BAC-81-rate-limits/`, `BAC-84-cloud-sql-tls/`, `BAC-85-project-iam/` and `BAC-88-video-id-plaintext/`. |
| `docs/testing/` | Test documents the report cites: `evaluation-design.md` (task script templates and the argument for the BAC-65 evaluation design), `test-cases.md` (manual system test cases in the supervisor's eight-part format, with the results of their run) and `test-run-results.xlsx` (the sheet the results are recorded in during the run). Written in BAC-18. |
| `docs/proposals/` | Suggestions that are **not** the current design. Each has a `REVIEW.md`. |
| `docs/agile-reports/` | Formal Agile biweekly reports (cycle 3 PDF, cycles 4 to 6 .docx + PDF). |
| `docs/report/` | LaTeX template for the bachelor project report (`main.tex`, `Chapters/`, `References.bib`). `Images/` holds PDF exports of the class diagram v3, data schema, CRC cards and the activity and sequence diagrams; when one of those `.drawio` files changes, re-export it, e.g. `draw.io --export --format pdf --crop --output docs/report/Images/data-schema.pdf docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`. |
| `docs/archive/electron-design/` | The old Electron + local-storage design. History only. |
| `docs/archive/earlier-drafts/` | Backup copies of current documents and diagrams from before earlier edits. |
| `extension/`, `dashboard/`, `server/` | Code: starter projects so far. Each README lists its stack and the commands to run, lint and test it. |
| `.github/workflows/ci.yml` | CI: lints, tests and builds all three projects on every pull request. |

### `docs/design/`
- `TopicTrail_High_Level_Architecture.md`: source-linked overview of the current extension,
  dashboard, API, jobs, data and deployment boundaries, including what is implemented versus planned.
- `diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`: **the current class diagram.**
- `diagrams/TopicTrail_ClassDiagram_WebApp_v2.drawio`: the detailed web-app diagram. It also contains a note listing what was removed or replaced from the Electron version.
- `diagrams/TopicTrail_CRC_Cards_WebApp.drawio`: CRC cards for every class in the v3 diagram.
- `diagrams/TopicTrail_Activity_Sequence_WebApp.drawio`: activity diagram (capture and sync, BAC-35) and sequence diagram (capture to dashboard, BAC-36), two pages; adopted from `docs/proposals/bac35-36-diagrams/` on 2026-12-13 (BAC-68).
- `diagrams/TopicTrail_Data_Schema_WebApp.drawio`: the PostgreSQL data schema for the server design. It replaces `archive/electron-design/diagrams/TopicTrail_Data_Schema_BAC-14.png` (Electron design).
- `api/openapi.yaml`: **the API contract** (OpenAPI 3.1) between the extension, the dashboard and the server: every endpoint, request and response, the upload and deletion rules, and the error codes. Each endpoint names the class-diagram method it implements. CI lints it (`redocly.yaml` at the top level holds the lint rules).
- `TopicTrail Class Diagram explainer.html`: a plain-language walkthrough of the v3 class diagram.
- `TopicTrail Tech Stack Options.docx` (+ `TopicTrail Tech Stack.pdf` export): the tech stack comparison and, at the end, **the decision: stack B, Google Cloud serverless + Python** (2026-10-29; model hosting changed to a managed Hugging Face inference endpoint on 2026-11-10, run on AWS in Ireland since 2026-11-24), with reasons, rejected options (incl. Rust, C#, C and Supabase) and accepted drawbacks.

### `docs/proposals/`
- `extension-redesign/`: the design handoff for the extension's popup, privacy page and toolbar icon (option A), approved by Habib on 2026-12-15 and turned into the spec `docs/specs/BAC-94-extension-redesign/`. Its `REVIEW.md` has the status.
- `library-redesign/`: the design handoff for the library (card grid, list view) and the Topics page (shelves), approved by Habib on 2026-12-15 and turned into the spec `docs/specs/BAC-93-library-redesign/`. Its `REVIEW.md` has the status.
- `hf-endpoint-region/`: where the Hugging Face endpoint runs (AWS Ireland, since Google Cloud endpoints are US-only) and how the missing DPA is handled for the prototype. Keeping Hugging Face, AWS Ireland and no DPA for the prototype are agreed and now in the design documents; `BAC-46-findings.md` answers the BAC-46 spike questions. Its `REVIEW.md` has the status.
- `bac35-36-diagrams/`: review history of the activity (BAC-35) and sequence (BAC-36) diagrams; adopted into `docs/design/diagrams/` on 2026-12-13 (BAC-68), see its `REVIEW.md`.
- `bac30-privacy-notice/`: draft consent screen and privacy notice (BAC-30), under review in PR #29; not for use with participants yet. Its `REVIEW.md` has the status.
- `bac14-v2-samuel-2026-10-29/`: Samuel's Supabase-based schema revision; its `REVIEW.md` lists which ideas were adopted into the current design and which weren't.

### `docs/archive/`
- `electron-design/diagrams/`: original class diagram (+ .html/.pdf), simplified class diagram, CRC cards, package diagram, flowchart (.json/.pdf) and the BAC-14 data schema image. All of them describe the Electron + local-storage design.
- `electron-design/documents/`: `PRD (Reviewed).pdf` and `ToS Feasibility.pdf`, exports that still use the local-first wording (the current exports are in `docs/requirements/`); `before-2026-10-28-edit/` has the original PRD, NFR, requirements spreadsheet and ToS files, saved before they were updated to the server design.
- `earlier-drafts/diagrams/`: v1/v2 of the simplified web-app diagram + preview image, v3 before it was aligned with the data schema, and earlier versions of the data schema and CRC cards (`_before-…` in the file name says which change they predate).
- `earlier-drafts/documents/`: earlier versions of the Tech Stack Options document, the PRD and the other requirement files.

## Still to do
- BAC-94 (extension redesign): agree the spec and its two open questions (four stacked code PRs, the new signed-out copy; `docs/specs/BAC-94-extension-redesign/requirement.md` §7).
- BAC-93 (dashboard redesign): agree the spec (PR #161) and whether it is deployed before or after the hand-in (open questions in `docs/specs/BAC-93-library-redesign/requirement.md` §7).
- Confirm the stack decision with Samuel (the Agile plan lists it as a joint task). His BAC-14 V2 proposal assumed Supabase; see `Proposals/BAC14_V2 (Samuel, 2026-10-29)/REVIEW.md`.
- Hugging Face endpoint: create one test endpoint in AWS `eu-west-1` to measure cold start, latency and cost (BAC-46, `BAC-46-findings.md` §3).
- Cloud KMS (BAC-47): the test ring is in Google Cloud project `nomadic-raceway-515009-n8`; the live test and manual checks M1–M9 passed (2026-11-17/18), M10 comes after a week of self-testing. The temporary Firebase Authentication Viewer grant on `topictrail` was removed on 2026-12-07 (BAC-85 R-6).
- When deploying (BAC-54): set the Cloud SQL backup retention, and say in the report and privacy text that deleted items stay in backups until those expire (found in the BAC-43 spec).
- Cloud KMS (BAC-47): the test ring is in Google Cloud project `nomadic-raceway-515009-n8`; the live test and manual checks M1–M9 passed (2026-11-17/18), M10 comes after a week of self-testing. The temporary Firebase Authentication Viewer grant on `topictrail` is removed in BAC-85 (R-6).
- When deploying (BAC-54): check that the Firebase Hosting rewrite to Cloud Run passes a large streamed `GET /v1/export` response (size and time limits; found in the BAC-44 spec).
- Decide whether pausing tracking should raise `archiveGeneration`, so items the extension captures before it sees a pause set in the dashboard (up to 5 minutes) are dropped instead of uploaded after resume (open question 1 in the BAC-59 spec).
- BAC-54 (deploy). Deployed 2026-11-17 to project `topictrail`, `europe-west1`, on the Google Cloud trial billing account with a budget of 186 DKK a month. Dashboard: `https://topictrail.web.app`; API: `https://topictrail-api-864664110012.europe-west1.run.app`. The BAC-45 items (2 GiB memory, Tasks queue and account, worker variables, hourly sweep) are done. The production KMS ring is `topictrail-users`. Production has run `main` since 2026-11-24; the current deploy is `fcc5320` (2026-12-03, Samuel with `deploy.sh`, M12; recorded in PR #122). Cloud SQL keeps 7 daily backups; point-in-time recovery is off, so no transaction logs are kept beyond them (checked 2026-12-04). Still open:
  - The report and the privacy text (BAC-30) must say deleted items stay in the database backups for up to 7 days.

- BAC-57 (topics), after the code PR: step 7 (labelled set, V-measure k-means vs. BERTopic, memory with the model loaded, which settles `MAX_ITEMS`); manual checks M1–M7, M7 on Cloud Run (first import time with the warmed numba cache).
- BAC-58 (summaries), after the code PR: step 9 (offline set `tests/fixtures/summary_eval/`, `scripts/eval_summaries.py`, one measured run on a test endpoint in `eu-west-1` with latency, cost and a first RAGAS Faithfulness value; needs BAC-46 §3 and the agreed spend); the `docker compose` check with the mock; the report must say a deleted item's summary is deleted and rebuilt, not kept as stale (BAC-58 R-14). For production: put `TOPICTRAIL_SUMMARY_TOKEN` in Secret Manager and keep the allow-list to the team.
- BAC-76: semantic search misses 500 ms at 25 000 chunks (per-user cache of the bits or one encrypted blob per user).
