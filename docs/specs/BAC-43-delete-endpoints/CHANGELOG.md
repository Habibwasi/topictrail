# BAC-43 – Delete endpoints: change log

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
