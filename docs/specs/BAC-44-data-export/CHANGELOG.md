# BAC-44 – Data export: change log

## 2026-11-28 — R-13: `ACCOUNT_DELETED` for a deleted account

**Who:** Samuel.

**Why:** BAC-42 R-17 (PR #99 and #100) gives every `account_gone()` refusal the code `ACCOUNT_DELETED`. PR #69 merged at the same time with two tests that still expected `UNAUTHENTICATED`, so `main`'s server tests failed.

**What changed:** `requirement.md` R-13 lists `401 ACCOUNT_DELETED`. `server/tests/test_export_pg.py`: an account deleted before the snapshot and a key destroyed before it is opened now expect `ACCOUNT_DELETED`. No server code changed.

**Backup:** Git history.

## 2026-11-28 — Code: fourth review of PR #69 (one item builder, account rules, tests)

**Who:** Habib.

**Why:** Second look at the third-review fixes: the export still had its own user dependency and its own item JSON, the new outage test would have passed without the fix and missed the export's own KMS call, the round-trip test still checked 6-decimal rounding, and old wording remained in both specs.

**What changed:**
- `accounts.signed_in_user` holds the account rules; `current_user` and `current_user_until_return` both call it. The export can't depend on `current_user`, whose request-scoped connection would stay open during the download, so overrides of `current_user` still don't reach the export (said in `plan.md`).
- `json_shapes.content_item_json` builds `ContentItem` for browse, search and the export; `search_service.BrowsedItem` is now `item_crypto.PlainItem` (`scripts/eval_search.py` and `bench_search.py` read `hit.item.id`). The export file's key order is unchanged.
- Tests: a KMS outage while the export opens the key is `503 UNAVAILABLE` and names no key; `signed_in_user` reaches both `/v1/settings` and `/v1/export`; a stored 1234.56 reads `1234.56` in the export and browse, and the round-trip test compares with `json_shapes.real`.
- Found while writing the float4 test: psycopg's text protocol already sends PostgreSQL's shortest decimal, so the old 6-decimal rounding gave the same output today. `real()` keeps it right for a binary read or a float8 cast.
- `plan.md` step 1, step 4 and the drift risk row; `requirement.md` "Builds on" row; BAC-41 `requirement.md` R-12 and its row, `plan.md` and change log.

**Backup:** Git history.

## 2026-11-28 — Code: third review of PR #69 (rounding, plan, user dependency)

**Who:** Habib.

**Why:** Review of PR #69: browse and export rounded `engagementScore` by different rules, `plan.md` still described the old R-7 and R-11, and the export resolved its user by calling `current_user()` as a plain function, so overrides of it and anything later added to its signature did not reach `/v1/export`.

**What changed:**
- `browse_routes.item_json` uses `json_shapes.real` for `engagementScore` (BAC-41 R-12 updated, note in its change log).
- `accounts.current_user_until_return` replaces `privacy_routes._export_user`: next to `current_user`, the same `get_or_create_user` call, with a function-scoped connection. New test: a key service outage on `/v1/export` is `503 UNAVAILABLE`.
- `plan.md` steps 1, 3 and 4: `json_shapes` and `real` (R-7), the key opened inside the snapshot and `KeyDestroyedError` as `401`, and the function-scoped user and connection (R-11).

**Backup:** Git history.

## 2026-11-27 — Code: second review of PR #69 (deletion during an export, size, connection)

**Who:** Samuel, after Habib's review of PR #69.

**Why:** Three points from the review: a deleted account answered `500`, a deletion could destroy the key between the snapshot and the decryption although the export is meant to finish (open question 1), and the contract said 10 000 items where only 5 000 were measured. Four smaller points: the connection was held while the file downloaded, float4 noise on large values, the change log order and the event count.

**What changed:**
- `get_profile` raises `account_gone()` (`401`, BAC-42 R-10) when the row is gone.
- The key is opened inside the `REPEATABLE READ` snapshot, right after the reads and still only if there are items (R-9). A deletion that reaches step (b) while the file is decrypted and encoded no longer stops the export. One that destroys the key earlier (before the snapshot or during its reads) answers the same `401`, never a `500`. Only `KeyDestroyedError` is mapped; an unknown key stays a `500`, since it is not a sign of a deletion.
- R-11 and `openapi.yaml` now say about 5 000 items with long descriptions, the size measured (43 MiB file, about 300 MiB of server memory). Today's run: 5 000 items, 10 000 events, 43.0 MiB in 1.20 s.
- The export route takes its connection with `Depends(get_conn, scope="function")`, so it goes back to the pool when the route returns, before the first byte is sent. Tried on FastAPI 0.165: with the default scope, the connection was returned only after the last chunk. Its user lookup uses the same connection.
- R-7: `real` values are written as the shortest decimal that is the same float4 (`json_shapes.real`), so `1234.56` and not `1234.560059`; `/v1/settings` uses it too.
- The `events=` log value and `ExportResult.event_count` count the events of the items in the file.
- New tests: an account deleted before the snapshot is `401`; a key destroyed before it is opened is `401`; the connection is returned before the first chunk; float4 values at several sizes.

**Backup:** Git history.

## 2026-11-24 — BAC-44: manual checks on the local stack

**Who:** Samuel.

**Why:** `validation.md` §3 and the definition of done: manual checks recorded here.

**What changed:** Run on the local Docker stack (this branch merged with `main` and #68), with real Google sign-in on the dashboard (adjabeng.sam test account), real Firebase token verification and synthetic data. Three items (two videos, one article, titles with marker strings) were uploaded through `POST /v1/sync/items` in place of extension captures, because the extension wasn't signed in yet.
- M1: passes. `200`, `Content-Disposition: attachment; filename="topictrail-export-2026-11-24.json"`, `Cache-Control: private, no-store`. A second run included two real extension captures (a YouTube video watched to the end and a Wikipedia article read for 39 s and scrolled to about 32 %), uploaded by the extension's development build with a test token (BAC-32 R-20).
- M2: passes. The file parses, is indented, and the three titles and the article URL are readable. Top-level keys: `formatVersion`, `exportedAt`, `user`, `settings`, `consentRecords`, `items`, `topics`, `summaries`.
- M3: passes. No match for `wrapped|kms|urlHash|url_hash|clientItemId|embedding|oauth`.
- M4: passes. A second Google account (gigwebs) signed in on the dashboard: its list started empty, its export held only its own marker item, and none of the first account's titles, URLs or email appeared; semantic search returned only its own item. In the other direction, the first account's export (5 items) and search held nothing of the second account's.
- M5: passes. `archiveGeneration` and `updatedAt` are unchanged by the export.
- M6: passes, with consent withdrawn through `DELETE /v1/consent` rather than the extension. `200`, same three items, one consent record with `revokedAt` set.
- M7: passes. `401 application/problem+json`.
- M8: passes. Saved through a Blob, an object URL and `<a download>` in the dashboard page as `topictrail-export-2026-11-24.json` (3 765 bytes).
- M9: passes. One `outcome=exported items=3 events=3 bytes=… ms=…` line per export; no title, description or URL in the API log.

**Backup:** Git history.

## 2026-11-24 — Code: PR #69 review fixes (one decryption helper, peak memory)

**Who:** Samuel, after Habib's review of PR #69.

**Why:** BAC-41 merged with its own copy of the item decryption (`search_service._open`), so the `item_crypto.py` docstring ("one shared helper") and the 2026-11-23 entry below ("BAC-41 isn't on `main` yet") were no longer true. Habib also asked for the peak memory of the R-11 measurement.

**What changed:**
- `server/app/services/search_service.py`: `_open` decrypts through `item_crypto.open_item` and maps the result to `BrowsedItem`, so browse, search and export bind `(user, content_items, row id, field)` in one place (R-15). A failed field still answers `500` with only the item ID logged. Its local `TABLE` constant is gone.
- **Peak memory** (`/usr/bin/time -l`, same machine as below, PostgreSQL 16 in Docker): `test_large_archive_export` peaks at 414 MiB resident (433 864 704 bytes), against 114 MiB for a one-item export in the same file, so about 300 MiB for the 5 000-item worst case. That is an upper bound: the same process also builds the 5 000-item fixture and the test client reads the whole 43 MiB response. With 2 GiB per instance and about 1 GiB for the loaded model, about three worst-case exports fit on one instance at once.

**Checks:** `ruff check` clean; `pytest` against PostgreSQL 16 (timezone UTC): 555 passed, 11 skipped.

**Not done yet:** the manual checks M1 to M9.

**Backup:** Git history.

---

## 2026-11-24 — Spec review: decisions confirmed, stale references updated

**Who:** Habib, reviewing PR #62.

**Why:** The spec is agreed before the code (PR #69). Since it was written, BAC-41 and BAC-47 have merged, so a few statements about what is "not on `main` yet" were out of date.

**What changed:** `requirement.md`: all seven decisions confirmed as proposed; the three open questions answered (the export finishes if the account is deleted meanwhile; Firebase sign-in data stays out of the export and goes in the BAC-30 privacy text; the stale `DeleteItemsRequest` wording is fixed in a separate pull request); BAC-41 and BAC-47 moved to "Builds on"; R-13 says a Cloud KMS outage is already `503`; R-15 reuses BAC-41's helper from `main` through one shared module. `plan.md`: steps 1–3 and the risk table updated the same way. `validation.md`: the "decisions confirmed" item ticked.

---

## 2026-11-23 — Code: merged `main` after BAC-41 (#57)

**Who:** Samuel.

**Why:** With BAC-41 on `main`, its `browse_routes.py` imported `rfc3339` from `routes.py`, which this branch moved to `json_shapes.py`, so the server failed to import. Both branches also added functions at the same place in `repo/items.py`.

**What changed:** `server/app/api/browse_routes.py` imports `rfc3339` from `json_shapes`. `server/app/repo/items.py` keeps BAC-41's `list_page`/`find_one` and this branch's `all_items`/`all_events`, with one `ItemRow`.

**Backup:** Git history.

---

## 2026-11-23 — Code: `GET /v1/export`

**Who:** Samuel; Habib reviews in the pull request, stacked on the spec pull request #62.

**Why:** BAC-44 implementation, built from this folder's `requirement.md`, `plan.md` and `validation.md` (plan steps 1 to 6; step 7, the manual checks, is still open).

**What changed:**
- `server/app/api/export_json.py` (new): the export document from rows, pure functions: `formatVersion: 1`, `topics`/`summaries` empty, unstored optional event fields left out, `real` values rounded to 6 decimals, times in UTC with `Z`, `filename()` with the UTC date, `encode()` as UTF-8 indented by 2 (R-2, R-4 to R-7, R-10).
- `server/app/services/item_crypto.py` (new): `open_item`, the shared decryption of an item's `source_url`, `title` and `description`. BAC-41 isn't on `main` yet, so this is the one shared helper the plan's risk table asks for; BAC-41 rebases onto it (R-15).
- `server/app/services/privacy_service.py`: `export_data` reads profile, settings, consent records, items and events in one `REPEATABLE READ, READ ONLY` transaction without the settings lock, opens the cipher once and only if there are items, fails with `500 INTERNAL` on a row that doesn't decrypt (the log names only the item ID), and logs `outcome=exported items= events= bytes= ms=` (R-8, R-9, R-13, R-14).
- `server/app/api/privacy_routes.py`: `GET /v1/export`, a `StreamingResponse` over the finished bytes in 1 MiB chunks with `Content-Disposition` and `Cache-Control: private, no-store`; no query parameters (R-1, R-10 to R-12).
- `server/app/repo/`: `users.get_profile`, `consent.all_records`, `items.all_items` and `items.all_events`, all filtered on the token's user ID and none reading `url_hash`, `client_item_id` or key columns (R-6, R-12).
- `server/app/api/json_shapes.py` (new): `rfc3339`, `settings_json` and `consent_json` moved out of `routes.py` unchanged. The plan said to import them from `routes.py`, but the service imports the export module, and importing `routes.py` from there makes an import cycle (routes → privacy_service → export_json → routes).
- `docs/design/api/openapi.yaml`, `exportData` and `Export` (plan step 6): the description says what the snapshot guarantees and what is left out and why; `200` declares `Content-Disposition` and `Cache-Control`; new `500` and `503` responses; `Export` requires `formatVersion` (`const: 1`); `consentRecords` and `items` state their order.
- Tests: `tests/test_export_json.py` (new, 8 tests), `tests/test_export_pg.py` (new, 20 tests), `tests/test_api_contract.py` (`formatVersion`, `description: null`, the `exportData` responses and headers). `server/README.md` lists the endpoint.

**Checks:** `ruff check` and `ruff format --check` clean. `pytest` against PostgreSQL 14 (`bac28_test`, timezone UTC as in CI): 244 passed; without the database 169 passed, 75 skipped. Redocly lint of `openapi.yaml`: valid. Mutation check: with `READ COMMITTED` instead of `REPEATABLE READ` the snapshot test fails, as it should.

**R-11 measurement** (`test_large_archive_export`): 5 000 items at the size limits (2 048-character URL, 1 000-character title, 5 000-character description) with 2 events each: 45 041 304 bytes (43.0 MiB) in 1.17 s, on a MacBook (Apple silicon, Python 3.12 under Rosetta, local PostgreSQL 14). A worst-case archive of 5 000 items is past Cloud Run's 32 MiB cap, so the chunked body is needed; a typical item (short title, no long description) is a fraction of that size.

**Not done yet:** the manual checks M1 to M9 (Docker Compose with the extension), and Habib's confirmation of the decisions.

## 2026-11-23 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** GDPR Art. 15 and 20 need a way for the user to get all their data as a readable, machine-readable file, and the dashboard's "Export my data" button (BAC-59 R-14) is disabled until this endpoint exists. Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-16; 7 decisions to confirm: synchronous export, one JSON document built in memory and sent in chunks, what is included and left out, a read-only snapshot without the settings lock, `200` with a fixed filename and no redirect, a `formatVersion` field, no rate limiter in the app; 3 open questions), `plan.md` (7 steps, 4 h, with the `openapi.yaml` changes: `500`/`503` responses, `Content-Disposition` header, `formatVersion`, the list of what is left out), `validation.md` (document unit tests, PostgreSQL integration and contract tests, manual checks M1 to M9).
