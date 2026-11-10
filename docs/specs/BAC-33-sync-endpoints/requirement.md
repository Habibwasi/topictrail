# BAC-33 – Sync endpoints (upload, settings, consent): requirements

Builds on: BAC-16 (API contract), BAC-28 (schema, PR #18), BAC-31 (token check, PR #28), BAC-29 (encryption module), all merged.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

The extension can upload what it captured, read and change the user's settings, and give or revoke consent. The server only stores what the user consented to, never keeps anything captured before a deletion or revocation, never stores the same capture twice, and encrypts every captured field before it reaches the database.

Must never happen: an item stored without active consent, while paused, from an excluded site or under an old `archiveGeneration`; an `acceptedId` that isn't really committed; a retry that duplicates or overwrites; captured content (URL, title, description) in a log line or error message; one user reading or changing another user's rows.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-33 | One transaction checking consent, settings and `archiveGeneration`; confirm only after commit; no duplicates via `clientItemId`, retries never overwrite; fields encrypted with BAC-29; tests. |
| `docs/design/api/openapi.yaml` (BAC-16, BAC-39) | Endpoints `POST /v1/sync/items`, `GET`/`PATCH /v1/settings`, `GET`/`POST`/`DELETE /v1/consent`; schemas `UploadRequest`, `UploadResponse`, `UserSettings`, `UserSettingsUpdate`, `ConsentInput`, `ConsentRecord`, `Problem`; rules for URL normalization, never-captured paths, default `excludedSites`, same-URL merge, rejection reasons. |
| BAC-28 schema (`server/migrations/001_initial.up.sql`, PR #18) | Tables `users`, `user_settings`, `consent_records` (one active per user), `content_items` (unique `(user_id, client_item_id)` and `(user_id, url_hash)`), `engagement_events`, `upload_receipts` (one row per accepted `clientItemId`). Integration contract: BAC-33 inserts the receipt in the same transaction as the item and events. |
| BAC-31 (`server/app/auth.py`, PR #28) | `require_firebase_identity` → `FirebaseIdentity(uid, issuer)`. Does **not** create users or keys (its R-5). |
| BAC-29 (`server/app/crypto/`) | `provision_user`, `open_user`, `UserCipher.encrypt_str`, `UserCipher.url_hash`, `associated_data(user_id, table, row_id, field)`. Only a local KEK exists; Cloud KMS isn't built yet. |
| Class diagram v3, data schema | `SyncService.uploadItems/getSettings/saveConsent`, `PrivacyService.updateSettings`, `ConsentManager.revoke`. |
| BAC-32 spec | The extension's behaviour this server must match: drops `acceptedIds` and `rejected`, keeps the queue on 403/409/5xx, pushes `trackingPaused` with `PATCH /v1/settings`. |

### What the request missed

1. **Nobody creates the user yet.** Every endpoint needs a `users` row with a key and default settings. BAC-31 explicitly leaves this out and BAC-28 calls it "future BAC-31/33 work". Without it, no endpoint here can work (Decision 1).
2. **No email in the identity.** `users.email` is `NOT NULL UNIQUE`, but `FirebaseIdentity` only carries `uid` and `issuer` (Decision 1).
3. **Field name clash.** The API and BAC-39 say `description`; the schema, the class diagram and migration 001 say `text` (Decision 2).
4. **Score for articles.** The API defines `engagementScore` as "the best watch ratio", which says nothing about web pages (Decision 3).
5. **No defaults where the API needs them.** `user_settings.continuation_time_sec` has no default (the API says 5), and `excluded_sites` defaults to empty (the API has a 24-site list). The server must fill them in when it creates the user (R-3).
6. **FastAPI echoes inputs.** Its default 422 body contains the rejected values (`input`), which would put titles and URLs into responses and logs. That breaks the API's NFR-6 rule (R-24).
7. **Both blockers were still unmerged** when this spec was written, with changes requested (PR #18, PR #28). The code was built on them (Decision 5); both merged on 2026-11-10.

## 3. In scope

- First-request user provisioning (if Decision 1 is agreed).
- `POST /v1/sync/items`, `GET`/`PATCH /v1/settings`, `GET`/`POST`/`DELETE /v1/consent`, exactly as in `openapi.yaml`.
- Server-side URL normalization, the never-captured path rule and `excludedSites` matching.
- Problem-details error responses (`application/problem+json`) for all routes, including the existing auth errors.
- A 5 MB request-body limit (`413 PAYLOAD_TOO_LARGE`).
- Migration `002` for the schema fixes found above.
- Unit tests, PostgreSQL integration tests and contract tests.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| `GET /v1/me`, `DELETE /v1/account`, deletion orchestration | BAC-31 (`/v1/me`) and a later privacy issue (account deletion) |
| `/v1/items` browse, search, delete, `/v1/export` | Later sprint (SearchService, PrivacyService) |
| Cloud KMS KEK and Cloud Run deployment | BAC-34 demo or a deployment issue; this issue uses the local KEK from BAC-29 |
| Rate limiting (`429`) | Later; at Cloud Run or gateway level |
| PostgreSQL row-level security | Later hardening; here isolation comes from every query filtering on the verified `user_id` (R-23) |
| Embedding, chunking, topic grouping after upload | Later sprint (Cloud Tasks job) |
| Extension side of sync | BAC-32 |

## 5. Requirements

### Account provisioning

- **R-1** On the first verified request from a Firebase identity, the server creates the user: a fresh random UUID, a key from `provision_user`, the `users` row (`oauth_provider` = verified issuer, `oauth_subject` = verified UID, `email` = verified email claim) and the `user_settings` row, all in one transaction. Later requests find the user by `(oauth_provider, oauth_subject)`, never by email or by anything in the request. A token without a verified email, or whose email already belongs to another identity (`users.email` is unique), gets `401` and no account; the unused key is destroyed.
- **R-2** Concurrent first requests from the same identity create exactly one user. If the insert loses a uniqueness race (a definite rollback), the key it provisioned is destroyed. If the outcome is unknown (the connection broke during commit), the key is kept and only its name is logged as a possible orphan (BAC-28 integration contract).
- **R-3** New users get the API defaults: `engagementThreshold` 0.1, `continuationTimeSec` 5 (BAC-39), `excludedSites` = the 24-site default list in `openapi.yaml`, `trackingPaused` true, `archiveGeneration` 0, no consent.

### Settings

- **R-4** `GET /v1/settings` returns the caller's `UserSettings`.
- **R-5** `PATCH /v1/settings` accepts `UserSettingsUpdate` (at least one field, no unknown fields, ranges as in the contract), changes only the fields sent, replaces `excludedSites` as a whole list, sets `updatedAt`, and returns the result. `archiveGeneration` can't be set (422 if sent).
- **R-6** `excludedSites` entries are stored normalized: trimmed, lower-case, without a scheme, path or trailing dot, duplicates removed. An entry that isn't a valid host name is a 422.
- **R-7** (Decision 4) Setting `trackingPaused` to `false` without active consent is refused with `403 CONSENT_REQUIRED`.

### Consent

- **R-8** `GET /v1/consent` returns `{ "active": ConsentRecord | null }`.
- **R-9** `POST /v1/consent` validates `ConsentInput`, sets `revokedAt` on any active record and inserts the new one in the same transaction, and returns `201` with the new record. It changes neither `trackingPaused` nor `archiveGeneration`: a narrower consent is enforced at upload time anyway (R-15).
- **R-10** `DELETE /v1/consent` sets `revokedAt` on the active record, sets `trackingPaused = true`, raises `archiveGeneration` by 1, all in one transaction, and returns the settings. With no active consent it still pauses and raises the generation, and returns 200 (the contract says it is not an error; raising anyway is the safe side).

### Upload

- **R-11** `POST /v1/sync/items` validates the whole body against `UploadRequest` (1 to 100 items, 1 to 50 events each, `platformItemId` required for `YOUTUBE`, `watchedSeconds` and `videoDurationSeconds` required for `WATCH_RATIO`). Any violation is `422 VALIDATION_FAILED` and stores nothing.
- **R-12** For `WATCH_RATIO` events, `observedValue` must equal `watchedSeconds ÷ videoDurationSeconds` within 1e-6, otherwise 422.
- **R-13** The whole upload runs in one database transaction that first locks the caller's `user_settings` row. With no active consent it answers `403 CONSENT_REQUIRED`; while paused, `409 TRACKING_PAUSED`. Both store nothing.
- **R-14** Each item whose `clientItemId` already has an `upload_receipts` row is reported in `acceptedIds` and nothing else happens: no new event, no change to the stored item.
- **R-15** Every other item is checked in this order, and the first failing check gives its `rejected` reason: `archiveGeneration` lower than the server's → `STALE_GENERATION`; `contentType` not in the active consent's `allowedTypes` → `CONTENT_TYPE_NOT_ALLOWED`; host in `excludedSites` (the host itself or a subdomain) or first path segment in the never-captured list → `SITE_EXCLUDED`. An item with a *higher* generation than the server's is a 422 (the client can't know a future generation).
- **R-16** The server normalizes `sourceUrl` again (lower-case host, no query or fragment except YouTube `v`, no trailing slash) before the exclusion check and before `urlHash`. The normalized URL is what gets stored.
- **R-17** An accepted item with a new `urlHash` creates a `content_items` row. An accepted item whose `urlHash` already exists adds its events to that row, sets `lastCapturedAt` to the latest and `capturedAt` to the earliest capture (queued items can arrive out of order), and keeps the higher `engagementScore`. Stored `sourceUrl`, `title` and `description` are not overwritten.
- **R-18** Every accepted item gets its events and its `upload_receipts` row in the same transaction. Two items in one request with the same URL are merged the same way.
- **R-19** `engagementScore` (Decision 3): for `VIDEO`, the highest `WATCH_RATIO` `observedValue`; for `ARTICLE`, the highest `SCROLL_DEPTH` `observedValue`; 0 if the item has no event of that metric.
- **R-20** The response is sent only after the commit succeeds. It lists every distinct `clientItemId` of the request exactly once, in `acceptedIds` or in `rejected` (a repeated ID in one request is handled once), and includes the server's `archiveGeneration`. If the commit fails, the answer is a 5xx and nothing is reported as accepted.
- **R-21** Uploads and generation changes for one user can't interleave: R-10 (and later deletions) take the same `user_settings` row lock, so an upload sees either the old or the new generation for its whole transaction.

### Encryption and storage

- **R-22** `sourceUrl`, `title` and `description` are encrypted with the user's `UserCipher` before insert, with associated data `(user_id, "content_items", item id, field)`. `urlHash` is `UserCipher.url_hash(normalized URL)`. No captured field is stored in plaintext.

### Isolation, errors and privacy

- **R-23** Every query filters on the `user_id` that came from the verified token. No endpoint reads a user ID from the path, query or body.
- **R-24** Every error is `application/problem+json` with the contract's `code`: `UNAUTHENTICATED` (401), `CONSENT_REQUIRED` (403), `TRACKING_PAUSED` (409), `PAYLOAD_TOO_LARGE` (413), `VALIDATION_FAILED` (422, with `errors[].location` and `message` but never the rejected value), `INTERNAL` (500), `UNAVAILABLE` (503).
- **R-25** No URL, title or description from a request appears in any log record or error body, including for crashes. A test checks the captured logs.
- **R-26** Request bodies over 5 MB are refused with `413` before they are parsed.

### Code

- **R-27** Endpoint code (`app/api/`) only parses requests and shapes responses; the rules (normalization, exclusion, checks, merge) live in plain functions in `app/sync/` with no database or HTTP calls, so they can be unit-tested. Database access lives in one module per table group.
- **R-28** Lint (`ruff`), tests and the contract test pass in CI, including the PostgreSQL job from BAC-28.

## 6. Decisions (agreed 2026-11-10)

Agreed by Habib; Samuel reviews in the spec pull request.

1. **User provisioning lives in BAC-33, built by Habib** (R-1 to R-3), as a `get_or_create_user` dependency next to `require_firebase_identity`, with `email` added to `FirebaseIdentity` (taken from the verified token's `email` claim; 401 if it's missing or not verified). BAC-31 stays token verification only. Rejected: Samuel adds it to BAC-31 first and BAC-33 waits.
2. **Rename `text` to `description`** in migration `002`, the data schema and the class diagram, to match the API and BAC-39 ("titles and descriptions, never page text"). Rejected: keep `text` in storage and map it in the API.
3. **`engagementScore` for articles is the best scroll depth** (R-19), and the API's wording becomes "the best watch ratio (video) or scroll depth (article)". This stays *proposed* until BAC-9 settles the webpage rule. Rejected: best `observedValue ÷ thresholdValue`.
4. **Unpausing without consent is refused** (R-7, adds a `403` to `PATCH /v1/settings` in the contract). Rejected: allowing it, which would make the settings claim tracking is on while uploads get 403.
5. **Build order:** this spec goes in its own PR now. The code is built on a branch from `samuel/bac-31-token-verification` (which contains #18), and the code PR opens once #18 and #28 are merged. Rejected: waiting for both merges before writing code.
