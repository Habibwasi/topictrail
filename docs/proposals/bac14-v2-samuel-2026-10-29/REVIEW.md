# Review of BAC-14 V2: what was adopted

2026-10-29. Reviewed against the current design at Habib's request (written by Claude Code). Samuel's files in this folder are unchanged.

## Context
When V2 was written, BAC-15 (tech stack) showed no completed decision. The decision was recorded the same morning: **stack B, Google Cloud serverless + Python** (Cloud SQL, Firebase Authentication, FastAPI on Cloud Run, one Cloud KMS key per user, self-hosted models). It's in the *Decision* section of `docs/design/TopicTrail Tech Stack Options.docx`, which also explains why Supabase was not chosen. Please read it and raise anything you disagree with; it was meant to be a joint decision.

## Adopted into the current design
| V2 idea | Where it went |
|---|---|
| `archive_generation`: raised on every deletion; stale queued uploads are rejected | Schema (`user_settings.archiveGeneration`, *Deleting data* note), class diagram (`UserSettings`), CRC cards, PRD edge cases |
| Same-owner composite foreign keys `(user_id, id)` | Schema: events, chunks, topic memberships and summary sources now reference parents through `(userId, id)` |
| One active consent per user (partial unique index) | Schema (`consent_records`) |
| Tracking paused by default | Schema (`trackingPaused DEFAULT true`), CRC card |
| Identity from the verified session, never from the request | Schema *Keys & rules* note, class diagram login note, CRC card |
| Transactional, idempotent upload; acknowledge only after commit | Schema *Keys & rules* note |
| Date-range deletion = items whose capture time is in [from, to) | Schema note, NFR-8 in the PRD, NFR document and FR/NFR spreadsheet |

## Not adopted (conflicts with decided requirements)
- **Supabase** as platform and `auth.users` as identity: replaced by Cloud SQL + Firebase Authentication (decision).
- **Plain-text storage** and dropping the per-user key / backup-erasure guarantee: NFR-6 requires per-user encryption. Your point that it is unverified is fair. Sprint task 10 (encryption module) includes the test "once the key is destroyed, data can't be decrypted".
- **Plain `real[]` embeddings without a binary copy**: FR-J specifies the encrypted two-step search.
- **No model infrastructure**: NFR-6 and the decision put self-hosted models on a Cloud Run GPU.
- **Extension-owned dashboard**: the class diagram and decision keep a separate web app on Firebase Hosting.
- **Topics without algorithm/version/isStale, no summaries tables**: needed for the clustering evaluation (NFR-3) and summaries (FR-O/P/Q).

## Still open: decide together
- **Titles only or page text?** V2 stores titles only, and so does the PRD's ToS section ("MVP embeds titles and metadata only"). The schema and the PRD's *Considerations* allow description and page text. Pick one and update the other.
- Your SQL CHECK constraints (watch-ratio consistency, URL without query string, embedding shape) are good. With encrypted columns, the URL and text checks must move into the API; the numeric ones can stay in the database.
