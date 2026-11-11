# BAC-33 – Sync endpoints: plan

Requirements: `requirement.md` (R-1 … R-28). Proof: `validation.md`.
Estimate: 10 h (sprint task 10). Each step ends with `ruff check`, `ruff format --check` and `pytest` green.

## 1. Target layout

```
server/
  migrations/
    002_sync_fixes.up.sql      # text → description, continuation_time_sec DEFAULT 5 (R-3; Decision 2)
    002_sync_fixes.down.sql
  app/
    main.py                    # routers, problem handlers, body limit (R-24, R-26)
    config.py                  # DATABASE_URL, KEK directory, FIREBASE_PROJECT_ID
    db.py                      # connection pool, one transaction per request (R-13, R-20)
    problems.py                # Problem responses, validation errors without values (R-24, R-25)
    accounts.py                # get_or_create_user dependency (R-1 to R-3, R-23)
    sync/                      # plain rules, no DB or HTTP (R-27)
      urls.py                  #   normalize_url, normalize_host, is_excluded (R-6, R-15, R-16)
      checks.py                #   item_rejection_reason (R-15), engagement_score (R-19)
      defaults.py              #   default settings + excluded-site list (R-3)
    repo/                      # SQL, every query takes user_id (R-23)
      users.py                 #   users, user_settings
      consent.py               #   consent_records
      items.py                 #   content_items, engagement_events, upload_receipts
    services/
      sync_service.py          # upload_items (R-13 to R-22)
      privacy_service.py       # settings and consent: R-4 to R-10
    api/
      schemas.py               # Pydantic models matching openapi.yaml (R-11, R-12)
      routes.py                # the six routes
  tests/
    test_sync_urls.py, test_sync_checks.py              # unit (rules, defaults vs contract, R-27)
    test_problems.py                                    # errors, body limit, validation, log capture
    test_sync_pg.py                                     # PostgreSQL integration + contract checks
    conftest.py                                         # `pg` and `api` fixtures
    test_migrations.py                                  # adapted: counts migrations instead of assuming one
```

The names follow the class diagram: `SyncService.uploadItems`, `SyncService.getSettings`, `SyncService.saveConsent`, `PrivacyService.updateSettings`, `ConsentManager.revoke` (functions in `privacy_service.py`; consent and settings share one module because they share the settings-row lock).

## 2. Steps

### Step 0 – Branch and base (0.25 h)
Branch `habib/bac-33-sync-endpoints` from `origin/samuel/bac-31-token-verification` (contains BAC-28). Rebase onto `main` once #18 and #28 are merged (Decision 5). Done 2026-11-10 by merging `main` into the branch (keeps the CI history of draft PR #34).

### Step 1 – URL and check rules, test first (1.5 h)
`normalize_url` (R-16): lower-case scheme and host, drop the port if it's the default, drop the query and fragment, keep only `v` for `youtube.com/watch` (including `m.` and no-`www` hosts, written as `https://www.youtube.com/watch?v=<id>`), strip trailing `/` except on the root. `normalize_host` (R-6). `is_excluded(url, excluded_sites)`: the host equals a site or ends with `.` + site; first path segment (case-insensitive) in `{admin, wp-admin, login, signin, account, checkout, settings}`. `item_rejection_reason(item, server_generation, allowed_types, excluded_sites)` in the R-15 order. `engagement_score(content_type, events)` (R-19).

### Step 2 – Problem responses and body limit (0.75 h)
Exception handlers for `HTTPException`, `RequestValidationError` and unhandled errors → `Problem` with the right `code` (R-24). Validation errors keep only `loc` and `msg`, and the log line records only the location (R-25). A middleware rejects `Content-Length` > 5 MB and stops reading a chunked body once it passes 5 MB (R-26). The existing auth 401/503 now come out as problem+json.

### Step 3 – Migration 002 and DB access (1 h)
`002`: rename `content_items.text` → `description`; `continuation_time_sec SET DEFAULT 5` (Decision 2, R-3). Pool from `psycopg_pool` (new dependency). Request-scoped `transaction()` dependency: `READ COMMITTED`, commit before the response is built (R-20).

### Step 4 – User provisioning (1.5 h)
Extend `FirebaseIdentity` with `email` (verified claim, `email_verified` true). `get_or_create_user`: look up by `(issuer, uid)`. If there's no row: `provision_user` → insert `users` + `user_settings` with defaults (R-3) using `ON CONFLICT (oauth_provider, oauth_subject) DO NOTHING`. If nothing was inserted, another request won the race, so destroy the new key and re-read (R-2). On a commit that fails with an unknown outcome, keep the key and log `kms_key_name` only. Opens the `UserCipher` lazily, only for upload (R-22).

### Step 5 – Settings and consent endpoints (1.5 h)
`GET`/`PATCH /v1/settings` (R-4 to R-7), `GET`/`POST`/`DELETE /v1/consent` (R-8 to R-10). Writes take `SELECT … FROM user_settings WHERE user_id = %s FOR UPDATE` first (R-21). That lock also serializes concurrent consent POSTs, so `consent_one_active_per_user` can't be violated and no retry is needed.

### Step 6 – Upload (2.5 h)
In one transaction (R-13): lock settings `FOR UPDATE`; load the active consent; 403/409 if needed. Load receipts for all `clientItemId`s in the request (R-14). For each remaining item: rule check (R-15); normalize + `url_hash` (R-16); look up `(user_id, url_hash)`; insert new item with encrypted fields (R-22) or merge (R-17); insert events and the receipt (R-18). Items in the same request that share a URL use the row created earlier in the loop. Commit, then build the response (R-20). Locking the settings row per upload serializes one user's uploads, which is fine at extension volume (one queue per browser) and removes every duplicate race on receipts and `url_hash`.

### Step 7 – Contract, design documents, docs (0.5 h)
Contract test: every new route's responses validate against `openapi.yaml`. Update `openapi.yaml` (`engagementScore` wording for Decision 3; `403` on `PATCH /v1/settings` for Decision 4), the data schema and class diagram (`text` → `description`, Decision 2), and `server/README.md` (env vars, how to run the PG tests). Changelog entries.

### Step 8 – Manual checks against local Compose (0.5 h)
Run `validation.md` section 3 with `docker compose up`, a real Firebase test-account token, and `curl`. Record the results in `CHANGELOG.md`.

## 3. Risks

| Risk | Handling |
|---|---|
| PR #18 or #28 changes in review (schema, `FirebaseIdentity`) | Build on their branch heads; rebase after merge; migration 002 is kept separate, so 001 can still change |
| Samuel's review changes `FirebaseIdentity` or `auth.py` | Decision 1 keeps the change to one added field; rebase and adapt Step 4 |
| Per-user lock slows a large first sync | 100 items per request is the cap; measure in M7; per-item advisory locks are the fallback |
| Encrypting many fields is slow | One `UserCipher` per request, opened once; measured in M7 |
| Validation messages leak values | R-25 test sends a unique marker string in a title and URL, then searches logs and response bodies for it |
| Only a local KEK exists | Acceptable for synthetic data; Cloud KMS is out of scope and noted for BAC-34 |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green (including PostgreSQL), and `openapi.yaml`, the data schema and the class diagram agree with the code.
