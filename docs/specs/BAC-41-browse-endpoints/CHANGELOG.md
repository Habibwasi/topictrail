# BAC-41 – Browse endpoints: change log

Newest first.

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
