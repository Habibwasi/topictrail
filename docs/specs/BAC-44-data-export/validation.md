# BAC-44 – Data export: validation

How to prove each requirement in `requirement.md`. Automated tests cover the document shape, the SQL and decryption against real PostgreSQL, and the contract; manual checks cover the running Docker stack and a real download.

## 1. Commands (same as CI)

```
cd server
ruff check .
ruff format --check .
pytest                      # unit tests; PostgreSQL tests skip without the variable
BAC28_TEST_DATABASE_URL=postgresql://... pytest   # what the CI server job runs
```

## 2. Automated tests

### `tests/test_export_json.py` (no database)

| Test | Requirement |
|---|---|
| A document built from one profile, settings, two consent records, two items and three events has exactly the keys `formatVersion`, `exportedAt`, `user`, `settings`, `consentRecords`, `items`, `topics`, `summaries`; `formatVersion` is `1`; `topics` and `summaries` are `[]` | R-2, R-5 |
| An item has `description` (`null` when none) and `events`, and no `topicIds`, `urlHash`, `clientItemId` | R-2, R-5, R-6 |
| A `DWELL` event without `watchedSeconds` and `videoDurationSeconds` leaves both keys out (not `null`); a `WATCH_RATIO` event keeps them | R-4 |
| `real` values read back as `0.10000000149` come out as `0.1` (`engagementScore`, `observedValue`, `thresholdValue`, `scrollDepthRatio`), and `1234.56` as `1234.56` | R-7 |
| Times with a `+02:00` offset come out in UTC with `Z` | R-7 |
| `filename()` for `2026-11-23T23:30:00-02:00` is `topictrail-export-2026-11-24.json` (UTC date) | R-10 |
| `encode()` of a title `Københavns æbler – 東京` contains those characters as UTF-8, not `\u` escapes, and is indented by 2 spaces; `json.loads` of it gives the document back | R-10 |
| The built document validates against `Export` from `openapi.yaml` (after step 6) | R-1 |

### `tests/test_export_pg.py` (PostgreSQL, synthetic data)

| Test | Requirement |
|---|---|
| Alice gives consent, uploads 3 items (a video with a `WATCH_RATIO` event, an article with `DWELL` and `SCROLL_DEPTH` events, one with a description), `GET /v1/export` → `200`; the body parses as JSON and validates against `Export` | R-1, R-2 |
| The exported `sourceUrl`, `title` and `description` equal what was uploaded (normalized URL); `platform`, `platformItemId`, `contentType`, `capturedAt`, `lastCapturedAt`, `engagementScore` equal the stored row | R-2, R-9 |
| A URL captured twice (two uploads, BAC-33 merge) appears once, with both captures' events, earliest `capturedAt`, latest `lastCapturedAt` | R-2, R-4 |
| Items are oldest `capturedAt` first; events per item oldest `occurredAt` first; consent records oldest `givenAt` first | R-2, R-4 |
| `user` has Alice's `id`, `email`, `createdAt`; `settings` equals `GET /v1/settings`; `consentRecords` holds a revoked and the active record after a revoke and a new consent | R-2 |
| Alice and Bob both upload; Alice's export contains none of Bob's item IDs, titles or URLs, and Bob's none of Alice's | R-12 |
| `GET /v1/export?userId=<Bob's id>` as Alice → Alice's data only | R-12 |
| The raw response body contains no key named `urlHash`, `url_hash`, `clientItemId`, `client_item_id`, `wrappedDataKey`, `wrapped_data_key`, `kmsKeyName`, `kms_key_name`, `embedding`, `oauthSubject`, `oauth_subject`, and none of Alice's stored ciphertext or `url_hash` values (base64 and hex) | R-6 |
| After revoking consent (tracking paused, no active consent) the export still answers `200` with all items | R-3 |
| A new user with no items → `200`, `items: []`, and `accounts.open_user` patched to raise is never called | R-9 |
| With items, `open_user` is called exactly once per export (spy) | R-9 |
| A row whose `title` was overwritten in SQL with another row's ciphertext → `500 INTERNAL` problem JSON, no partial JSON body; the log record names the item ID and contains neither title | R-9, R-13, R-14 |
| `archiveGeneration`, settings `updatedAt` and the row counts of every table are the same before and after an export | R-8 |
| Snapshot: the export runs with a hook between reading items and reading events (monkeypatched) that deletes one of Alice's items in a second connection and commits; the file still contains that item with its events | R-8 |
| An upload for Alice started while an export holds its transaction open completes without waiting (no lock) | R-8 |
| Headers: `Content-Type` starts with `application/json`; `Content-Disposition` is `attachment; filename="topictrail-export-<UTC date>.json"`; `Cache-Control` is `private, no-store` | R-10 |
| The response is streamed (chunked, no `Content-Length` set by the app) and its joined chunks equal the document | R-11 |
| No token → `401 UNAUTHENTICATED` problem JSON | R-13 |
| With `caplog` at DEBUG over upload + export, no log record contains a test title, description or URL; one record matches `outcome=exported items=3 events=` | R-14 |
| 5 000 items with 2 events each: export finishes; time and size recorded in `CHANGELOG.md` | R-11 |

### `tests/test_api_contract.py`

| Test | Requirement |
|---|---|
| `Export` requires `formatVersion` (`1`), accepts empty `topics` and `summaries`, accepts an item with `description: null` | R-1, R-2, R-5 |
| `exportData` lists `200`, `401`, `429`, `500`, `503`; the `200` response declares `Content-Disposition` | R-10, R-13 |

## 3. Manual checks (Docker Compose, dev token, synthetic data)

Capture only test videos and pages. Use a fresh test account, never a personal one.

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Capture two YouTube videos and one web page with the extension, then `curl -sS -D headers.txt -H "Authorization: Bearer $TOKEN" http://127.0.0.1:8000/v1/export -o export.json` | `200`; `headers.txt` shows `Content-Disposition: attachment; filename="topictrail-export-<today UTC>.json"` and `Cache-Control: private, no-store` | R-1, R-10 |
| M2 | `python -m json.tool export.json > /dev/null` and open the file in a text editor | Parses; indented; the three titles and URLs are readable, not base64 | R-2, R-9, R-10 |
| M3 | `grep -i -E 'wrapped|kms|urlHash|url_hash|clientItemId|embedding|oauth' export.json` | No match | R-6 |
| M4 | Export as a second test account (another token) and compare | The second file has none of the first account's items, titles or URLs | R-12 |
| M5 | `GET /v1/settings` before and after M1 | Same `archiveGeneration` and `updatedAt` | R-8 |
| M6 | Revoke consent in the extension, export again | `200`, same items, `consentRecords` shows the record with `revokedAt` set | R-2, R-3 |
| M7 | Without the `Authorization` header | `401`, problem JSON | R-13 |
| M8 | In the dashboard (dev server, signed in), run in the browser console: `fetch('/v1/export', {headers: {Authorization: 'Bearer ' + token}})` and save the blob through an object URL | The browser saves `topictrail-export-<date>.json`, and the file matches M1's. Shows the BAC-59 button can do the same | R-10 |
| M9 | `docker compose logs api` after M1 to M8 | One `outcome=exported` line per export with counts only; no title, description or captured URL anywhere | R-14 |

## 4. Definition of done

- [x] Decisions in `requirement.md` confirmed by Habib (2026-11-24)
- [x] All automated tests in section 2 written and passing
- [x] Manual checks run and recorded in `CHANGELOG.md` (2026-11-24)
- [x] `openapi.yaml` has the `exportData` and `Export` changes (plan step 6); `server/README.md` lists the endpoint
- [x] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
