# Activity and sequence diagram drafts (BAC-35, BAC-36)

**Status:** draft for review. Nothing adopted into `docs/design/` yet. Once both of us agree, the pages move to `docs/design/diagrams/` and this file records what was adopted.

`TopicTrail_Activity_Sequence_Drafts.drawio` has two pages. They describe planned behaviour, not a finished implementation; the calls and error codes follow `docs/design/api/openapi.yaml`.

- **BAC-35 Activity:** capture and sync, with one swimlane each for the extension, the API and the dashboard. UML initial, final and flow-final nodes; loops back for the next page or video; three upload outcomes (accepted or rejected IDs leave the queue, `409`/`403`/`5xx`/network errors keep it for a retry).
- **BAC-36 Sequence:** extension sign-in and consent, the capture loop, upload (an `alt` fragment for success versus paused, no consent or error) and the dashboard's own sign-in and item list. Calls are solid arrows, replies dashed; extension-internal steps are self-messages.

## Review history
- 2026-11-09, Samuel: first draft.
- 2026-11-09, Habib (PR #30 review): missing UML start and end nodes, dead-end branches, no swimlanes; the dashboard never signed in; extension steps not drawn as self-messages; no replies; the database lifeline was called "Encrypted database" although the API encrypts.
- 2026-11-10, Habib (with Claude Code): redrew both pages to fix these and to match the sync contract on `main`: consent and settings use their own endpoints (`POST /v1/consent`, `PATCH`/`GET /v1/settings`), rejections are final, and only `409`/`403`/`5xx`/network errors keep the queue. Token verification stays a call to Firebase because the server uses `check_revoked=True` (`server/app/auth.py`).

## Still open
- The engagement threshold and what "engagement" measures (BAC-7 spec).
- Whether the report needs a separate sequence for account deletion or consent revocation.
