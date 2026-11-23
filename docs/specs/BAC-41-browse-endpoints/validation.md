# BAC-41 – Browse endpoints: validation

How to prove each requirement in `requirement.md`. Unit tests cover the cursor and the query rules without a database; PostgreSQL tests cover ordering, paging, filters, isolation and decryption with the local key backend; contract tests compare real responses with `openapi.yaml`. Only the manual checks cover the dashboard, the extension and Cloud KMS.

## 1. Commands (same as CI)

```bash
cd server
ruff check . && ruff format --check .
pytest                       # PostgreSQL tests need DATABASE_URL (docker compose up -d db)
npx --yes @redocly/cli@2.72.1 lint ../docs/design/api/openapi.yaml
cd ../dashboard && npm ci && npm run lint && npm test && npm run build
```

## 2. Automated tests

### `tests/test_browse_cursor.py`

| Test | Requirement |
|---|---|
| `encode(2026-11-17T10:00:00.123456Z, id)` then `decode` gives the same time (to the microsecond, UTC) and ID | R-3 |
| Output starts with `v1.` and contains only URL-safe characters | R-3 |
| `decode` of `""`, `"v2.…"`, `"v1.!!!"`, a valid base64 of `"abc"`, a time of `"x"`, a year-10000 time, a bad UUID, 201 characters: each `422 VALIDATION_FAILED`, location `query.cursor`, message "Invalid cursor", body doesn't contain the input | R-3, R-16 |

### `tests/test_browse_query.py`

| Test | Requirement |
|---|---|
| `limit` absent → 25; `0`, `101`, `"x"` → `422` at `query.limit` | R-2 |
| `from=2026-11-01T00:00:00` (no offset) → `422`; `from=to` → `422`; `from` after `to` → `422`; `from` alone and `to` alone accepted | R-4 |
| `to=9999-12-31T23:00:00-12:00` (overflows on UTC conversion), `from=0001-01-01T00:00:00+14:00`, `from=1969-12-31T23:59:59Z`, `to=9999-01-01T00:00:01Z` → each `422` at `query.from` / `query.to`, message "Date out of range", body doesn't contain the value, never `500`; `from=1970-01-01T00:00:00Z` and `to=9999-01-01T00:00:00Z` accepted | R-4, R-16 |
| `contentType=PODCAST` → `422` | R-5 |
| `q=python` → `422`, message "Search is not available yet", body doesn't contain `python`; `topicId=<uuid>` → `422`, "Topics are not available yet" | R-8, R-16 |
| `mode=FUZZY` → `422`; `mode=KEYWORD` without `q` → `200`, same items as without `mode` | R-8 |

### `tests/test_browse_pg.py` (PostgreSQL, local key backend)

Fixture: user A with items uploaded through `POST /v1/sync/items` (so they are encrypted exactly as in production), with chosen `capturedAt` values; user B with one item.

| Test | Requirement |
|---|---|
| 3 items captured 10:00, 11:00, 12:00 → list returns 12:00, 11:00, 10:00 | R-1 |
| 2 items with the same `captured_at` → ordered by `id` descending, the same on every call | R-1 |
| 7 items, `limit=3` → pages of 3, 3, 1; `nextCursor` set, set, `null`; the 7 IDs each appear exactly once, in R-1 order | R-2, R-3, R-6 |
| Exactly 3 items, `limit=3` → one page, `nextCursor` `null` (no empty extra page) | R-3 |
| No items → `{"items": [], "nextCursor": null}` and the cipher factory is never called | R-3, R-11 |
| Page 1 taken, then a new item uploaded with a newer `capturedAt`, then page 2 → page 2 holds none of page 1 and not the new item; a new listing starts with the new item | R-6 |
| Item captured exactly at `from` → included; exactly at `to` → excluded; 1 µs before `from` → excluded | R-4 |
| Item first captured 1 Oct, captured again 15 Oct (merged by BAC-33 R-17): range 14–16 Oct excludes it; range 1–2 Oct includes it | R-4, Decision 1 |
| Item with an engagement event inside the range but `capturedAt` outside → excluded | R-4, Decision 1 |
| Every listed item's `capturedAt` lies in `[from, to)` (checked over all filter tests) | R-4, Decision 1 |
| Same item set, including the 1 Oct / 15 Oct item, listed by a range and then deleted by the same range (once BAC-43 is on the branch) → the deleted IDs equal the listed IDs | R-4, Decision 1 |
| `contentType=VIDEO` → only videos; combined with a range and paging → correct pages | R-5 |
| List item has exactly the R-7 keys: no `description`, `score`, `matchedChunk`, `topicIds`; `sourceUrl` and `title` equal the uploaded plaintext (proves the `field` literals match the ones used at upload) | R-7, R-11 |
| `engagementScore` uploaded as `0.1` comes back as `0.1`; times end in `Z` | R-12 |
| `GET /v1/items/{id}` → R-7 keys plus `description`; an item uploaded without description → `"description": null` | R-9 |
| `GET` of a random UUID and of user B's item ID as user A → both `404 NOT_FOUND`, identical bodies, cipher factory not called in either | R-10, R-15 |
| `GET /v1/items/not-a-uuid` and `GET /v1/items/delete` → `422`, and the response validates against `getItem`'s `422` in `openapi.yaml` | R-10, R-19 |
| User A's list never contains user B's item; user B's `nextCursor` used by A returns only A's items | R-15 |
| Row whose `title` is swapped with another row's ciphertext (associated data mismatch) → list and get answer `500 INTERNAL`; the log has `decrypt_failed` and the item ID, no title or URL | R-14, R-16 |
| Key service unavailable (fake KEK that raises `KeyServiceUnavailableError`) → `503 UNAVAILABLE` | R-16 |
| Both endpoints answer `Cache-Control: private, no-store` (on a branch where BAC-54's `no_store.py` exists) | R-13 |
| Log capture over all of the above: no uploaded title, URL, description or `q` value in any record | R-16 |
| `EXPLAIN` of the unfiltered list query mentions `content_items_user_captured` and no `Sort` node | R-17 |

### `tests/test_migrations.py`

| Test | Requirement |
|---|---|
| Up then down then up of all migrations succeeds; after up the index `content_items_user_captured` exists, after down it doesn't | R-17 |

### `tests/test_api_contract.py`

| Test | Requirement |
|---|---|
| A real list response (from the PostgreSQL fixture) validates against `ItemPage`; a real get response validates against `ContentItem` | R-7, R-9, R-19 |
| Every operation ID in `openapi.yaml` that the server claims (`searchItems`, `getItem`) is registered in the FastAPI app with the same method and path | R-19 |

## 3. Manual checks (local Docker stack: `docker compose up`, extension dev build, dashboard `npm run dev`)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Sign in to the extension, watch a YouTube video past the threshold, wait for the upload; open the dashboard and sign in with the same account | The video appears at the top with its title, `YOUTUBE` and today's date; "Open source" goes to the video | R-1, R-7, R-11 |
| M2 | Read an article past the threshold, reload the dashboard | The article appears above the video | R-1 |
| M3 | `curl -H "Authorization: Bearer $TOKEN" "localhost:8000/v1/items?limit=1"`, then again with the returned `cursor` | First the article, then the video, then `nextCursor: null` | R-2, R-3, R-6 |
| M4 | `curl … "/v1/items/<video id>"` | The video with its description | R-9 |
| M5 | Sign in to the dashboard with a second account | "No captured items yet."; `curl` of the first account's item ID with the second account's token → `404` | R-10, R-15 |
| M6 | `curl … "/v1/items?q=secretword"`, then read the API container log | `422` "Search is not available yet"; `secretword` appears nowhere in the log, which shows `GET /v1/items 422` | R-8, R-16 |
| M7 | Read the API container log after M1–M5 | Lines like `GET /v1/items 200`; no title or URL | R-16 |
| M8 | After merging into `habib/bac-54-integration` and deploying: open `https://topictrail.web.app` | The items captured with the production extension are listed | R-1, R-11 (Cloud KMS) |

## 4. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-17)
- [ ] All automated tests in section 2 written and passing
- [ ] Both endpoints match `openapi.yaml`; OpenAPI lint passes
- [ ] Manual checks M1–M8 run and recorded in `CHANGELOG.md`
- [ ] `openapi.yaml`, `server/README.md` and any other document stating the date-filter rule updated
- [ ] Feature `CHANGELOG.md` entry for the code, and a top-level `CHANGELOG.md` entry in the code pull request (the spec's top-level entry already exists)
- [ ] CI green
