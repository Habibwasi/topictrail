# BAC-88 – Stop storing the YouTube video ID in plain text: requirements

Builds on: BAC-33 (upload, R-11), BAC-41 (browse, R-7), BAC-44 (export), BAC-59 (backups), NFR-6 (content encrypted per user).
Companion files: `plan.md`, `validation.md`.

## 1. Goal

`content_items.platform_item_id` is a plain `text` column (migration `001`). For a YouTube item it holds the video ID, so anyone who can read the database sees which videos each user captured, although the item's address, title and description are encrypted. This was found while checking the report (BAC-69, PR #130).

The ID is already inside the encrypted address: the server normalises every YouTube watch address to `https://www.youtube.com/watch?v=<id>` (`server/app/sync/urls.py`), and the extension has sent that address with the same ID since BAC-8 (2026-11-03) and refuses a stored item whose ID and address differ (`extension/lib/captureHandler.ts`). So the server can work out the ID from the decrypted address and needs no copy of its own.

## 2. Requirements

- **R-1** The server no longer writes the video ID to the database. New uploads store `NULL` in `platform_item_id`.
- **R-2** The API contract does not change. Uploads still send `platformItemId` (required for `YOUTUBE`, BAC-33 R-11). Browse, search and export still return `platformItemId` (BAC-41 R-7, BAC-44). For a `YOUTUBE` item it is now taken from the decrypted `sourceUrl` (the `v` value of the watch address); for a `WEB` item it is `null`, even if the address is a YouTube watch address.
- **R-3** A `YOUTUBE` upload whose normalised `sourceUrl` is not a watch address with `v` equal to `platformItemId` is refused with `422 VALIDATION_FAILED`, like the other R-11 checks, and stores nothing. This keeps R-2's answer equal to what the client sent.
- **R-4** Before the stored values are removed, a read-only check goes through every item whose `platform_item_id` is not `NULL` and counts: `youtube` (all such `YOUTUBE` items), `differ` (`YOUTUBE` items whose stored ID differs from the ID in the decrypted address), `web` (`WEB` items with a stored value, which R-2 no longer returns) and `failed` (items whose address could not be decrypted). It prints only these counts, never an ID, address or user, and writes nothing.
- **R-5** If `differ` and `failed` are 0, a migration sets every `platform_item_id` to `NULL` and drops the column, and the table is then rewritten (`VACUUM FULL content_items`) so the old values are no longer in the live database files. Its down migration adds the column back, empty.
- **R-6** The removed values remain in the daily Cloud SQL backups until those expire, up to 7 days after the migration (BAC-59 R-32); point-in-time recovery is off, so no transaction logs hold them longer. The feature change log records the migration's date, from which that window ends.
- **R-7** Error messages and logs never contain the video ID or the address (NFR-6, as in `urls.py`).

## 3. Decisions

1. **Work out the ID from the address instead of encrypting a second copy.** An encrypted copy would need a new `bytea` column and a backfill that unwraps every user's key; the address already holds the ID. Rejected: encrypting `platform_item_id`.
2. **The API keeps `platformItemId`** (R-2), so the extension, the dashboard and the OpenAPI file don't change and no client has to be updated at the same time as the server.
3. **The removal is a separate, later step** (R-4, R-5). The code that stops writing and reading the column ships first; the values are removed only after the check shows nothing would be lost. Removing data in production can't be undone, so that step waits for the owner's yes, even though the same IDs stay in the encrypted addresses. If the check finds differences or failures, the values stay and the cause is investigated first.
4. **`WEB` items return `null`** (R-2). The extension never sends an ID for a web page; a `WEB` item with one could only come from another client, and keeping its value would keep a plain-text column. The `web` count in R-4 shows whether any exist.
