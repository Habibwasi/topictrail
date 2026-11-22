# BAC-43 – Delete endpoints: change log

## 2026-11-17 — Code and documents follow the changed Decision 1

**Who:** Habib (with Claude Code). Samuel is told in PR #50, since the PRD, the NFR document and the FR/NFR spreadsheet can't be merged.

**Why:** Decision 1 now matches a date range on the first capture only (entry below), so the query, the tests and every document that stated "any capture" had to change with it.

**What changed:**
- `server/app/repo/items.py` `delete_by_range`: only `captured_at` in `[from, to)`; the `last_captured_at` test and the `EXISTS` over `engagement_events` are gone.
- `server/tests/test_delete_pg.py`: the re-watched item (1 and 15 October) survives "14 to 16 October" with both its events, and "1 October" deletes it with both; the item with only an event in the range is not deleted.
- `openapi.yaml` (the *Deleting* section and `deleteItems`) and the schema diagram note: a range deletes the items whose `capturedAt` falls in it, the same items `GET /v1/items` lists for it.
- PRD, NFR document and FR/NFR spreadsheet: the three files are back to their version before 2026-11-15 (commit `78e2414^`, the same as `main`), and the NFR-8 sentence now says "the items whose **first** capture time falls in it". Only that text changed, inside its existing run; each file had the sentence exactly once.

**Checks:** `ruff check` and `ruff format --check` clean. `pytest` against PostgreSQL 16 (Docker, `bac28_test`): 213 passed, 2 failed. The 2 failures are `test_crypto_kek.py` file-permission tests that fail the same way on unchanged code on Windows; CI runs them on Linux. Redocly lint of `openapi.yaml`: valid. Manual checks M1 to M5 don't exercise the changed rule (M4 is the `422` for a reversed range), so they stand.

## 2026-11-17 — Decision 1 changed: a date range matches the first capture only

**Who:** Habib decided while writing BAC-41 (with Claude Code); Samuel reviews in PR #49.

**Why:** The dashboard lists and dates items by their first capture (BAC-41). With "any capture", deleting "14 to 16 October" also removed a video dated 1 October that was re-watched on 15 October, and the user couldn't see that beforehand. BAC-41's list filter and this delete now use the same rule, the date the user sees.

**What changed:** Decision 1 and R-4: a range deletes the items whose `capturedAt` falls in `[from, to)`, as `openapi.yaml` says. Accepted drawback: older items' engagement events inside the range stay until the item is deleted. Plan: no `EXISTS` over `engagement_events` (its risk row removed); the contract and NFR-8 keep the first-capture wording. Validation: the re-watched item and the event-only item are now not deleted.

## 2026-11-17 — Manual checks M1 to M5 (validation.md §3)

**Who:** Habib (with Claude Code).

**Setup:** Docker Compose on Habib's Windows laptop (Docker Desktop, PostgreSQL 14), migrations applied. Compose passes no Firebase settings to the API, so a local override (not committed) set `FIREBASE_PROJECT_ID=topictrail` and mounted the gcloud application-default credentials. The extension came from this branch (`npm run dev`, `WXT_API_BASE_URL=http://127.0.0.1:8000`) with real Google sign-in, not the dev token. Curl used the same user's Firebase ID token, copied from the extension. Only test videos were captured.

**Results:**

| # | Result |
|---|---|
| M1 | Two YouTube videos uploaded by the extension. `POST /v1/items/delete {ids: [one]}` → `200 {"deletedCount":1,"archiveGeneration":1}` (was 0). One item and its one event are left. Passed. There is no endpoint for listing items yet, so the dashboard check was replaced by counting rows in the database. |
| M2 | Extension offline (service-worker DevTools → Network → Offline), a third video captured and queued, then `{all: true}` → `200 {"deletedCount":1,"archiveGeneration":2}`. Items, events and receipts went to 0, while `users` and `consent_records` were kept. Back online, the extension's one `POST /v1/sync/items` got `200`, nothing was stored, and it didn't retry. `syncClient.ts` removes rejected items from the queue. Passed. |
| M3 | `DELETE /v1/items/<random uuid>` → `404 NOT_FOUND`, and `GET /v1/settings` still showed generation 1. Passed. |
| M4 | `{from: "2026-11-01", to: "2026-10-01"}` as written in the spec → `422`, because the dates have no timezone. With full UTC timestamps → `422 "from must be earlier than to"`. Neither body contains the dates. Passed. |
| M5 | `docker compose logs api` (36 lines, covering M1 to M4): only startup lines and request lines. No title, description or captured URL appears. The only ID in a path is the random UUID from M3. Passed. |

**Found along the way (not part of BAC-43):** sign-in failed at first. Every request got `401` and the extension signed out at once, because the laptop clock was about 2 s behind Google's. The Admin SDK rejected the tokens with "Token used too early", since `verify_id_token` allows no clock difference by default. Syncing the Windows clock fixed it. A temporary wrapper (not committed) logged only the reason for the failure, never the token. Follow-up: pass a small `clock_skew_seconds` (e.g. 10) in `app/auth.py`.

## 2026-11-15 — NFR-8 wording (plan step 6 finished)

**Who:** Habib (with Claude Code). Samuel is told in PR #50, since these are Word/Excel files that can't be merged.

**Why:** Decision 1 changes what clearing a date range means, so NFR-8 has to say the same as `openapi.yaml`.

**What changed:** In the PRD, the NFR document and the FR/NFR spreadsheet, NFR-8 now says that clearing `[from, to)` deletes every item with any capture in it (first capture, last capture or an engagement event), so an item watched again inside the range goes too, and that an item is always deleted whole. It replaces "the items whose capture time falls in it … it does not delete all activity from that period". Only the text of that one sentence changed, inside its existing text run, so the formatting stayed the same. Checked: the old sentence occurred exactly once in each file, the new one reads back, and no other current document used the old wording.

**Still open:** manual checks M1 to M5.

## 2026-11-15 — CI results (PR #50)

**Who:** Habib (with Claude Code).

**What was observed:** CI run 43714619928, `server` job (Ubuntu, PostgreSQL 14): `ruff check` clean, `pytest` 215 passed, 0 skipped. That includes the 23 tests in `test_delete_pg.py`, the 24 in `test_delete_schemas.py` and the FK-cascade catalogue test. 5 000 items with 2 events each: the range delete removed 2 495 items in 0.99 s, then `all: true` removed the other 2 505 in 0.38 s. That is fast enough, so `engagement_events` needs no `(user_id, occurred_at)` index (plan risk closed). The other jobs (api-spec, extension, dashboard, compose-smoke) also passed.

**Still open:** NFR-8 wording in the Word/Excel documents; manual checks M1 to M5.

## 2026-11-15 — Code written (plan steps 1 to 6)

**Who:** Habib (with Claude Code). Stacked on the spec PR #49.

**Why:** Build what the agreed spec says.

**What changed:**
- `server/app/api/schemas.py`: `DeleteItemsRequest`, one strict model with a shape check (exactly `ids`, `from`+`to` or `all`), unique IDs, `from < to`, offsets required (R-1).
- `server/app/repo/items.py`: `delete_by_ids`, `delete_by_range` (first capture, last capture or any event in `[from, to)`), `delete_all`, each filtered on `user_id` (R-3 to R-5, R-14). `repo/users.py`: `raise_generation` (R-9, R-11).
- `server/app/services/privacy_service.py`: `delete_items` and `delete_item`. One transaction: settings lock, delete, stale hook, generation +1. A `404` rolls back, so the generation stays the same (Decision 2).
- `server/app/services/derived.py`: `mark_stale(conn, user_id, ids | ALL)`, a no-op that says what BAC-57/58 must do there (R-10).
- `server/app/api/privacy_routes.py`, registered in `main.py`: the two routes; no cipher, no KEK use (R-12, R-16).
- Tests: `tests/test_delete_schemas.py` (24 cases, no database), `tests/test_delete_pg.py` (23 PostgreSQL tests), and a catalogue test in `test_migrations.py` that every FK to `content_items` cascades (R-8).
- `openapi.yaml`: range wording (Decision 1) and `deleteItem` generation wording (Decision 2). Schema diagram note updated to match. `server/README.md`: the endpoints.
- `validation.md`: the R-12 test patches `accounts.open_user` instead of overriding the KEK dependency, because `current_user` resolves the KEK for every route (to create first-time users).

**Checks run (Windows laptop, Python 3.14, no PostgreSQL):** `ruff check` and `ruff format --check` clean; `pytest` 158 passed, 55 skipped (the PostgreSQL tests, including the 23 new ones), 2 failed. The 2 failures are the existing `test_crypto_kek.py` file-mode tests, which expect POSIX `0600` permissions and fail on Windows. They are not related to this change, and CI runs on Linux.

**Still open:** the PostgreSQL tests haven't run yet. They run in CI on the pull request, and the 5 000-item timing will come from that run. NFR-8 wording in the PRD, the NFR document and the FR/NFR spreadsheet (Word/Excel, after telling Samuel). Manual checks M1 to M5.

## 2026-11-15 — Decisions agreed

**Who:** Habib.

**Why:** The spec-first rule: decisions settled before code.

**What changed:** `requirement.md` section 6 retitled "Decisions (agreed 2026-11-15)", all three proposed options taken: a date range deletes items with any capture in it (contract and NFR-8 wording follow in plan step 6), a `404` doesn't raise `archiveGeneration`, receipts are deleted with the item. `validation.md` definition of done: decisions ticked.

## 2026-11-15 — Spec first written

**Who:** Habib (with Claude Code); decisions to be confirmed by Habib, Samuel reviews in the pull request.

**Why:** NFR-8 needs real delete controls as API endpoints, and BAC-59 (dashboard privacy page) is blocked on them. Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-17, 3 decisions to confirm: date-range matching for merged items, whether a `404` raises the generation, receipts deleted with the item), `plan.md` (7 steps, 8 h), `validation.md` (schema unit tests, PostgreSQL integration and contract tests, a catalogue test that every FK to `content_items` cascades, manual checks M1 to M5).
