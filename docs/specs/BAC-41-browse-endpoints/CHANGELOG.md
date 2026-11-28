# BAC-41 – Browse endpoints: change log

Newest first.

## 2026-11-28 — R-12 changed by BAC-44

**Who:** Habib, in Samuel's BAC-44 code PR #69.

**Why:** BAC-44 R-7 writes `real` values as the shortest decimal that is the same float4; browse still rounded to 6 decimals. Today both give the same number, because psycopg's text protocol already sends PostgreSQL's shortest decimal (`1234.56`). They would differ for a binary read or a float8 cast, which reads `1234.56005859375`. Browse and export also built the item JSON in two places.

**What changed:** `requirement.md` R-12 and `plan.md` (the item JSON step) say `json_shapes.real()` and `json_shapes.rfc3339()`. `browse_routes.item_json` calls `json_shapes.content_item_json`, the export's builder too, and `search_service.BrowsedItem` is now `item_crypto.PlainItem`. The search `score` is computed in float8, not read from a `real` column, so it keeps its 6-decimal rounding.

**Backup:** Git history.

## 2026-11-24 — R-8 changed by BAC-56

**Who:** Habib, in Samuel's BAC-56 code PR #70.

**Why:** BAC-56 R-2 replaces R-8's `422` for `q`: semantic search now answers it (BAC-56 plan step 8).

**What changed:** `requirement.md` R-8 gets a note: for `q`, replaced by BAC-56 R-2. `topicId` still answers `422` until BAC-57.

## 2026-11-23 — Code: `from`/`to` date bounds (PR #57 review)

**Who:** Habib (with Claude Code), after Samuel's review of PR #57.

**Why:** The review found that R-4's bounds, added to the spec in PR #56, weren't implemented: `browse_routes.py` passed the raw `AwareDatetime` values to `list_page`, so an extreme offset could overflow and answer `500`.

**What changed:** `browse_routes.py` gets `_utc_in_bounds(value, name)`: converts to UTC (an `OverflowError` becomes the `422`) and rejects values outside `[1970-01-01T00:00:00Z, 9999-01-01T00:00:00Z]` at `query.from` / `query.to` with the fixed message "Date out of range", before the `from` ≥ `to` check. Still route parameters, not a `BrowseQuery` model (plan step 2 says why). `openapi.yaml` states the bounds on `from` and `to`. Tests in `test_browse_query.py` for each edge from `validation.md`.

## 2026-11-23 — Merged `main`; migration renumbered to 005

**Who:** Habib (with Claude Code).

**Why:** PR #57 conflicted with `main`, which now has BAC-43 (delete endpoints), BAC-45 (`004_embedding_skipped`), BAC-54 (`create_app`, no-store) and BAC-72.

**What changed:** Merged `origin/main`. `main.py` keeps `create_app()` and registers the browse router after the privacy router; `repo/items.py`, `test_api_contract.py` and `test_migrations.py` keep both sides. The migration is now `005_items_browse_index` (`004` is taken on `main`); `plan.md` follows. BAC-45's two downgrade tests step down to a named version (`down_through`) instead of assuming their migration is the newest. The deployed database recorded the index as `004_items_browse_index`, so it needs a one-time `schema_migrations` fix before the next deploy.

## 2026-11-23 — Review fixes (PR #56)

**Who:** Habib (with Claude Code), after Samuel's review.

**Why:** Samuel requested changes: the contract lacked `422` on `getItem`, extreme `from`/`to` values could answer `500`, and the associated-data field names weren't stated.

**What changed:** Requirement: R-4 bounds `from`/`to` to `[1970-01-01T00:00:00Z, 9999-01-01T00:00:00Z]` after UTC conversion (outside, or not convertible, is `422`); R-19 includes `422` on `getItem`; "What the request missed" items 9 and 10. Plan: step 2 converts to UTC and checks the bounds; step 4 names the `field` literals (`source_url`, `title`, `description`, as in `sync_service._store`); the "read-only transaction, one snapshot" line replaced by what actually holds (one `SELECT` per endpoint; paging stability comes from the cursor); step 5 adds `422` to `getItem` and the bounds to `from`/`to` in `openapi.yaml`. Validation: bounds tests, the `422` checked against the contract, and the done-list says the spec's top-level changelog entry already exists.

## 2026-11-17 — Trial merge with the integration branch

**Who:** Habib (with Claude Code).

**Why:** R-13 (`no-store`) and the `503` of R-16 can only be tested where BAC-54 and BAC-47 code exists, and the code has to merge cleanly before it is deployed.

**What happened:** In a throwaway worktree (not pushed), `habib/bac-54-integration` at `611c10c` + `habib/bac-43-delete-code` + this branch. Conflicts only where both sides append: `CHANGELOG.md`, `OVERVIEW.md`, `server/README.md`, `repo/items.py`, `test_migrations.py`, and `main.py`, where the browse router goes into the integration branch's `create_app()` after the BAC-43 router.
- All 23 browse tests passed there, including `test_both_endpoints_are_not_cached` (R-13) and `test_key_service_down_is_503` (R-16).
- BAC-45's `test_content_chunks_downgrade` failed: it steps down once and expects `003_content_chunks` to be undone, but `004` is now the newest. Same weakness in this branch's own migration test, now fixed here with a `down_through(db, version)` helper that steps down until that version is undone. With the same helper used in the BAC-45 test, the merged suite gave 446 passed, 8 skipped (real-model tests), and the 2 Windows-only `test_crypto_kek.py` failures.

**Still open:** the real merge into `habib/bac-54-integration` needs that one-line change in `test_content_chunks_downgrade` too. Manual checks M1 to M8.

## 2026-11-17 — Code: plan steps 1 to 7

**Who:** Habib (with Claude Code).

**Why:** The spec's decisions were agreed (entries below); the deployed dashboard is waiting for these endpoints.

**What changed:**
- `server/app/browse_cursor.py` (cursor), `server/app/services/search_service.py` (`SearchService`: list and get, decryption), `server/app/api/browse_routes.py` (the two routes, query parameters, JSON), `server/app/repo/items.py` (`list_page`, `find_one`), migration `004_items_browse_index`, router registered in `main.py`.
- Tests: `test_browse_cursor.py` (12), `test_browse_query.py` (14, no database), `test_browse_pg.py` (21, PostgreSQL), one migration test and two contract tests.
- `openapi.yaml`: `q` and `topicId` say "not available yet: `422`" (Decision 3); `from`/`to` say "first captured (`capturedAt`)" and "same rule as deleting by date range" (Decision 1). `server/README.md`: a *Browse endpoints* section.

**Where the build differs from the plan (plan updated):**
- Query parameters are declared on the route, not as a `BrowseQuery` model: a model reports `from` ≥ `to` at location `query` instead of `query.from`.
- `item_json` lives in `browse_routes.py` and imports `rfc3339()` from `routes.py`; the service returns rows plus plaintext. Nothing was moved.
- No explicit read-only transaction: each page is one `SELECT`, so one snapshot.
- Migration number `004`, since `003` is taken on two open branches (BAC-42, BAC-45).
- FastAPI 0.162 doesn't list included routers' routes in `app.routes`, so the contract test reads the generated OpenAPI document instead.
- The `EXPLAIN` test first failed twice: with `gen_random_uuid()` as the user (volatile, so not an index condition) the plan sorted; on a near-empty table the planner also prefers a bitmap scan. With real UUID values and sequential scans, bitmap scans and sorts turned off, the plan is an index scan on `content_items_user_captured` with no sort.
- The log test first saw `secretword` in a log record from `httpx2`, the test client logging its own request URL. The server's lines don't contain it; the test now skips the test client's loggers.

**Checks (Windows laptop, PostgreSQL 16 in Docker):** `ruff check` and `ruff format --check` clean. `pytest`: 215 passed, 2 failed; the 2 are the `test_crypto_kek.py` file-permission tests that fail the same way on unchanged code on Windows. Redocly lint of `openapi.yaml`: valid.

**Still open:** R-13 (`no-store`) and the `503` part of R-16 need BAC-54's `no_store.py` and BAC-47's key-service error, which aren't on `main`. Their tests are in `test_browse_pg.py` and skip until that code is on the branch; they run after merging into `habib/bac-54-integration`. Found on the way: the shared `server/.venv` is an editable install of the main checkout, so modules this branch lacks were imported from whatever branch that checkout had. This worktree now has its own `.venv` (ignored by git); the counts above are from it. Manual checks M1 to M8.


## 2026-11-17 — Decision 1 changed: first capture only, in the list and the range delete

**Who:** Habib decided; Samuel reviews in the spec pull request.

**Why:** With "any capture", a video first watched on 1 October and re-watched on 15 October is listed under "14–16 October" but shows 1 October, so the user can't see why it is there, or why deleting that range removes it.

**What changed:** Decision 1 and R-4: an item is in `[from, to)` only if its `capturedAt` (first capture, the date the list shows) is, as `openapi.yaml` already says. BAC-43's date-range delete changes to the same rule in its own pull requests (#49, #50), so a range still lists exactly what deleting it removes. Accepted drawback: deleting a range keeps older items, and their engagement events recorded inside the range. Plan: no `from`/`to` rule change in `openapi.yaml`, no `EXISTS` over `engagement_events`, and the date filter uses the new index; the risk row for that query is replaced by one for BAC-43. Validation: the re-watched item is now excluded from 14–16 October, an event-only match is excluded, and every listed item's `capturedAt` is checked to lie in the range.

## 2026-11-17 — Decisions agreed

**Who:** Habib decided; Samuel reviews in the spec pull request.

**Why:** The code must not start before the filter, paging and error rules are settled.

**What changed:** All six decisions in `requirement.md` agreed as proposed: (1) the date filter matches any capture in `[from, to)`, the same rule as BAC-43's date-range delete; (2) order by `capturedAt`, as in the contract; (3) `q` and `topicId` answer `422` until BAC-55 and BAC-57; (4) a row that fails to decrypt fails the request with `500`; (5) `topicIds` left out until BAC-57; (6) the cursor is encoded, not signed. The code goes on `habib/bac-41-browse-code` from `main`.

## 2026-11-17 — Spec first written

**Who:** Habib (with Claude Code).

**Why:** The deployed dashboard (BAC-54) calls `GET /v1/items?limit=50`, and no branch implements it, so captured items can't be shown. The spec settles the filter and paging rules before code.

**What changed:** New `requirement.md` (R-1 to R-20, 6 decisions to confirm), `plan.md` (8 steps, about 10 h), `validation.md` (automated tests, manual checks M1–M8). Found while reading the sources: the contract's date filter (`capturedAt` only) disagrees with BAC-43's date-range delete (any capture); `captured_at` has no index; `captured_at` can move earlier after a late capture (BAC-33 R-17), which bounds what "stable paging" can promise; migration number `003` is already used twice on open branches.
