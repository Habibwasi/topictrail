# BAC-41 – Browse endpoints: plan

Requirements: `requirement.md` (R-1 … R-20). Proof: `validation.md`.
Estimate: 10 h. Each step ends with `ruff check`, `ruff format --check` and `pytest` green.

Branches: this spec on `habib/bac-41-browse-spec` (pull request into `main`). The code on `habib/bac-41-browse-code`, branched from `main` (everything it needs, `UserCipher`, `open_cipher`, `current_user`, is merged), then merged into `habib/bac-54-integration` to deploy it, as done for the other open branches.

## 1. Target layout

```
server/
  migrations/
    005_items_browse_index.up.sql     # R-17 (005: 003 and 004 are taken on main, see risks)
    005_items_browse_index.down.sql   # R-17
  app/
    browse_cursor.py                  # R-3, R-15: encode/decode (captured_at, id), version prefix
    api/
      browse_routes.py                # R-1..R-10, R-18: the two routes, query parameters, item_json
    services/
      search_service.py               # R-1, R-6, R-11, R-14: list_items, get_item
    repo/
      items.py                        # R-1, R-4, R-5, R-15: list_page, find_one
    main.py                           # include the browse router
  tests/
    test_browse_cursor.py             # R-3
    test_browse_query.py              # R-2, R-4, R-5, R-8
    test_browse_pg.py                 # R-1, R-4..R-7, R-9..R-17
    test_api_contract.py              # R-7, R-9, R-19: responses validate against ItemPage / ContentItem
docs/design/api/openapi.yaml          # R-19: q/topicId notes (Decision 3)
```

## 2. Steps

### Step 1 – Cursor, test first (1 h)

`app/browse_cursor.py`: `encode(captured_at, item_id) -> str` and `decode(text) -> (datetime, UUID)`. Format: `v1.` + base64url (no padding) of `<microseconds since epoch>|<uuid>`. `decode` raises `ApiError(422, VALIDATION_FAILED)` with location `query.cursor` and the fixed message "Invalid cursor" for anything else: wrong prefix, bad base64, wrong field count, non-integer time, out-of-range time, bad UUID, oversized input (> 200 characters). Round-trip keeps microseconds and the UTC zone. (R-3, R-15)

### Step 2 – Query parameters, test first (1 h)

Query parameters declared one by one on the route in `browse_routes.py` (as built; a query model would report `from` ≥ `to` at location `query` instead of `query.from`): `q`, `mode` (enum), `from` (alias, `AwareDatetime`), `to` (`AwareDatetime`), `contentType` (enum), `topicId` (UUID), `limit` (1–100, default 25), `cursor` (string). The route converts `from` and `to` to UTC, turning an `OverflowError` into a `422`, and rejects values outside `[1970-01-01T00:00:00Z, 9999-01-01T00:00:00Z]` (location `query.from` / `query.to`, fixed message "Date out of range"); it then rejects `from` ≥ `to` at `query.from`. The repository only ever receives UTC values inside those bounds, so psycopg can't overflow either. The route raises the R-8 `422` for `q` or `topicId` (location `query.q` / `query.topicId`, fixed message), never echoing the value. Checks that the existing problem handler turns query errors into `query.<name>` locations without the value. (R-2, R-4, R-5, R-8, R-16)

### Step 3 – Migration and repository, test first against PostgreSQL (2 h)

- Migration `005_items_browse_index`: `CREATE INDEX content_items_user_captured ON content_items (user_id, captured_at DESC, id DESC)`; down drops it. The migration test's up/down round trip covers it. (R-17)
- `repo/items.py`:
  - `list_page(conn, user_id, *, after, start, end, content_type, limit) -> list[ItemRow]`: `WHERE user_id = %s`, keyset `(captured_at, id) < (%s, %s)` when `after` is given, `content_type = %s` when given, `captured_at >= start` and `captured_at < end` when given (Decision 1, each bound optional; served by the same index). `ORDER BY captured_at DESC, id DESC LIMIT limit + 1`. Returns the encrypted fields as `bytes`. (R-1, R-4, R-5, R-6, R-15)
  - `find_one(conn, user_id, item_id) -> ItemRow | None`, including `description`. (R-9, R-10, R-15)
  - `ItemRow` dataclass with the R-7 columns plus `description`.
- `EXPLAIN` in a test checks the plain list (no date filter) uses the new index rather than a sort. (R-17)

### Step 4 – Service, test first (2 h)

`services/search_service.py`:
- `list_items(conn, user_id, query, cipher_factory) -> (items_json, next_cursor)`: decodes `cursor`, calls `list_page` with `limit + 1`, sets `nextCursor` from the `limit`-th row if a `limit + 1`-th exists. Opens the cipher through `cipher_factory` only if the page has rows (R-11). Decrypts with `table="content_items"`, `row_id` = the row's ID and the same `field` literals that `sync_service._store` seals with at upload (BAC-33): `"source_url"` and `"title"` here, `"description"` in `get_item`. The three literals are module constants in `search_service.py`, and a test decrypts rows uploaded through `POST /v1/sync/items`, so a mismatch fails that test instead of answering R-14's `500` on every row.
- `get_item(conn, user_id, item_id, cipher_factory) -> item_json`: `ApiError(404, NOT_FOUND)` before opening the cipher when the row is missing (R-10); otherwise also decrypts `description`.
- The service returns `BrowsedItem` (row plus plaintext); `item_json(item, *, with_description)` in `browse_routes.py` builds the JSON: R-7 fields, `rfc3339()` times (imported from `routes.py`, kept where it is), rounded score (R-12). *Changed 2026-11-28 by BAC-44:* `BrowsedItem` is now `item_crypto.PlainItem`, and `item_json` calls `json_shapes.content_item_json`, which the export uses too, with `json_shapes.rfc3339()` and `json_shapes.real()` (R-12).
- `DecryptionError` → log `outcome=decrypt_failed operation=<op> item=<id>` at error level, then `ApiError(500, INTERNAL)` (R-14, Decision 4).

Each endpoint runs a single `SELECT`, which sees one snapshot by itself; no explicit transaction is needed. Paging stability (R-6) comes from the keyset cursor, not from a snapshot spanning pages.

### Step 5 – Routes and contract (1.5 h)

`api/browse_routes.py` with `GET /v1/items` (`operation_id="searchItems"`) and `GET /v1/items/{itemId}` (`operation_id="getItem"`), `current_user` and `get_kek` dependencies as in `routes.py`, the cipher factory `lambda: open_cipher(kek, user)`. Included in `main.py`. FastAPI matches `/v1/items/delete` (POST) and `/v1/items/{itemId}` (GET) by method, so they don't clash with BAC-43's routes; a test sends `GET /v1/items/delete` and expects `422` (not a UUID). (R-1..R-10, R-18)

`openapi.yaml`:
- `from`/`to` keep their rule ("captured at or after" / "captured before", meaning `capturedAt`); add "Same rule as deleting by date range" to both.
- `q`: "Not available yet: answered with `422` until BAC-55." `topicId`: "Not available yet: answered with `422` until BAC-57."
- `getItem`: add a `'422'` response (the contract's existing validation-error response) for a path that isn't a UUID (R-10).
- `from`/`to`: add "Between 1970-01-01T00:00:00Z and 9999-01-01T00:00:00Z." (R-4)
- Lint with the CI command. (R-19)

Contract tests: a real list response and a real get response validate against `ItemPage` and `ContentItem`. (R-7, R-9, R-19)

### Step 6 – Isolation, errors, logging (1 h)

PostgreSQL tests for user A versus user B on both endpoints and on cursors; a log-capture test that runs a list, a get, a `404`, a bad cursor, a rejected `q` and a forced decryption failure, and asserts no title, URL, description or `q` value appears in any log record or response body. (R-10, R-14, R-15, R-16)

### Step 7 – Documents (0.5 h)

`server/README.md` (the two endpoints and how to list items with `curl`), `OVERVIEW.md` to-dos, the feature `CHANGELOG.md` and the top-level `CHANGELOG.md`. Check `docs/` for other places that state the date-filter rule (PRD FR-3, schema note) and confirm they say `capturedAt`.

### Step 8 – Manual checks (1 h)

Run `validation.md` section 3 against the local Docker stack with the extension and the dashboard; record what was observed in `CHANGELOG.md`. After merging into `habib/bac-54-integration` and deploying, repeat M1 on `https://topictrail.web.app`.

## 3. Risks

| Risk | Handling |
|---|---|
| Migration number clash: `003` is already taken twice on open branches (BAC-42, BAC-45). | Name the file with the next free number when the code pull request is opened, after checking `main` and the open branches; the migration test fails on duplicates. |
| BAC-43's open pull requests (#49 spec, #50 code) still delete a range by any capture. | Changed to first capture only on their own branches (Decision 1) before either is merged. The BAC-41 test comparing listed and deleted IDs runs once both are on the same branch. |
| `captured_at` moving earlier (BAC-33 R-17) skips or repeats an item across pages. | Accepted; R-6 defines stability without concurrent writes. A new listing is always correct. |
| Opening the cipher costs a Cloud KMS call per request in production. | Only when the page has rows (R-11). Caching the key across requests is ruled out by BAC-29 R-13. |
| Merge conflicts with BAC-43 (`items.py`, `main.py`) and BAC-54 (`no_store.py`) when merged into `main`. | Separate route module (R-18); the R-13 header test is added on the integration branch, where `no_store.py` exists, if BAC-54 isn't on `main` yet. |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, the deployed dashboard shows real items, and the documents are consistent.
