# BAC-42 – Account endpoints: plan

Requirements: `requirement.md` (R-1 … R-16). Proof: `validation.md`.
Estimate: 12 h. Each step ends with ruff and pytest green, as in CI (`server/README.md`).

## 1. Target layout

```
server/
  app/
    accounts.py              # deletion mark in current_user, tombstone check (R-1, R-7, R-9, R-10)
    firebase_accounts.py     # NEW: FirebaseAccounts protocol + Admin SDK adapter (R-5a, R-15)
    reconcile.py             # NEW: `python -m app.reconcile` (R-8, R-9 purge)
    config.py                # get_firebase_accounts, identity pepper (R-9, R-15)
    repo/users.py            # UserRow + email, created_at, deletion_requested_at; mark; delete (R-1, R-3, R-5c)
    repo/deleted_identities.py  # NEW: insert, exists, purge (R-9)
    services/privacy_service.py # delete_account (R-3 to R-7); deletion check under the lock (R-4)
    services/sync_service.py    # deletion check under the lock (R-4)
    api/routes.py            # GET /v1/me, DELETE /v1/account (R-1, R-2, R-7)
  migrations/
    006_account_deletion.up.sql / .down.sql   # deleted_identities table (R-9)
  tests/
    test_account_pg.py       # NEW: PostgreSQL tests for R-1 to R-14
    test_firebase_accounts.py  # NEW: adapter maps "user not found" to done (R-5a)
docs/design/api/openapi.yaml                     # 401 for marked accounts, retry rule (R-7)
docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio  # deleted_identities (storage-only)
```

## 2. Steps

### Step 1 – Migration and repository, test first (2 h)
`006_account_deletion`: `deleted_identities (identity_hash bytea PRIMARY KEY, deleted_at timestamptz NOT NULL DEFAULT now())`. `repo/users.py`: widen `UserRow` (`email`, `created_at`, `deletion_requested_at`); `mark_for_deletion` (sets the timestamp only if it is null, returns it); `delete_user`; `find_marked_for_update_skip_locked`. `repo/deleted_identities.py`: `insert`, `exists`, `purge_older_than`. The migration test covers up and down. (R-1, R-3, R-5c, R-8, R-9)

### Step 2 – Firebase adapter (1 h)
`FirebaseAccounts` protocol with `delete_user(uid)`. The Admin SDK adapter treats `UserNotFoundError` as success and raises on anything else. `config.get_firebase_accounts` is a FastAPI dependency, overridden with a fake in tests. The Admin SDK app is created with `httpTimeout` 10 s, so a hung call can't hold the row lock and connection for long. (R-5a, R-15)

### Step 3 – `delete_account`, test first (3 h)
In `privacy_service.delete_account(conn, kek, firebase, user, identity)`: the mark transaction (lock settings, mark), then (a) Firebase, (b) `destroy_user_key`, treating `KeyDestroyedError` as done, (c) one transaction for the tombstone and `DELETE FROM users`. Catch and log failures of (a) or (b) and return the mark time (R-6). The identity hash is HMAC-SHA256 under the pepper. (R-2 to R-6, R-9, R-12, R-14)

### Step 4 – Refuse marked and deleted accounts (2 h)
`current_user` refuses a marked row with `401`. A separate `current_user_for_deletion` dependency accepts a marked row, for `DELETE /v1/account` only (R-7). `get_or_create_user` checks the tombstone before inserting, and again inside the insert transaction after `deleted_identities.lock` (a `pg_advisory_xact_lock` on the identity hash), which step (c) also takes before writing the tombstone (R-9). The write paths re-check the mark after `lock_settings`, and a missing settings row becomes `401`, not `500` (R-4, R-10). Concurrency tests: delete racing an upload, and delete racing a first request (one connection each, as in the BAC-33 race tests).

### Step 5 – Routes and reconciler (1.5 h)
`GET /v1/me` and `DELETE /v1/account` in `api/routes.py`. `app/reconcile.py`: loops over the marked rows with `SKIP LOCKED`, runs steps (a) to (c) and purges tombstones older than 24 h. Test: crash after (a), and after (b) (a fake that raises), then the reconciler finishes. (R-1, R-2, R-7, R-8)

### Step 6 – Contract, design documents, docs (1.5 h)
In `openapi.yaml`, under `deleteAccount`: the `401` for marked accounts on other routes, the retry rule and a `503` if the mark can't be written. Data schema: the `deleted_identities` table (storage-only, so not in the class diagram). `server/README.md`: the reconcile command and `TOPICTRAIL_IDENTITY_PEPPER`. Top-level and feature `CHANGELOG.md` entries.

### Step 7 – Manual checks in the real runtime (1 h)
Run `validation.md` section 3 against Docker PostgreSQL and the real Firebase project `topictrail` with a throwaway test account. Record the results in `CHANGELOG.md`.

### Step 8 – `ACCOUNT_DELETED` for a deleted account (1 h, added 2026-11-28)
`repo/users.py` `account_gone()` returns `ApiError(401, "ACCOUNT_DELETED", …)`; `problems.py` gets the title. In `auth.py`, `UserNotFoundError` from `verify_id_token` raises its own exception (e.g. `FirebaseAccountGone`), which `require_firebase_identity` turns into the same `ACCOUNT_DELETED` problem; `InvalidIdTokenError` (revoked included) and `UserDisabledError` stay `UNAUTHENTICATED`. Tests first: the R-17 rows in `validation.md` (update the existing `401` assertions in `test_account_pg.py` to check the code). Then `openapi.yaml` (R-18) and a line in `server/README.md`. (R-17, R-18)

### Step 9 – Sign-up allow-list (1 h, added 2026-11-29, BAC-82)
`config.signup_allowed(email)` reads `TOPICTRAIL_SIGNUP_ALLOWLIST`; `accounts.get_or_create_user` calls it after the verified-email check and before the tombstone check and key provisioning, and raises `401 SIGNUP_CLOSED`. `problems.py` gets the title, `openapi.yaml` the code. `deploy.sh` passes the secret `topictrail-signup-allowlist` as `TOPICTRAIL_SIGNUP_ALLOWLIST` when it exists and grants `topictrail-api` access to it. README section "Who can sign up". Tests in `tests/test_signup.py`. The dashboard's `api.ts` and the extension's `syncClient.ts` map the code to its own message; in the extension `syncScheduler.ts` signs out with the notice `SIGNUP_CLOSED` instead of `SESSION_EXPIRED` (added 2026-12-02). (R-19)

## 3. Risks

| Risk | Handling |
|---|---|
| The BAC-45 branch also adds a migration (`003_…`) and changes `sync_service.py` | Pick the migration number when rebasing onto `main`; keep the `sync_service.py` change to one check after `lock_settings`. |
| Deleting a real Firebase account in a manual check is permanent | Use a throwaway test Google account only (M3). |
| The `firebase-admin` delete call can be slow or fail | Handled by R-6: the request still answers `202` and the reconciler finishes the job. |
| A live request keeps its `UserCipher` after the key is destroyed (BAC-29 R-13) | R-4 stops it from writing; reading during that window is accepted and documented. |
| The pepper is lost or rotated | Tombstones only matter for 24 h, so the worst case is the race window reopening once. Documented in the README. |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, and `openapi.yaml`, the data schema and the README match the code.
