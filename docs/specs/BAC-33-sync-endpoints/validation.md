# BAC-33 – Sync endpoints: validation

How to prove each requirement in `requirement.md`. Unit tests cover the plain rules. PostgreSQL integration tests cover transactions, locking, idempotency and encryption, with Firebase mocked through a FastAPI dependency override. Only the manual checks cover a real Firebase token and the Compose setup.

## 1. Commands (same as CI)

```
cd server
pip install -e ".[dev]"
ruff check . && ruff format --check .
docker compose up -d db            # from the repo root; PG tests skip without TEST_DATABASE_URL
TEST_DATABASE_URL=postgresql://... pytest
```

## 2. Automated tests

### `tests/test_sync_urls.py` (unit)

| Test | Requirement |
|---|---|
| `HTTPS://Example.COM/a/b/?q=x#f` → `https://example.com/a/b` | R-16 |
| `https://m.youtube.com/watch?v=abc&t=30&list=L` → `https://www.youtube.com/watch?v=abc` | R-16 |
| `https://example.com/` stays `https://example.com/` (root keeps its slash) | R-16 |
| `" MyBank.COM. "` → `mybank.com`; `https://mybank.com/x` → 422; duplicate entries collapse to one | R-6 |
| `excludedSites=[mybank.com]`: `mybank.com` and `web.mybank.com` excluded; `notmybank.com` not | R-15 |
| `/account/billing` excluded; `/accounting-basics` and `/blog/login` not; `/LOGIN` excluded | R-15 |

### `tests/test_sync_checks.py` (unit)

| Test | Requirement |
|---|---|
| Item gen 2, server gen 3 → `STALE_GENERATION`, even when its type is also not allowed (order) | R-15 |
| Gen equal, `ARTICLE`, consent `[VIDEO]` → `CONTENT_TYPE_NOT_ALLOWED` | R-15 |
| Gen equal, type allowed, host `mail.google.com` → `SITE_EXCLUDED` | R-15 |
| Gen equal, allowed, not excluded → `None` | R-15 |
| Item gen 4, server gen 3 → validation error | R-15 |
| VIDEO with WATCH_RATIO 0.25 and 0.4 → score 0.4; ARTICLE with SCROLL_DEPTH 0.7 and DWELL 30 → 0.7; ARTICLE with only DWELL → 0 | R-19 |
| WATCH_RATIO watched 150, duration 600, observed 0.25 → valid; observed 0.3 → 422 | R-12 |

### `tests/test_problems.py`

| Test | Requirement |
|---|---|
| Missing token → 401, `content-type: application/problem+json`, `code: UNAUTHENTICATED` | R-24 |
| Upload with title `MARKER-7f3a` and invalid `capturedAt` → 422 with `errors[0].location`; `MARKER-7f3a` appears neither in the body nor in captured logs | R-24, R-25 |
| A route that raises with `MARKER-7f3a` in scope → 500 `INTERNAL`; marker not in body or logs | R-25 |
| 5 MB + 1 byte body → 413 `PAYLOAD_TOO_LARGE`; chunked body without `Content-Length` over 5 MB → 413 | R-26 |

### `tests/test_sync_pg.py` – accounts

| Test | Requirement |
|---|---|
| First request creates one `users` and one `user_settings` row with threshold 0.1, continuation 5, the 24 default sites, paused, gen 0, no consent | R-1, R-3 |
| Second request with the same identity creates nothing new | R-1 |
| Same email, different `uid` → not matched to the existing user; 401, and the new key is destroyed | R-1, R-23 |
| 10 concurrent first requests → 1 user; the 9 extra keys are destroyed (local KEK directory holds 1 key) | R-2 |
| A first request whose race is lost on the `users.email` index (winner with the same identity commits first) → 200 with the winner's account; its own key destroyed | R-2 |
| Token without `email` or with `email_verified: false` → 401 | R-1 |

### `tests/test_sync_pg.py` – settings

| Test | Requirement |
|---|---|
| `GET` returns defaults; matches `UserSettings` in `openapi.yaml` | R-4 |
| `PATCH {engagementThreshold: 0.2}` changes only that field and `updatedAt` | R-5 |
| `PATCH {excludedSites: ["a.com"]}` replaces the list (default sites gone) | R-5, R-6 |
| `PATCH {}`, `{archiveGeneration: 9}`, `{engagementThreshold: 1.5}`, `{foo: 1}` → 422 each | R-5 |
| `PATCH {trackingPaused: false}` without consent → 403 `CONSENT_REQUIRED`; with consent → 200 | R-7 |
| User A's PATCH doesn't change user B's settings | R-23 |

### `tests/test_sync_pg.py` – consent

| Test | Requirement |
|---|---|
| `GET` before consent → `{active: null}` | R-8 |
| `POST` → 201; `GET` returns it; a second `POST` revokes the first (`revokedAt` set) and exactly one is active; gen and paused unchanged | R-9 |
| `POST {allowedTypes: []}` and `{allowedTypes: [VIDEO, VIDEO]}` → 422 | R-9 |
| `DELETE` → active revoked, paused true, gen +1, returns settings | R-10 |
| `DELETE` with no consent → 200, paused, gen +1 | R-10 |

### `tests/test_sync_pg.py` – upload

| Test | Requirement |
|---|---|
| No consent → 403; paused → 409; in both cases no rows in `content_items`, `engagement_events`, `upload_receipts` | R-13 |
| 101 items, 0 items, 51 events, YOUTUBE without `platformItemId`, WATCH_RATIO without duration → 422, nothing stored | R-11 |
| One valid VIDEO → `acceptedIds = [id]`, `rejected = []`, `archiveGeneration` = server's; 1 item, 1 event, 1 receipt | R-17, R-18, R-20 |
| Same request sent again → same response; still 1 item, 1 event, 1 receipt; `lastCapturedAt` unchanged | R-14 |
| Same `clientItemId`, different title, sent again → accepted; stored title unchanged | R-14, R-17 |
| New `clientItemId`, same URL (`?t=30` added), later time, ratio 0.6 → still 1 item, 2 events, 2 receipts; `lastCapturedAt` = later; score 0.6. Then ratio 0.3 → score stays 0.6 | R-16, R-17, R-19 |
| One request with two items for the same URL → 1 item, 2 events, both accepted | R-18 |
| One request with the same `clientItemId` twice → reported once | R-20 |
| Mixed request: stale, wrong type, excluded site, `/login` page, valid → 1 accepted, 4 rejected with the right reasons; every input ID appears exactly once | R-15, R-20 |
| `DELETE /v1/consent`, give consent, unpause, upload the old item (old gen) → `STALE_GENERATION` | R-10, R-15 |
| Upload while a concurrent `DELETE /v1/consent` raises the gen: the upload either finishes first (accepted) or sees the new gen (rejected), never a mix | R-21 |
| Commit forced to fail (fault-injected connection) → 5xx; nothing stored; no `acceptedIds` sent | R-20 |
| DB row: `source_url`, `title`, `description` don't contain the plaintext bytes; decrypting with the user's cipher and the right associated data gives the plaintext; the wrong row ID fails | R-22 |
| `url_hash` equals `UserCipher.url_hash(normalized URL)`; two users with the same URL have different hashes | R-22, R-23 |
| User B uploading user A's `clientItemId` creates B's own item; A's rows untouched | R-23 |

### Contract checks (`conforms()` in `tests/test_sync_pg.py`, `tests/test_sync_checks.py`)

| Test | Requirement |
|---|---|
| `UserSettings`, `ConsentRecord` and `UploadResponse` bodies validate against their `openapi.yaml` schemas | R-4 to R-20 |
| Default `excludedSites` and `continuationTimeSec` equal the contract's defaults | R-3 |

### Code checks

| Check | Requirement |
|---|---|
| `app/sync/` imports neither `psycopg` nor `fastapi` (`test_sync_checks.py` reads the imports) | R-27 |
| CI jobs green, including PostgreSQL | R-28 |

## 3. Manual checks (local Compose, real Firebase test account, `curl`)

Setup: `docker compose up`, `FIREBASE_PROJECT_ID=topictrail`, an ID token for a test Google account (from the extension's dev build, BAC-32), `TOKEN=…`.

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | `GET /v1/settings` with the token for a new account | 200, defaults; one new `users` row with a key name; local KEK directory has its key | R-1, R-3, R-4 |
| M2 | `GET /v1/settings` with a token whose last character is changed | 401 problem+json, `UNAUTHENTICATED` | R-24 |
| M3 | Upload one item before consent | 403 `CONSENT_REQUIRED`; nothing stored | R-13 |
| M4 | `POST /v1/consent`, `PATCH trackingPaused=false`, upload the example item from `openapi.yaml` | 200, ID in `acceptedIds`; `psql` shows a `content_items` row with unreadable `title` | R-9, R-17, R-22 |
| M5 | Repeat the exact same upload | Same response; row counts unchanged | R-14 |
| M6 | `DELETE /v1/consent`, then upload | 403 `CONSENT_REQUIRED` (consent is checked before pause); after consenting again: 409 `TRACKING_PAUSED` (revoking paused it); after unpausing, the old item → `STALE_GENERATION` | R-10, R-15 |
| M7 | Upload 100 items in one request | 200 within 2 s locally; record the time | R-13 (performance risk) |
| M8 | Run M4 with a marker title, then `docker compose logs api \| grep MARKER` | No match | R-25 |
| M9 | Upload an item on `https://mail.google.com/x` and one on `https://example.com/checkout` | Both `SITE_EXCLUDED`; nothing stored | R-15 |

## 4. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-10)
- [ ] Samuel has reviewed the spec PR (Decision 1 extends his `FirebaseIdentity`)
- [x] PR #18 and PR #28 merged; `main` merged into the branch (2026-11-10)
- [x] All automated tests in section 2 written and passing (CI 2026-11-10: 164 passed)
- [ ] Manual checks M1–M9 run and recorded in `CHANGELOG.md`
- [ ] `openapi.yaml`, data schema, class diagram and `server/README.md` updated
- [ ] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
