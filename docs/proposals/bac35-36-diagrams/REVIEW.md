# Activity and sequence diagram drafts (BAC-35, BAC-36)

**Status:** adopted on 2026-12-13 (BAC-68). Both pages moved to `docs/design/diagrams/TopicTrail_Activity_Sequence_WebApp.drawio`, checked against the code on `main`, and added to the report (`docs/report/Images/activity-capture-sync.pdf`, `sequence-capture-dashboard.pdf`). This folder now only keeps the review history.

The file has two pages. Before adoption they described planned behaviour; they now describe the built system, and the calls and error codes follow `docs/design/api/openapi.yaml`.

- **BAC-35 Activity:** capture and sync, with one swimlane each for the extension, the API and the dashboard. UML initial, final and flow-final nodes; loops back for the next page or video; three upload outcomes (accepted or rejected IDs leave the queue, `409`/`403`/`5xx`/network errors keep it for a retry).
- **BAC-36 Sequence:** extension sign-in and consent, the capture loop, upload (an `alt` fragment for success versus paused, no consent or error) and the dashboard's own sign-in and item list. Calls are solid arrows, replies dashed; extension-internal steps are self-messages.

## Review history
- 2026-11-09, Samuel: first draft.
- 2026-11-09, Habib (PR #30 review): missing UML start and end nodes, dead-end branches, no swimlanes; the dashboard never signed in; extension steps not drawn as self-messages; no replies; the database lifeline was called "Encrypted database" although the API encrypts.
- 2026-11-10, Habib (with Claude Code): redrew both pages to fix these and to match the sync contract on `main`: consent and settings use their own endpoints (`POST /v1/consent`, `PATCH`/`GET /v1/settings`), rejections are final, and only `409`/`403`/`5xx`/network errors keep the queue. Token verification stays a call to Firebase because the server uses `check_revoked=True` (`server/app/auth.py`).

- 2026-12-13, Habib (BAC-68): checked against the code and adopted. Changes: titles no longer say "review draft" or "planned"; sign-in is with Google; the engagement decision names the video rule (watch ratio and checkpoint) and the page rule (dwell and scroll); uploads start when the sync alarm fires, at most 100 items per request; the server checks the upload rate limit (`429 RATE_LIMITED`) and queues one embedding task per new item after the commit; the answer carries `archiveGeneration`, and the extension fetches settings when it is newer; `429` keeps the queue like `409`/`403`/`5xx`; a `413`/`422` splits the batch and moves a single invalid item to a failed list; a `403` first re-checks consent.

## Resolved
- The engagement threshold and what "engagement" measures: decided in the BAC-7, BAC-9 and BAC-78 specs; the activity names both rules.
- A separate sequence for account deletion or consent revocation: not drawn. Deletion is described in the report (Implementation, Deletion) and in the BAC-42 spec.
