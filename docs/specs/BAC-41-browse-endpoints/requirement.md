# BAC-41 – Browse endpoints (list items, get one item): requirements

Builds on: BAC-33 (sync endpoints, `content_items`), BAC-29 (encryption module, `UserCipher`), BAC-31 (token check), merged. BAC-47 (Cloud KMS backend), BAC-43 (delete endpoints) and BAC-54 (`no-store` on `/v1`), open pull requests.
Unblocks: BAC-27 (dashboard item list), BAC-34 (end-of-sprint demo), BAC-55 (keyword search adds `q` to the same endpoint).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

The signed-in user sees the items they captured in the dashboard: newest first, a page at a time, optionally narrowed to a date range or a content type, and can open one item with its description. This is the last missing link in *video → encrypted DB → dashboard*: the deployed dashboard already calls `GET /v1/items?limit=50` and gets a `404`.

Must never happen: one user seeing another user's item, or learning that it exists; captured content (URL, title, description) in a log line or an error body; a page silently skipping or repeating items when nothing changed between requests; search text accepted and answered as if it had been searched.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-41 | `GET /v1/items` without `q`: newest first by `capturedAt`, cursor pagination, filters `from`/`to` (half-open `[from, to)`) and `contentType`. `GET /v1/items/{itemId}`: `404` for unknown IDs and for other users' IDs. Decrypt `sourceUrl`, `title`, `description` with one `UserCipher` per request (BAC-29 R-13). `q`, `mode`, `topicId`: `422` or ignored, "as agreed in the spec". Tests: stable pagination, date filter edges, isolation, error bodies without captured content. Dashboard lists real items against the local Docker stack. |
| `docs/design/api/openapi.yaml` | `searchItems` (`GET /v1/items`): `q`, `mode`, `from` ("captured at or after"), `to` ("captured before"), `contentType`, `topicId`, `limit` (1 to 100, default 25), `cursor` (opaque); `200 ItemPage`, `401`, `422`. `getItem` (`GET /v1/items/{itemId}`): `200 ContentItem`, `401`, `404`. `ContentItem`: `description` "only in `GET /v1/items/{itemId}` and the export; left out of lists"; `topicIds` optional. `ItemPage`: `score` and `matchedChunk` only with `q`; `nextCursor` `null` on the last page. Top rules: user from the token only, other users' IDs are `404`, RFC 3339 UTC times, problem+json errors, no captured content in logs. |
| Class diagram v3 | `SearchService.search(userId, text, dateRange): ContentItem[]`; `WebApp` calls it. No separate "get one item" method. |
| Schema (migration `001`, `002`) | `content_items`: `source_url`, `title`, `description` are encrypted `bytea`; `platform`, `platform_item_id`, `content_type`, `engagement_score` (`real`), `captured_at` (earliest capture), `last_captured_at` (latest) are plain. Only unique indexes on `(user_id, id)`, `(user_id, client_item_id)`, `(user_id, url_hash)`; nothing on `captured_at`. |
| BAC-29 spec / `app/crypto/cipher.py` | Associated data binds each ciphertext to `(user, table, row id, field)`; a wrong row or user fails with `DecryptionError`. One `UserCipher` per request, dropped afterwards (R-13). |
| BAC-33 spec / `app/repo/items.py` | R-17: a later capture of the same URL keeps the earliest `captured_at` and the higher score, so `captured_at` can move *earlier* when an offline capture arrives late. R-23 (user ID only from the token), R-24/R-25 (problem details, no captured content). `routes.py` `rfc3339()` and the `real` rounding in `settings_json` (since BAC-44 both in `app/api/json_shapes.py`: `rfc3339()` and `real()`). |
| BAC-43 spec, Decision 1 (open PR #49) | As first agreed, delete by date range removed items with **any** capture in `[from, to)`. Changed on 2026-11-17 by this spec's Decision 1: first capture only, as in the contract. |
| BAC-54 | `Cache-Control: private, no-store` on every `/v1` response (`app/no_store.py`), and the Hosting rewrite of `/v1/**` to Cloud Run. |
| `dashboard/src/items.ts` | Calls `GET /v1/items?limit=50` and needs `id`, `title`, `platform`, `sourceUrl`, `capturedAt` on each item. No paging yet. |

### What the request missed

1. **The date filter and the date delete disagreed.** BAC-43 (open PR #49) deleted a range by *any* capture in it; the contract filters the list by `capturedAt` only. A video first watched on 1 October and watched again on 15 October was deleted by "delete 14–16 October" but not shown by "show 14–16 October". Matching any capture in the list instead would show that video under 14–16 October dated 1 October, so the user couldn't see why it is there either. Both now use the first capture, the date the list shows (Decision 1).
2. **`captured_at` can change after the item is listed.** BAC-33 R-17 moves it earlier when a late offline capture of the same URL arrives. With a keyset cursor that moved item can be skipped or shown twice across pages. Rare and harmless, but "stable" must be defined as "stable when nothing is uploaded or deleted between pages" (R-6).
3. **Nothing indexes `captured_at`.** Listing newest first would sort all of the user's rows on every page. A migration adds `(user_id, captured_at DESC, id DESC)` (R-17).
4. **Ignoring `q` would lie.** If `q` were ignored, `?q=python` would return the newest items as if they matched. Rejecting it is honest until BAC-55 (Decision 3).
5. **Topics don't exist yet.** `topicIds` and the `topicId` filter refer to tables BAC-57 adds (Decision 3, Decision 5).
6. **One broken row must not be invisible.** A row that fails decryption means a bug or a key mix-up. The answer must say so without the ciphertext or plaintext ending up anywhere (Decision 4, R-14).
7. **An empty page needs no key.** Opening the cipher unwraps the user's key through Cloud KMS; a user with no items (or a page past the end) shouldn't pay that call (R-11).
8. **Migration numbers collide.** `003` is used by both BAC-42 (`003_account_deletion`) and BAC-45 (`003_content_chunks`) on open branches. This spec's index takes the next free number when the code is merged (plan risk table).
9. **The contract lacks `422` on `getItem`.** R-10 answers a path that isn't a UUID with `422`, and FastAPI does so anyway, but `openapi.yaml` lists only `200`, `401` and `404` for `getItem`. The code pull request adds `422` there (R-19).
10. **Extreme dates can crash the request.** An offset date-time such as `9999-12-31T23:00:00-12:00` is valid RFC 3339 but overflows when converted to UTC (or when psycopg sends it), which would answer `500` instead of `422`. `from` and `to` get bounds (R-4).

## 3. In scope

- `GET /v1/items` without `q`: list, newest first, cursor pagination, `from`/`to` and `contentType` filters.
- `GET /v1/items/{itemId}`: one item with its description.
- Decrypting `sourceUrl`, `title`, `description` with one `UserCipher` per request.
- A migration with the index for the list order.
- The contract notes for `q`/`topicId` until search and topics land (Decision 3). The date filter keeps the contract's rule (Decision 1).
- Dashboard check against the local Docker stack (the dashboard code already exists).

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Keyword search (`q`, `mode=KEYWORD`), `score` | BAC-55 |
| Semantic and hybrid search, `matchedChunk` | Semantic search issue after BAC-45 |
| Topics: `topicIds` on items, `topicId` filter | BAC-57 |
| Paging ("load more") in the dashboard | Dashboard follow-up after BAC-27; the dashboard shows the first 50 for now |
| An item detail view in the dashboard | Dashboard follow-up |
| Engagement events in the item response | Export (`ExportBundle`); the contract's `ContentItem` has none |
| Deletion | BAC-43 |

## 5. Requirements

### List (`GET /v1/items`)

- **R-1** Without `q`, answers `200` with an `ItemPage` of the caller's items, ordered by `capturedAt` descending and then `id` descending (a fixed tie-break, so items captured in the same microsecond keep one order).
- **R-2** `limit` is 1 to 100, default 25; anything else is `422 VALIDATION_FAILED`. A page holds at most `limit` items.
- **R-3** `nextCursor` is set when more items follow and `null` on the last page. It is opaque to clients: the server encodes the last item's `(captured_at, id)` with a version prefix. A cursor the server can't decode is `422 VALIDATION_FAILED`.
- **R-4** `from` and `to` are RFC 3339 date-times with an offset; a date-time without one, or `from` ≥ `to`, is `422`. Each, converted to UTC, must lie in `[1970-01-01T00:00:00Z, 9999-01-01T00:00:00Z]`; a value outside that range, or one that can't be converted to UTC, is `422` at `query.from` / `query.to` with a fixed message that doesn't repeat the value. Either may be given alone. The range is half-open: `from` inclusive, `to` exclusive. Only the first capture is matched (Decision 1): an item is in the range if its `capturedAt`, the date the list shows and sorts by, falls in `[from, to)`. BAC-43's date-range delete uses the same rule, so a range lists exactly the items that deleting it removes.
- **R-5** `contentType` (`VIDEO` or `ARTICLE`) keeps only items of that type; any other value is `422`.
- **R-6** Paging is stable: if nothing is uploaded or deleted between requests, following `nextCursor` with the same filters returns every matching item exactly once, in the R-1 order. Items uploaded meanwhile appear on the first page of a new listing, not in the middle of an old one.
- **R-7** List items carry `id`, `platform`, `platformItemId`, `sourceUrl`, `title`, `contentType`, `engagementScore`, `capturedAt`, `lastCapturedAt`. They leave out `description` (contract), `score` and `matchedChunk` (no `q`), and `topicIds` (Decision 5).
- **R-8** `q` and `topicId` are rejected with `422 VALIDATION_FAILED` and a fixed message ("Search is not available yet" / "Topics are not available yet") until BAC-55 and BAC-57 (Decision 3). The message never repeats the value. `mode` is validated as the contract's enum and otherwise has no effect without `q`. (For `q`, replaced by BAC-56 R-2: `q` with `mode=SEMANTIC` searches; `KEYWORD`, `HYBRID` and a missing `mode` answer `422` until BAC-55. Since BAC-55 R-11 all three modes search.)

### One item (`GET /v1/items/{itemId}`)

- **R-9** Answers `200` with the caller's item: the R-7 fields plus `description` (`null` if none was captured).
- **R-10** An ID that doesn't exist or belongs to another user is `404 NOT_FOUND`, with the same body and the same work done before answering (no key is opened in either case), so the two can't be told apart. A path that isn't a UUID is `422`.

### Decryption and output

- **R-11** `sourceUrl`, `title` and `description` are decrypted with the caller's `UserCipher`, opened at most once per request and only if there is at least one row to decrypt. It isn't kept after the request (BAC-29 R-13).
- **R-12** Times are RFC 3339 in UTC with a `Z` (`json_shapes.rfc3339()`, moved from `routes.py` by BAC-44). `engagementScore` is written as the shortest decimal that is the same `real` value (`json_shapes.real()`), as for settings and the export. *Changed 2026-11-28 by BAC-44 R-7; it was rounded to 6 decimals.*
- **R-13** Every response is `Cache-Control: private, no-store` (BAC-54, already on all `/v1` routes; a test here confirms it for both endpoints).
- **R-14** If any row on the page fails to decrypt, the request fails with `500 INTERNAL` (Decision 4). The log line names the error type, the route and the item ID, never ciphertext or plaintext.

### Isolation and errors

- **R-15** Every query filters on the `user_id` from the verified token (BAC-33 R-23); the cursor carries no user ID, and a cursor from another user's listing only positions the caller within their own items.
- **R-16** Errors are `application/problem+json` with the contract's codes (`UNAUTHENTICATED`, `NOT_FOUND`, `VALIDATION_FAILED`, `INTERNAL`, `UNAVAILABLE` when Cloud KMS can't be reached). No URL, title, description or search text appears in a log record or an error body.

### Database and code

- **R-17** A migration adds the index `content_items (user_id, captured_at DESC, id DESC)`, with a down migration that drops it.
- **R-18** Routes in a new module `app/api/browse_routes.py` (so BAC-55 can extend it without touching sync or delete routes); query rules in `app/services/search_service.py` (`SearchService` in the class diagram); SQL in `app/repo/items.py`; the cursor in its own small module `app/browse_cursor.py`.
- **R-19** `openapi.yaml` matches the endpoints after Decision 3, including `422` on `getItem` (R-10); CI's OpenAPI lint passes.
- **R-20** Lint (`ruff`), tests (including the PostgreSQL job) and the dashboard build pass in CI.

## 6. Decisions (agreed 2026-11-17)

Agreed by Habib; Samuel reviews in the spec pull request. Each entry gives the agreed choice and the rejected alternative.

1. **Date filter = first capture only, in the list and in BAC-43's range delete** (R-4; changed on 2026-11-17, see `CHANGELOG.md`). An item is in `[from, to)` if its `capturedAt` is, as the contract already says. The user sees that date on every item, so what a range shows, and what deleting that range removes, is always visible. Accepted drawback: deleting a range keeps items first captured before it, together with the engagement events recorded inside it ("delete this week" keeps this week's re-watch of an older video). The user removes those by deleting the item itself. BAC-43's Decision 1 is changed to match, in its own pull requests. Rejected: (a) any capture (first, last or an engagement event), first agreed: the delete is more thorough, but an item shows a date outside the range it was listed under, so the user can't see why it matched; (b) any capture, ordered and shown by `lastCapturedAt`: the shown date usually explains the match, but an item jumps to the top on every re-capture, and a match through an engagement event still shows no date in the range.
2. **Order by `capturedAt` (first capture)**, as the contract says (R-1). `captured_at` rarely changes (only by a late offline capture), so cursors stay stable. Rejected: order by `lastCapturedAt` ("most recently engaged first"), which feels more natural for re-watched items but moves an item to the top on every re-capture and needs a contract change.
3. **`q` and `topicId` → `422` until their issues land** (R-8). The contract lists `422` for this endpoint already; the descriptions of `q` and `topicId` get "not available yet (BAC-55 / BAC-57)" notes that those issues remove. Rejected: ignore them, which returns unfiltered items that look like search results.
4. **A row that fails to decrypt fails the whole request with `500`** (R-14). It can only happen through a bug or a key mix-up, and during user testing we want to see it at once. Rejected: skip the row and log it, which keeps the list usable but hides data loss.
5. **Leave `topicIds` out of items until BAC-57** (R-7). It is optional in the contract; leaving it out says "unknown", where `[]` would claim "in no topic". Rejected: always send `[]`.
6. **The cursor is encoded, not signed** (R-3). It holds only a time and an item ID from the caller's own list, the query still filters by the token's user, so tampering with it can only move the caller around in their own items. Rejected: HMAC-sign it with a server key, which adds a secret to manage for no gain in isolation.
