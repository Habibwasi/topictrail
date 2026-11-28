# BAC-44 – Data export: requirements

Linear: BAC-44 "Data export": all of a user's data as one decrypted JSON file (GDPR Art. 15 and 20). 4 h, assignee Samuel. Habib reviews this spec in the pull request before any code is written.
Builds on: BAC-29 (encryption module, `UserCipher`), BAC-31 (token check), BAC-33 (sync endpoints, settings, consent), BAC-41 (browse endpoints: `ItemRow`, `search_service._open`, `browse_routes.item_json`), BAC-43 (delete endpoints, `privacy_routes.py`), BAC-47 (Cloud KMS backend, `KeyServiceUnavailableError` → `503`), all merged.
Runs alongside: BAC-42 in PR #52 (`GET /v1/me`, reads the same `users` columns), BAC-54 (`Cache-Control: no-store` on `/v1`, deployment).
Unblocks: the disabled "Export my data" button in the dashboard (BAC-59 R-14, Decision 2).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

A signed-in user downloads everything TopicTrail stores about them as one JSON file: their account, settings, consent history and every captured item with its engagement events, decrypted and readable. The file is the answer to a GDPR access request (Art. 15) and can be read by another program (Art. 20, "structured, commonly used and machine-readable").

Must never happen: another user's data in the file; ciphertext, key material or keyed hashes in the file; a file that is silently missing items because a row failed to decrypt; captured content (URL, title, description) in a log line or error body; the export changing anything stored (settings, generation, items).

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-44 | "All of a user's data as one decrypted JSON file (GDPR Art. 15 and 20)". 4 h. |
| `docs/design/api/openapi.yaml` | `exportData`: `GET /v1/export`, `PrivacyService.exportData(userId)`, "everything stored about the user, decrypted, as one JSON file"; embeddings left out ("derived numbers, not readable data"); `200` as a download (`Content-Disposition: attachment`), `401`, `429`. Schema `Export`: required `exportedAt`, `user` (`User`: `id`, `email`, `createdAt`), `settings` (`UserSettings`), `consentRecords` ("full history, including revoked records"), `items` (`ContentItem` + required `events`: `EngagementEvent[]`), `topics`, `summaries`. `ContentItem.description` is "only in `GET /v1/items/{itemId}` and the export". `EngagementEvent` has `unevaluatedProperties: false`, so an optional field must be left out, not sent as `null`. `Problem` codes include `INTERNAL` (500) and `UNAVAILABLE` (503); the export lists neither. |
| Class diagram v3 | `PrivacyService.exportData(userId)`; the arrow `WebApp` → server reads "HTTPS: settings, delete, export". No new concept, so no diagram change. |
| Schema (migrations `001`, `002`) | `users` (`email`, `created_at`, plus `oauth_provider`, `oauth_subject`, `wrapped_data_key`, `kms_key_name`); `user_settings`; `consent_records` (all rows, revoked ones kept); `content_items` (`source_url`, `title`, `description` encrypted; `url_hash` keyed hash; `client_item_id`; plain `platform`, `platform_item_id`, `content_type`, `engagement_score` `real`, `captured_at`, `last_captured_at`); `engagement_events` (all plain); `upload_receipts`. |
| BAC-29 spec / `app/crypto/cipher.py` | Associated data binds each ciphertext to `(user, table, row id, field)`, so a row of another user can't decrypt under this user's key. One `UserCipher` per request, dropped afterwards (R-13). |
| BAC-41 spec (merged) | R-11 (open the cipher once per request and only if there is a row), R-12 (RFC 3339 UTC with `Z`, `engagementScore` rounded to 6 decimals; changed by R-7 to the shortest decimal, `json_shapes.real()`), R-14 and Decision 4 (a row that fails to decrypt fails the request with `500`; the log names only the item ID), Decision 5 (`topicIds` left out until BAC-57). `search_service._open` and `browse_routes.item_json` do the per-item decrypt and JSON. |
| BAC-33 spec | R-21 (every write to settings, consent or the generation takes the `user_settings` row lock), R-23 (user ID only from the token), R-24/R-25 (problem details; no captured content in logs or errors). |
| BAC-43 spec | R-12 and its test: an endpoint that needs no key never opens one. Rate limiting left to Cloud Run or a gateway. |
| BAC-59 spec | R-14 and Decision 2: "Export my data" is shown disabled until this endpoint merges; its behaviour is then added to BAC-59. R-15 maps `RATE_LIMITED` and other codes to messages. The dashboard calls same-origin `/v1` with a Bearer token. |
| GDPR Art. 15 and 20 | Art. 15: a copy of the personal data being processed. Art. 20: data the user provided, in a structured, commonly used, machine-readable format, which they can pass to another controller. |

### What the request missed

1. **A plain link can't download it.** Every request needs `Authorization: Bearer`, which an `<a href>` can't send. The dashboard has to `fetch` the file and save the blob itself, so the response must carry the filename in `Content-Disposition` and work with `fetch` (same origin, no redirect to a second host) (R-10, Decision 5).
2. **"Everything stored" includes things that aren't readable data.** `url_hash` (a keyed hash), `client_item_id` and `upload_receipts` (random IDs for retry safety), `wrapped_data_key` and `kms_key_name` (key material), `oauth_provider`/`oauth_subject` (the sign-in identity) are stored per user. The contract only names embeddings as left out. The spec must list what is left out and why, and the contract must say so (R-6, Decision 3).
3. **Topics and summaries don't exist yet.** `Export` requires `topics` and `summaries`. Until BAC-57 and BAC-58 add their tables these are empty arrays, which is true ("you have none"), unlike `topicIds` on items, which BAC-41 leaves out (R-5).
4. **The pieces must come from one moment.** Settings, consent, items and events are read in several queries. If a delete or an upload commits in between, the file could hold events of an item that isn't in it, or a generation that doesn't match the items. One read-only transaction with a snapshot avoids that without locking anyone out (R-8, Decision 4).
5. **Cloud Run caps non-streamed responses at 32 MiB.** A worst-case item (2 048-character URL, 1 000-character title, 5 000-character description, many events) is around 10 KB of JSON, so a few thousand of them can pass the cap. Sending the finished file in chunks avoids it (R-11, Decision 2). Firebase Hosting's own limits on the rewrite are checked with BAC-54.
6. **The contract lists no `500` or `503`.** Decryption failure and an unreachable Cloud KMS are real outcomes of this endpoint (R-13).
7. **No `403`.** Withdrawing consent stops capture; it doesn't take away the right of access. The export works with or without active consent and while tracking is paused (R-3).
8. **Art. 20 portability benefits from a format version.** A program reading the file needs to know which layout it has once topics and summaries fill in. The contract has no such field (R-4, Decision 6).

## 3. In scope

- `GET /v1/export` as in `openapi.yaml`, with the contract changes listed in the decisions.
- `PrivacyService.export_data` reading everything in one read-only snapshot and decrypting items with one `UserCipher`.
- Repo functions for the user profile, all consent records, all items and all events of a user.
- Unit tests for the JSON shape, PostgreSQL integration tests, contract tests.
- `openapi.yaml`, `server/README.md` and change logs.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Topics and summaries in the export (empty arrays until then) | BAC-57, BAC-58 fill them in |
| Chunks and embeddings | Never exported (contract): derived numbers, rebuilt from the text |
| Enabling the dashboard's "Export my data" button and saving the file | BAC-59, as a change to its spec once this merges (Decision 2 there) |
| Asynchronous export (Cloud Tasks job, file in Cloud Storage, signed URL) | Later, only if archives outgrow the sync bound (Decision 1) |
| Firebase Authentication data (provider, last sign-in), which lives in Firebase, not our database | Open question 2 |
| Rate limiting | Cloud Run or a gateway, as in BAC-33 and BAC-43 (Decision 7) |
| Import of an export file | Not planned |
| `Cache-Control: no-store` on every `/v1` route, Hosting rewrite | BAC-54 (this endpoint sets it itself too, R-10) |

## 5. Requirements

### Endpoint and content

- **R-1** `GET /v1/export` answers `200` with one JSON document matching the `Export` schema in `openapi.yaml` (after the changes in plan step 6).
- **R-2** The document holds, for the caller only:
  - `formatVersion`: `1` (Decision 6).
  - `exportedAt`: the time the snapshot was taken (R-8), RFC 3339 UTC.
  - `user`: `id`, `email` and `createdAt` from the `users` row.
  - `settings`: the stored settings in the `UserSettings` shape, as `GET /v1/settings` returns them (including `archiveGeneration`).
  - `consentRecords`: every consent record, active and revoked, oldest `givenAt` first.
  - `items`: every item, ordered by `capturedAt` ascending, then `id` (oldest first, like an archive), each with `id`, `platform`, `platformItemId`, `sourceUrl`, `title`, `description` (`null` if none was captured), `contentType`, `engagementScore`, `capturedAt`, `lastCapturedAt` and `events`.
  - `topics` and `summaries`: empty arrays (R-5).
- **R-3** The export works whatever the consent and pause state: no `403`, no consent check.
- **R-4** Each item's `events` holds all its engagement events, ordered by `occurredAt` then `id`, each with `id`, `occurredAt`, `metric`, `observedValue`, `thresholdValue`, `ruleVersion`, and those of `watchedSeconds`, `videoDurationSeconds`, `activeDwellSeconds`, `scrollDepthRatio` that are stored. Unstored optional fields are left out, not `null` (contract: `unevaluatedProperties: false`).
- **R-5** `topics` and `summaries` are `[]` until BAC-57 and BAC-58; items carry no `topicIds` (as BAC-41 Decision 5). Those issues add them here, and raise `formatVersion` only if an existing field changes meaning.
- **R-6** The document never contains: `url_hash`, `client_item_id`, upload receipts, chunks or embeddings, `wrapped_data_key`, `kms_key_name`, `oauth_provider`, `oauth_subject`, or any ciphertext. `openapi.yaml`'s `exportData` description lists what is left out and why (Decision 3).
- **R-7** Times are RFC 3339 in UTC with a `Z`; `engagementScore`, `observedValue`, `thresholdValue` and the other `real` columns are written as the shortest decimal that reads back as the same `real` value, so the file shows `0.1` and not `0.10000000149`, and `1234.56` and not `1234.560059`.

### Consistency and side effects

- **R-8** Everything is read in one read-only `REPEATABLE READ` transaction, so all parts come from the same snapshot. It takes no `user_settings` lock and writes nothing: `archiveGeneration`, `updatedAt` and every row stay as they were (Decision 4). Uploads and deletes running at the same time are not blocked; the file shows the state from before or after them, never a mix.

### Decryption

- **R-9** `sourceUrl`, `title` and `description` are decrypted with the caller's `UserCipher`, opened at most once per request and only if the user has at least one item; a user with no items gets a valid file without any key being opened. The cipher isn't kept after the request (BAC-29 R-13). If any row fails to decrypt, the request fails with `500 INTERNAL` and no partial file is sent; the log line names the error type, the operation and the item ID only (BAC-41 Decision 4).

### Download

- **R-10** The `200` response has `Content-Type: application/json` (UTF-8, RFC 8259; non-ASCII characters written as UTF-8, not `\u` escapes), `Content-Disposition: attachment; filename="topictrail-export-YYYY-MM-DD.json"` with the UTC date of `exportedAt`, and `Cache-Control: private, no-store`. It is a direct `200` with the body, no redirect, so `fetch` from the dashboard can read it and save it (Decision 5). The JSON is indented by 2 spaces, so a person can read the file in a text editor.
- **R-11** The whole document is built and every item decrypted before the first byte is sent, so a failure is always a clean problem response. The finished bytes are then sent in chunks (a streamed body), so Cloud Run's 32 MiB cap on non-streamed responses doesn't apply (Decision 2). The endpoint is designed for personal archives of up to about 5 000 items with long descriptions, the size the test measures (time, size and peak memory recorded in `CHANGELOG.md`). The database connection goes back to the pool before the file is sent, so a slow download doesn't hold one.

### Isolation, errors and privacy

- **R-12** Every query filters on the `user_id` from the verified token (BAC-33 R-23). No query parameter, header or body selects whose data is exported; an unknown query parameter is ignored.
- **R-13** Errors are `application/problem+json` with the contract's codes: `401 UNAUTHENTICATED` (no or bad token), `401 ACCOUNT_DELETED` (an account deleted during the request, or whose key was destroyed before it was opened; BAC-42 R-17, 2026-11-28), `500 INTERNAL` (decryption failure, unexpected error), `503 UNAVAILABLE` (database or Cloud KMS unreachable; `problems.py` maps `psycopg.OperationalError` and, since BAC-47, `KeyServiceUnavailableError`). `429 RATE_LIMITED` stays in the contract for a gateway limit (Decision 7). The contract gets the `500` and `503` responses.
- **R-14** No URL, title, description or event value appears in a log record or error body. The service logs one line per export with counts only: `outcome=exported items=<n> events=<n> bytes=<n> ms=<n>`.

### Code

- **R-15** The route goes in `app/api/privacy_routes.py` (next to the delete routes, `PrivacyService`); the rules in `app/services/privacy_service.py` (`export_data`); SQL in `app/repo/items.py`, `app/repo/users.py`, `app/repo/consent.py`. Item decryption reuses BAC-41's helper (`search_service._open`, on `main`), moved to one shared module that browse and export both import, so the two can't drift (plan risk table).
- **R-16** Lint (`ruff`), tests (including the PostgreSQL job), the contract test and the OpenAPI lint pass in CI.

## 6. Decisions (confirmed by Habib in the spec pull request, 2026-11-24)

Each entry gives the chosen option and the rejected alternatives. All seven were confirmed as proposed.

1. **Synchronous, one request** (R-1, R-11). A personal archive is a few thousand items; BAC-43 measured deleting 5 000 items with events in under a second, and reading and decrypting them is the same order. No Cloud Storage bucket or job queue exists for exports. Rejected for now: a Cloud Tasks job writing the file to Cloud Storage and answering `202` with a signed URL later. It is the path if archives grow past the R-11 bound, and the contract can add it as a new operation without breaking this one.
2. **One JSON document, built in memory, sent in chunks** (R-10, R-11). It matches the contract's `Export` schema, opens in any JSON tool and needs no special reader, which is what Art. 20 asks for. Building it first means a decryption failure is a clean `500`, never a truncated file. Sending the bytes in chunks gets past Cloud Run's 32 MiB cap at no extra complexity. Memory is about twice the file size, a few MB for a typical archive. Rejected: NDJSON (one item per line; streams naturally, but isn't one document, needs a second format for settings and consent, and few users' tools open it); streaming items as they are decrypted (lower memory, but a failure after the first byte leaves a broken file with a `200` status); one non-streamed `Response` (simplest, but fails at 32 MiB).
3. **What's in and what's left out** (R-2, R-6). In: everything the user gave us or that describes their activity: account email and creation date, settings, consent history, items with description and events. Left out, with the reason in the contract: keys and key names (security, not information about the user), `url_hash` (a keyed hash of the URL, which is in the file in plain), `client_item_id` and upload receipts (random IDs for retry safety), chunks and embeddings (derived numbers, contract), the sign-in provider and subject (Firebase's identifier; open question 2). Rejected: dumping every column (puts key material in a file the user may email around); leaving out `archiveGeneration` (it is part of the settings the user can already read).
4. **A read-only snapshot, no settings lock** (R-8). The export writes nothing, so it doesn't need the lock that BAC-33 R-21 requires for writes, and taking it would block uploads for the whole export. `REPEATABLE READ` gives the same consistency for reads. The generation isn't raised. Rejected: taking the lock (blocks uploads while decrypting); reading without a common snapshot (parts can disagree).
5. **`200` with the file, no redirect, fixed filename** (R-10). There is no file storage to redirect to, and a redirect to another host would also break the dashboard's `fetch`. `topictrail-export-YYYY-MM-DD.json` sorts by date in a downloads folder; ASCII only, so no `filename*` encoding is needed. Rejected: `302` to a signed Cloud Storage URL (needs Decision 1's rejected job); a filename with the email (personal data in a file name).
6. **Add `formatVersion: 1` to the document** (R-2, R-5). A reader can tell layouts apart once topics and summaries arrive. A one-line, additive contract change. Rejected: no version (readers must guess from the fields present); versioning through the URL (`/v2/export`) for a file format.
7. **No rate limiter in the app** (R-13). Each export costs one KMS call and a few queries, a user exports rarely, and an in-process limiter doesn't work across Cloud Run instances. The dashboard disables the button while an export runs. `429` stays in the contract for a limit at Cloud Run or a gateway later, and the dashboard already maps it (BAC-59 R-15). Rejected: a per-user limit stored in the database (a new column and migration for a 4 h task); an in-memory limit per instance.

## 7. Open questions (answered 2026-11-24)

Answers: (1) the export finishes and sends the file; it is the user's data and the token was valid when the request started. (2) Left out of the export; the privacy text (BAC-30) says Google holds this data and how to get it. (3) Fixed in a small separate pull request, not in this issue.

1. **Should the `REPEATABLE READ` snapshot also cover BAC-42's account deletion?** If an account is deleted while an export runs, the snapshot still finishes and sends the file to the user who asked for it. That seems right (it is their data, and the token was valid at the start), but Habib may prefer the export to fail.
2. **Firebase Authentication data.** Firebase holds the sign-in provider, creation and last sign-in times for the account. They are personal data under Art. 15, but not stored by us. Proposed: say in the privacy text (BAC-30) that this data is with Google and how to get it, and leave it out of the export. Alternative: add an `authentication` object read through the Admin SDK (one more external call per export).
3. **`DeleteItemsRequest` description out of date.** While reading `openapi.yaml`: the *By date range* schema description still says "a capture at `from` ≤ t < `to` (`capturedAt`, `lastCapturedAt` or an engagement event's `occurredAt`)", the rule BAC-43 dropped on 2026-11-17. Not part of BAC-44; fix it in a small separate pull request, or in plan step 6 here if Habib prefers.
