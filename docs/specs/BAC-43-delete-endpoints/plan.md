# BAC-43 – Delete endpoints: plan

Requirements: `requirement.md` (R-1 … R-17). Proof: `validation.md`.
Estimate: 8 h. Each step ends with `ruff check`, `ruff format --check` and `pytest` green.

## 1. Target layout

```
server/
  app/
    api/
      schemas.py            + DeleteItemsRequest (R-1)
      privacy_routes.py     new: DELETE /v1/items/{itemId}, POST /v1/items/delete (R-2, R-6, R-12, R-16)
    services/
      privacy_service.py    + delete_items(conn, user_id, selection) (R-3 to R-5, R-9, R-11, R-13)
      derived.py            new: mark_stale(conn, user_id, item_ids | ALL), no-op for now (R-10)
    repo/
      items.py              + delete_by_ids, delete_by_range, delete_all (R-3 to R-5, R-7, R-14)
      users.py              + raise_generation (R-9, R-11)
    main.py                 include privacy_routes.router
  tests/
    test_delete_schemas.py  new: request model, no database (R-1, R-2)
    test_delete_pg.py       new: PostgreSQL integration and contract (R-3 to R-15)
    test_migrations.py      + every FK to content_items cascades (R-8)
docs/design/api/openapi.yaml   wording from Decisions 1 and 2
```

The routes get their own module so this branch doesn't collide with BAC-41 (browse, also under `/v1/items`) and BAC-42 (account) in `routes.py`. FastAPI matches `POST /v1/items/delete` before `/{itemId}` because the methods differ, so the order of registration doesn't matter; a test checks both.

## 2. Steps

### Step 1 – Request model, test first (1 h)
`DeleteItemsRequest` as three strict Pydantic models (`ByIds`, `ByRange`, `All`) behind one parser that picks the shape by its keys and refuses mixes, so the 422 lists one clear error instead of three `oneOf` failures. `ids`: `list[UUID]`, 1 to 500, a validator for uniqueness with a fixed message. `from`/`to`: `AwareDatetime`, a model validator for `from < to`. `all`: `Literal[True]`. Error messages never contain the value (R-1). `itemId` path parameter typed `UUID` (R-2).

### Step 2 – Repository functions (1.5 h)
In `repo/items.py`, all with `WHERE user_id = %s`, returning the deleted IDs (`RETURNING id`) so the service can count them and pass them to the stale hook:
- `delete_by_ids(conn, user_id, ids)`: `id = ANY(%s)`.
- `delete_by_range(conn, user_id, start, end)` (R-4, Decision 1): `captured_at` or `last_captured_at` in `[start, end)`, or `EXISTS` an engagement event of the item with `occurred_at` in `[start, end)`.
- `delete_all(conn, user_id)`.
In `repo/users.py`: `raise_generation(conn, user_id)` (`archive_generation + 1`, `updated_at = now()`, `RETURNING`), next to the existing `pause_and_raise_generation`.

### Step 3 – Service and stale hook, test first (1.5 h)
`privacy_service.delete_items(conn, user_id, selection) -> DeleteResult(deleted_count, archive_generation)`: one transaction; `users.lock_settings` first (R-9, R-13); the matching repo call; `derived.mark_stale(...)` (R-10); `raise_generation` unless the selection is a single ID that matched nothing (Decision 2). `derived.mark_stale` takes `item_ids` or the sentinel `ALL`; its docstring states what BAC-57 and BAC-58 must do there (mark topics with a deleted member and summaries with a deleted source `is_stale`, queue a rebuild after commit; with `ALL`, delete topics and summaries).

### Step 4 – Routes (1 h)
`privacy_routes.py`: `DELETE /v1/items/{itemId}` → `204` or `ApiError(404, "NOT_FOUND", ...)`; `POST /v1/items/delete` → `200 { deletedCount, archiveGeneration }`, built after the service returned (after commit, R-12). Dependencies `current_user` and `get_conn` only; no `Kek`, no cipher (R-12). Register the router in `main.py`.

### Step 5 – Integration and contract tests (2 h)
`test_delete_pg.py` on the same fixtures as `test_sync_pg.py` (synthetic data, skipped without `BAC28_TEST_DATABASE_URL`). Items are created through `POST /v1/sync/items`, so the tests use the real upload path. See `validation.md` section 2 for the cases. Catalogue test in `test_migrations.py` (R-8).

### Step 6 – Documents (0.5 h)
- `openapi.yaml`: range wording (Decision 1), `deleteItem` generation wording (Decision 2).
- If Decision 1 is agreed: NFR-8 wording in the PRD, the NFR document, the FR/NFR spreadsheet and the schema note (Word/Excel: tell Samuel first, as `AGENTS.md` says). Search all files for "capturedAt falls in" and "capture time falls in".
- `server/README.md`: the new endpoints.
- `CHANGELOG.md` (top level and this folder), `OVERVIEW.md` to-dos (backup erasure note for BAC-54).

### Step 7 – Manual checks (0.5 h)
Run `validation.md` section 3 against Docker Compose with the dev token; record results in `CHANGELOG.md`.

## 3. Risks

| Risk | Handling |
|---|---|
| BAC-45 lands `content_chunks` first, with a different FK | The R-8 catalogue test fails on rebase and names the table. Its spec already says cascade. |
| BAC-41 and BAC-42 edit `routes.py`, `privacy_service.py`, `main.py` | Own routes module; new functions appended; one-line `main.py` change. Rebase on `main` before the PR. |
| A large `all` delete holds the settings lock for long and blocks uploads | Personal archives are a few thousand items; measure the time for 5 000 items with events in a test and record it. Uploads wait and then get `STALE_GENERATION`, which is correct. |
| Range query slow on events | `engagement_events` has no index on `(user_id, occurred_at)`; for a few thousand rows a scan is fine. Measured with the 5 000-item test; add an index in a migration only if needed. |
| `DeleteItemsRequest` parsing echoes input in errors | Fixed messages and the BAC-33 problem handler, which drops `input`; a test checks the 422 body. |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, the contract and NFR-8 wording match the agreed decisions, and Samuel has reviewed the pull request.
