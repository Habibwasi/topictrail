# BAC-43 – Delete endpoints: validation

How to prove each requirement in `requirement.md`. Automated tests cover the request rules, the SQL against real PostgreSQL and the contract; manual checks cover the running Docker stack and the extension's reaction.

## 1. Commands (same as CI)

```
cd server
ruff check .
ruff format --check .
pytest                      # unit tests; PostgreSQL tests skip without the variable
BAC28_TEST_DATABASE_URL=postgresql://... pytest   # what the CI server job runs
```

## 2. Automated tests

### `tests/test_delete_schemas.py` (no database)

| Test | Requirement |
|---|---|
| `{ids: [one uuid]}`, `{from: 2026-10-01T00:00:00Z, to: 2026-10-08T00:00:00Z}`, `{all: true}` each parse to their shape | R-1 |
| `{}`; `{ids, all: true}`; `{from}` without `to`; `{all: false}`; `{all: true, extra: 1}` → validation error | R-1 |
| `ids` empty, 501 IDs, the same UUID twice, `"not-a-uuid"` → error | R-1 |
| `from` = `to`; `from` one second after `to`; `from: 2026-10-01T00:00:00` (no offset) → error | R-1 |
| The error messages for duplicate IDs and `from ≥ to` contain neither the IDs nor the dates | R-1, R-15 |

### `tests/test_delete_pg.py` (PostgreSQL, synthetic data)

| Test | Requirement |
|---|---|
| Alice uploads 3 items; `ids` with 2 of them → `deletedCount` 2, those rows and their events and receipts are gone, the third is untouched | R-3, R-7 |
| `ids` with an unknown UUID and one of Bob's item IDs → `deletedCount` 0, Bob's item still there, `archiveGeneration` still raised | R-3, R-9, R-14 |
| Range edges: items captured at `from − 1 µs`, `from`, `to − 1 µs`, `to` → only the middle two deleted | R-4 |
| Range by later capture: item first captured 2026-10-01, captured again 2026-10-15; delete `[2026-10-14, 2026-10-16)` → not deleted, events kept; delete `[2026-10-01, 2026-10-02)` → deleted with all its events (Decision 1) | R-4 |
| Range by event only: item with `captured_at` 10-01 and `last_captured_at` 10-20, an event on 10-15; delete `[10-14, 10-16)` → not deleted | R-4 |
| Range before and after all captures → nothing deleted, generation raised | R-4, R-9 |
| `all: true` → every Alice item, event and receipt gone; `users`, `user_settings`, all `consent_records` rows still there; Bob untouched | R-5, R-14 |
| `DELETE /v1/items/{id}` of Alice's item → `204`, empty body, generation +1 | R-6, R-9 |
| `DELETE` of an unknown ID and of Bob's item ID → `404 NOT_FOUND`, same body for both, generation unchanged, Bob's item still there | R-6, R-9, R-14 |
| `DELETE /v1/items/not-a-uuid` → `422 VALIDATION_FAILED` | R-2 |
| Each `POST /v1/items/delete` call raises the generation by exactly 1 (0 → 1 → 2) | R-9 |
| After a delete, an upload with `archiveGeneration` 0 is rejected `STALE_GENERATION` and stores nothing | R-9 |
| Retry: item uploaded and accepted, then deleted, then the same request sent again → `rejected` `STALE_GENERATION`, no row comes back | R-9 |
| `trackingPaused` and the active consent are the same before and after; settings `updatedAt` moved | R-11 |
| The stale hook is called once per call with the deleted IDs (or `ALL`) inside the transaction (monkeypatched spy) | R-10 |
| If the stale hook raises, nothing is deleted and the generation is unchanged (one transaction) | R-9, R-12 |
| A delete and an upload started together for Alice (threads, as in BAC-33): either the upload commits first and its item is deleted, or it is rejected `STALE_GENERATION`; never an item left with the old generation | R-13 |
| The delete endpoints work with `accounts.open_user` patched to raise: no key is opened. (Not the KEK dependency: `current_user` resolves it for every route, to create first-time users.) | R-12 |
| Responses conform to `openapi.yaml`: `200` body against the inline schema, `422` and `404` against `Problem` | R-12, R-15 |
| With `caplog` at DEBUG over upload + all three delete kinds, no log record contains the test title, description or URL | R-15 |
| No token → `401 UNAUTHENTICATED` on both endpoints | R-15 |
| 5 000 items with 2 events each: `all: true` and a range covering half finish; time recorded in `CHANGELOG.md` | Plan risk |

### `tests/test_migrations.py`

| Test | Requirement |
|---|---|
| After all migrations, every foreign key whose referenced table is `content_items` has `confdeltype = 'c'` (cascade) in `pg_constraint` | R-8 |

## 3. Manual checks (Docker Compose, dev token, synthetic data)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Upload two items with the extension, then `POST /v1/items/delete {ids: [one]}` with curl | `200 {deletedCount: 1, archiveGeneration: n+1}`; the dashboard list shows one item | R-3, R-9 |
| M2 | Pause the network in the extension, capture a video (queued), delete all data with curl, resume the network | The extension's upload is rejected `STALE_GENERATION`, the queued item is dropped, the dashboard stays empty | R-9 |
| M3 | `DELETE /v1/items/<random uuid>` | `404`, then `GET /v1/settings` shows the same generation as before | R-6, Decision 2 |
| M4 | `POST /v1/items/delete {from: "2026-11-01", to: "2026-10-01"}` | `422`, body does not contain either date | R-1, R-15 |
| M5 | `docker compose logs api` after M1 to M4 | No titles, descriptions or URLs in the output | R-15 |

## 4. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-15)
- [x] All automated tests in section 2 written and passing (CI run 43714619928, 2026-11-15)
- [x] Manual checks run and recorded in `CHANGELOG.md` (2026-11-17)
- [x] `openapi.yaml` and NFR-8 documents state the first-capture rule (Decision 1, 2026-11-17); `server/README.md` lists the endpoints
- [x] Feature and top-level `CHANGELOG.md` entries written
- [x] CI green (PR #50)
