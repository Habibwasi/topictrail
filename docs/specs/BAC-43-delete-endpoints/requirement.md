# BAC-43 – Delete endpoints (one item, a date range, or all data): requirements

Builds on: BAC-33 (sync endpoints, `archiveGeneration`, `upload_receipts`), BAC-28 (schema), BAC-31 (token check), all merged.
Runs alongside: BAC-45 (adds `content_chunks` with a cascade, migration `003`), BAC-42 (account endpoints).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

The user can delete one item, everything captured in a date range, or all their data, through the API. A deleted item is gone with everything derived from it, and nothing queued in the extension from before the delete can bring it back.

Must never happen: one user deleting another user's items; a deleted item, event or receipt still in the database after the response says it is deleted; an upload queued before the delete storing anything afterwards; a `2xx` answer before the commit; captured content in a log line or error body.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-43 | Exactly one of `ids`, `from`+`to`, `all: true`, otherwise `422`. Unknown or other users' IDs skipped silently. `archiveGeneration` raised once per call, even if nothing matched. `all` also removes topics and summaries, keeps account, settings, consent history. Affected topics/summaries marked `isStale`; record how this hooks in until the tables exist. Response `{ deletedCount, archiveGeneration }`. Tests: range edges, isolation, generation bump, old-generation upload rejected, `upload_receipts` behaviour decided and tested. |
| `docs/design/api/openapi.yaml` | `DELETE /v1/items/{itemId}` (`deleteItem`: `204`, `401`, `404 NOT_FOUND` "doesn't exist, or belongs to another user"), `POST /v1/items/delete` (`deleteItems`: `DeleteItemsRequest` `oneOf`, `ids` 1 to 500 unique UUIDs, `from` ≤ `capturedAt` < `to`, `all: const true`; `200` with `deletedCount`, `archiveGeneration`; `401`, `422`). The *Deleting (NFR-8)* section: every deletion raises the generation by 1; deleting items cascades to events, chunks, topic memberships and summary sources. |
| Class diagram v3 | `PrivacyService.deleteItems(userId, ids, dateRange or all)`. |
| Schema (migrations `001`, `002`) | `content_items` with `captured_at` (earliest capture) and `last_captured_at` (latest); `engagement_events` and `upload_receipts` reference `(user_id, content_item_id)` with `ON DELETE CASCADE`. `users`, `user_settings`, `consent_records` cascade only from `users`. |
| BAC-33 spec | R-14 (a known receipt is accepted without a check), R-15 (`STALE_GENERATION` check), R-21 (generation changes take the `user_settings` row lock), R-23 (user ID only from the token), R-24/R-25 (problem details, no captured content in logs or errors). `users.pause_and_raise_generation` says "later deletions also raise the generation through here". |
| BAC-45 spec (branch `habib/bac-45-embeddings-job`) | Migration `003` adds `content_chunks` with `ON DELETE CASCADE` from `content_items`, and its own test of the cascade. Its R-13: a job finishing after the item was deleted stores nothing. |
| BAC-32 spec | The extension drops queued items rejected as `STALE_GENERATION` and reloads settings. |

### What the request missed

1. **"Captured in the range" is ambiguous for merged items.** Since BAC-33 R-17, one row can hold several captures of the same URL: `captured_at` is the earliest, `last_captured_at` the latest, and every capture adds engagement events with their own `occurred_at`. The contract matches on `capturedAt` only, so a video first watched on 1 October and watched again on 15 October survives "delete 14 to 16 October", together with the event that records the 15 October viewing. Matching any capture would delete it, but the dashboard lists and dates items by their first capture (BAC-41), so the user couldn't see beforehand why "14 to 16 October" removes a video dated 1 October (Decision 1).
2. **Receipts disappear with the item.** `upload_receipts` cascades from `content_items`. After a delete, a retried old `clientItemId` no longer finds its receipt (BAC-33 R-14), so it goes through the normal checks. It must then fail the generation check; otherwise the retry would bring the item back (Decision 3, R-9).
3. **Single delete and the generation.** The contract says `deleteItem` raises the generation, and `deleteItems` raises it "even if nothing matched", but `deleteItem` answers `404` when nothing matched. Whether a `404` raises it is not stated (Decision 2).
4. **Future tables could break deletion silently.** Topics, summaries and chunks are added by other issues. If one of them references `content_items` without `ON DELETE CASCADE`, deletes start failing on the foreign key, or worse, leave derived data behind if someone "fixes" it with `SET NULL`. A test over the database catalogue can enforce the rule for every future table (R-8).
5. **Deleted rows are not erased from backups.** PostgreSQL removes them from the table at commit, but they stay in WAL and in Cloud SQL backups until those expire. The report and privacy text should say so once the backup retention is set (out of scope, BAC-54).
6. **No key is needed.** Deleting never decrypts anything. The endpoints should not open the user's key at all, which also keeps them working if KMS is slow or unavailable (R-12).

## 3. In scope

- `DELETE /v1/items/{itemId}` and `POST /v1/items/delete`, as in `openapi.yaml` (with the contract changes from the decisions).
- `PrivacyService.delete_items` with the generation bump under the `user_settings` lock.
- A hook for marking topics and summaries stale, a no-op until BAC-57 and BAC-58 add those tables.
- A catalogue test: every foreign key to `content_items` cascades.
- Unit tests for the request model, PostgreSQL integration and contract tests.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| `DELETE /v1/account`, key destruction | BAC-42 |
| `content_chunks` and its cascade, the embedding job racing a delete | BAC-45 (R-2, R-13) |
| `topics`, `topic_memberships`, `summaries`, `summary_sources`, rebuilding stale ones | BAC-57, BAC-58; they fill in the hook from R-10 |
| Delete buttons and confirmation dialogs in the dashboard | BAC-59 |
| Erasure from WAL and backups; backup retention in the privacy text | BAC-54 (deploy), then the privacy text |
| Rate limiting | Later, at Cloud Run or gateway level (as in BAC-33) |
| Browse endpoints `GET /v1/items`, `GET /v1/items/{itemId}` | BAC-41 |

## 5. Requirements

### Request

- **R-1** `POST /v1/items/delete` accepts exactly one of: `{ ids }` with 1 to 500 unique UUIDs; `{ from, to }` with two RFC 3339 date-times that include an offset and `from` < `to`; `{ all: true }`. Anything else (none or several shapes, unknown fields, `all: false`, duplicate IDs, a naive date-time, `from` ≥ `to`) is `422 VALIDATION_FAILED` and deletes nothing. As in BAC-33 R-24, the error body never repeats the rejected value.
- **R-2** `DELETE /v1/items/{itemId}` with an `itemId` that isn't a UUID is `422 VALIDATION_FAILED`.

### What gets deleted

- **R-3** `ids`: deletes the caller's items with those IDs (the server `id`, not the `clientItemId`). IDs that don't exist or belong to someone else are skipped silently. `deletedCount` is the number of items deleted.
- **R-4** `from`/`to` (Decision 1): deletes the caller's items whose first capture (`captured_at`, the `capturedAt` the dashboard shows) falls in `[from, to)`, as `openapi.yaml` says. `from` is inclusive, `to` exclusive. Later captures and engagement events don't count; an item is always deleted whole, with all its events. BAC-41's list filter uses the same rule, so a range lists exactly what deleting it removes.
- **R-5** `all: true`: deletes every item of the caller, and (once they exist) every topic and summary. The `users` row, `user_settings` (apart from the generation) and all `consent_records` stay.
- **R-6** `DELETE /v1/items/{itemId}`: deletes that item of the caller and answers `204`. If it doesn't exist or belongs to someone else, `404 NOT_FOUND`, the same answer for both cases.
- **R-7** Deleting an item removes, in the same transaction, its engagement events, its upload receipts, and everything else that references it (chunks from BAC-45, topic memberships and summary sources later), through the foreign-key cascade.
- **R-8** Every foreign key in the schema that references `content_items` is `ON DELETE CASCADE`. A test reads the PostgreSQL catalogue after all migrations and fails otherwise, so tables added later are covered too.

### Generation and consistency

- **R-9** Each call runs in one transaction that first locks the caller's `user_settings` row (BAC-33 R-21), deletes, and raises `archiveGeneration` by exactly 1. `POST /v1/items/delete` raises it even when nothing matched; `DELETE /v1/items/{itemId}` raises it only when it deleted the item (Decision 2). As a result, any upload carrying the old generation is rejected as `STALE_GENERATION` afterwards, including a retry of a `clientItemId` that was accepted before the delete (its receipt is gone, Decision 3). A deleted item can't come back from the extension's queue.
- **R-10** In the same transaction the service calls a stale hook with the affected item IDs (or "all"). Until BAC-57 and BAC-58 add topics and summaries it does nothing; the function, its contract and a test of the call are in place so those issues only fill it in.
- **R-11** `trackingPaused` and consent are not changed by a delete. `updatedAt` of the settings is set, since the generation changed.
- **R-12** The response is sent only after the commit. `POST /v1/items/delete` answers `200 { deletedCount, archiveGeneration }` with the new generation. No endpoint here opens the user's key or decrypts anything.
- **R-13** An upload and a delete for the same user can't interleave: the upload either commits first (and its items are deleted if they match) or runs after the delete (and is rejected as `STALE_GENERATION`).

### Isolation, errors and privacy

- **R-14** Every query filters on the `user_id` from the verified token (BAC-33 R-23). A user can't delete, or learn whether there exists, another user's item.
- **R-15** Errors are `application/problem+json` with the contract's codes (`UNAUTHENTICATED`, `NOT_FOUND`, `VALIDATION_FAILED`, `INTERNAL`). No captured field appears in a log record or error body (nothing is decrypted, so this holds by construction; a log test checks it).

### Code

- **R-16** Routes in their own module `app/api/privacy_routes.py`; rules in `app/services/privacy_service.py`; SQL in `app/repo/items.py` and `app/repo/users.py`. The stale hook lives in `app/services/derived.py`.
- **R-17** Lint (`ruff`), tests and the contract test pass in CI, including the PostgreSQL job.

## 6. Decisions (agreed 2026-11-15)

Agreed by Habib; Samuel reviews in the spec pull request.

1. **Date range = first capture only** (R-4; changed on 2026-11-17, first agreed as "any capture", see `CHANGELOG.md`). An item is deleted if its `capturedAt` falls in `[from, to)`, as the contract already says. The dashboard shows that date on every item and BAC-41 filters the list by it, so the user can see exactly what a range delete removes. Accepted drawback: items first captured before the range stay, together with their engagement events recorded inside it ("clear this week" keeps this week's re-watch of an older video); the user removes those by deleting the item. Rejected: any capture in the range (first, last or an engagement event), agreed on 2026-11-15: more thorough, but it deletes items whose shown date is outside the range, so the user can't see why.
2. **A `404` doesn't raise the generation** (R-9): nothing was deleted, so there is no reason to invalidate the extension's queue. The contract line for `deleteItem` becomes "Raises `archiveGeneration` when it deletes". Rejected: raise on every call, like `deleteItems`.
3. **Receipts are deleted with the item** (R-7, R-9), and the generation check is what stops a retried `clientItemId` from bringing it back. A receipt holds only a random ID, but keeping it would leave rows behind for a deleted item. Rejected: keep receipts as tombstones, so a retry is answered "accepted" without storing anything.
