# BAC-44 – Data export: plan

Requirements: `requirement.md` (R-1 … R-16). Proof: `validation.md`.
Estimate: 4 h. Each step ends with `ruff check`, `ruff format --check` and `pytest` green.

## 1. Target layout

```
server/
  app/
    api/
      privacy_routes.py     + GET /v1/export (R-1, R-10, R-11, R-12, R-15)
      export_json.py        new: export document from rows, pure functions (R-2, R-4 to R-7)
    services/
      privacy_service.py    + export_data(conn, user_id, open_cipher) -> ExportResult (R-8, R-9, R-14)
    repo/
      users.py              + get_profile (email, created_at) (R-2)
      consent.py            + all_records, oldest first (R-2)
      items.py              + all_items, all_events, ordered (R-2, R-4, R-12)
  tests/
    test_export_json.py     new: document shape, no database (R-2, R-4 to R-7, R-10)
    test_export_pg.py       new: PostgreSQL integration and contract (R-1 to R-14)
    test_api_contract.py    + Export with formatVersion, empty topics/summaries (R-1)
docs/design/api/openapi.yaml   exportData and Export changes (step 6)
server/README.md               the endpoint
```

The route joins the delete routes in `privacy_routes.py`: both are `PrivacyService` in the class diagram, and the file was split off so BAC-41 and BAC-42 can change `routes.py` without touching it. The JSON helpers get their own module so they can be tested without FastAPI or a database, and so BAC-57/58 add topics and summaries in one place.

## 2. Steps

### Step 1 – Export document, test first (0.75 h)
`app/api/export_json.py`: `export_document(exported_at, user, settings, consents, items, events_by_item) -> dict`, using `settings_json`, `consent_json`, `rfc3339` and `real` from `app/api/json_shapes.py` (moved out of `routes.py`, which importing would make a cycle). `real` writes each `real` column as the shortest decimal that is the same float4 (R-7); `/v1/settings` and BAC-41's `engagementScore` use it too. `event_json` leaves out unstored optional fields (R-4). Item JSON: `json_shapes.content_item_json(item, with_description=True)` plus `events`. Browse's `item_json` (BAC-41) calls the same function, so the two shapes cannot drift; both take the decrypted `item_crypto.PlainItem`. `filename(exported_at)` → `topictrail-export-YYYY-MM-DD.json` (UTC date). `encode(document) -> bytes`: `json.dumps(..., ensure_ascii=False, indent=2).encode("utf-8")` (R-10). `formatVersion: 1`, `topics: []`, `summaries: []` (R-2, R-5).

### Step 2 – Repository functions (0.5 h)
All filtered on `user_id`, none returning `url_hash`, `client_item_id` or key columns (R-6, R-12):
- `users.get_profile(conn, user_id) -> ProfileRow(id, email, created_at)`. If BAC-42 (PR #52) has merged a function for `GET /v1/me` that returns these, use it instead.
- `consent.all_records(conn, user_id)`: `ORDER BY given_at, id`.
- `items.all_items(conn, user_id)`: the encrypted `source_url`, `title`, `description` and the plain columns, `ORDER BY captured_at, id`. Reuse BAC-41's `ItemRow` (`repo/items.py`, on `main`).
- `items.all_events(conn, user_id)`: every event of the user in one query, `ORDER BY content_item_id, occurred_at, id`, grouped into a dict by item in Python. One query instead of one per item.

### Step 3 – Service (0.75 h)
`privacy_service.export_data(conn, user_id, open_cipher) -> ExportResult(document_bytes, filename, counts)`:
1. `with conn.transaction():` after `SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY` as the first statement (R-8). `exported_at` = `now()` from the database, the snapshot's own clock (`SELECT now()`). No `lock_settings`, no writes.
2. Read profile, settings (`users.get_settings`), consent records, items, events.
3. If there are items, open the cipher once (R-9) and decrypt each row's three fields with `associated_data` for `content_items`; on `DecryptionError` log `outcome=decrypt_failed operation=exportData item=<id>` and raise `ApiError(500, "INTERNAL")`. Reuse BAC-41's `search_service._open` (on `main`), moved to a shared module, e.g. `services/item_crypto.py`, that search and export both import.
   The cipher is opened inside the snapshot, after the reads. A key destroyed by a deletion before then (`KeyDestroyedError`) answers `401` like a deleted account (`account_gone()`), never `500`.
4. Build and encode the document (step 1), log `outcome=exported items=… events=… bytes=… ms=…` (R-14), return.

On `main`, `problems.py` maps a database outage (`psycopg.OperationalError`) and, since BAC-47, a Cloud KMS outage (`KeyServiceUnavailableError`) to `503 UNAVAILABLE`; anything else ends in `CatchAll` as `500 INTERNAL`. This issue adds nothing there: the export gets both `503` cases for free, and the contract lists both codes.

### Step 4 – Route (0.5 h)
`GET /v1/export`, `operation_id="exportData"`, dependencies `current_user_until_return` (in `accounts.py`, next to `current_user`; both apply the account rules in `signed_in_user`, so a check added there reaches the export too), `get_conn` and `get_kek`. Overrides of `current_user` in tests do not reach the export. Both the user dependency and the route take the connection as `Depends(get_conn, scope="function")`, so they share one connection and it goes back to the pool when the route returns, before the first byte is sent (R-11). Calls the service with `lambda: open_cipher(kek, user)`, then returns a `StreamingResponse` over the finished bytes in 1 MiB chunks (R-11) with `media_type="application/json"`, `Content-Disposition: attachment; filename="…"` and `Cache-Control: private, no-store` (R-10). No query parameters declared (R-12).

### Step 5 – Integration and contract tests (1 h)
`test_export_pg.py` on the fixtures of `test_delete_pg.py` (synthetic data, skipped without `BAC28_TEST_DATABASE_URL`). Items are created through `POST /v1/sync/items`, so the export reads what the real upload path stored, merged captures included. Cases in `validation.md` section 2. `test_api_contract.py`: the `Export` schema with `formatVersion` and empty `topics`/`summaries`.

### Step 6 – Contract and documents (0.25 h)
`openapi.yaml`, `exportData`:
- Description: one read-only snapshot, works without active consent, sync for personal-archive size; what is left out and why (R-6, Decision 3); `topics`/`summaries` empty until topics and summaries exist.
- `200`: headers `Content-Disposition` (with the filename pattern) and `Cache-Control`.
- Add `'500'` (`INTERNAL`: a stored item couldn't be decrypted; no partial file is sent) and `'503'` (`UNAVAILABLE`: the key service couldn't be reached). Keep `'429'`.
- `Export`: add `formatVersion` (`const: 1`, required) (Decision 6).

Also: `server/README.md` (the endpoint, the curl line from M1); `CHANGELOG.md` (top level and this folder). No class diagram or schema diagram change (no new concept, no new storage).

### Step 7 – Manual checks (0.25 h)
Run `validation.md` section 3 against Docker Compose with the dev token; record results in this folder's `CHANGELOG.md`.

## 3. Risks

| Risk | Handling |
|---|---|
| Browse and export drift apart (BAC-41's `ItemRow`, `_open` and `item_json` are on `main`) | Reuse them (R-15): the decrypt helper (`item_crypto.open_item`) and the item JSON (`json_shapes.content_item_json`) each have one copy, and the browse tests keep passing after the move. |
| BAC-42 (PR #52) adds a user-profile read for `GET /v1/me` | Use it if merged; otherwise `users.get_profile` here and PR #52 reuses it. Both read the same two columns. |
| The file is larger than expected (long descriptions, many events per item) | The 5 000-item test records bytes and time (R-11); worst-case item size is in the test too. If it ends near Cloud Run's memory limit, Decision 1's async path becomes its own issue. |
| Firebase Hosting rewrite limits the response size or time | Check with BAC-54 when the rewrite is set up; in development Vite proxies `/v1` and there is no limit. |
| `REPEATABLE READ` read-only transaction conflicts with the connection pool's defaults | `SET TRANSACTION` is the first statement inside `conn.transaction()` and applies to that transaction only; a test checks a concurrent delete doesn't show up half-way (validation section 2). |
| A decrypt helper change logs plaintext by mistake | The `caplog` test in validation runs the export at DEBUG and searches every record for the test titles, descriptions and URLs. |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, `openapi.yaml` has the agreed changes, Habib has reviewed the pull request, and BAC-59 can switch on its export button.
