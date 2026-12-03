# BAC-42 – Account endpoints: validation

How to prove each requirement in `requirement.md`. PostgreSQL tests cover the ordering, the races and crypto-shredding against the local KEK. Only manual checks can prove that real Firebase tokens stop working and that a real re-sign-up gets a new account.

## 1. Commands (same as CI)

```
cd server
ruff check .
ruff format --check .
pytest            # the PostgreSQL tests need BAC28_TEST_DATABASE_URL (CI provides it)
```

CI also builds the image and runs the migrations twice with `docker compose` (the `server-docker` job).

## 2. Automated tests

### `tests/test_account_pg.py`

| Test | Requirement |
|---|---|
| First `GET /v1/me` → `200 {id, email, createdAt}`; a second call returns the same `id` | R-1 |
| `GET /v1/me` on a marked account → `401` | R-1, R-7 |
| `DELETE /v1/account` → `202`; `users`, `user_settings`, `consent_records`, `content_items`, `engagement_events`, `upload_receipts` have 0 rows for that user | R-2, R-5 |
| `deletionRequestedAt` in the response equals the mark time stored before the row was deleted (fake clock or captured value) | R-2, R-3 |
| The Firebase fake records `delete_user(uid)` once, before the key is destroyed; the key is destroyed before the row is deleted (call order recorded by fakes) | R-5 |
| Upload holding the settings lock while the delete starts: the delete waits; the upload commits; the cascade then removes its item | R-3 |
| Upload that takes the settings lock after the mark → `401`, 0 items stored | R-4 |
| `PATCH /v1/settings` and `POST /v1/consent` after the mark → `401` | R-4, R-7 |
| Firebase fake raises → `202`; the row is still marked; the key still exists | R-6 |
| Key destruction raises → `202`; the row is still marked | R-6 |
| `DELETE /v1/account` again on a marked account → `202` with the same `deletionRequestedAt`; the deletion completes | R-7 |
| Reconciler after a crash after step (a): finishes (b) and (c); a second run does nothing | R-8 |
| Reconciler after the key step failed: finishes; no live key is left | R-8 |
| Two reconcilers at once (two connections): each account is processed once | R-8 |
| Tombstone present → a first request for that identity gets `401`, and no `users` row or key is created | R-9 |
| Delete racing a first request for the same identity (barrier as in the BAC-33 race tests): either the delete runs on the created account, or the request gets `401`; afterwards there is no `users` row and no live key | R-9, R-10 |
| A first request whose lookup and early tombstone check ran before another request's account was created and deleted → `401`; no `users` row, and the key it provisioned is destroyed (PR #52 review) | R-9 |
| A first request waits while a deletion holds the identity lock, then sees the committed tombstone → `401`, nothing created | R-9 |
| Tombstone 25 h old is purged by the reconciler; a 1 h old one is kept | R-9 |
| Request that loaded the user before the deletion and locks settings after it → `401`, not `500` | R-10 |
| After the deletion, a new identity with the same email → new UUID, new `kms_key_name` | R-11 |
| Copy `wrapped_data_key` and an item's `title_enc` before the deletion; afterwards `open_user` on the copy raises `KeyDestroyedError` | R-12 |
| Second user's items, settings and key are unchanged after the first user is deleted; their upload during the deletion succeeds | R-14 |
| The log records of a deletion contain no email, token or title (caplog) | R-15 |
| Marked account: `GET /v1/me`, `GET /v1/settings`, an upload → `401` with code `ACCOUNT_DELETED`; `DELETE /v1/account` still → `202` | R-17 |
| Tombstoned identity on a first request, and a request whose row was deleted mid-request (the R-9 and R-10 tests above) → code `ACCOUNT_DELETED` | R-17 |
| Unverified email on a first request, and an email that belongs to another account → code `UNAUTHENTICATED` | R-17 |

### `tests/test_signup.py` (added 2026-11-29)

| Test | Requirement |
|---|---|
| `signup_allowed`: unset or empty list → allowed with `local`, refused with `gcp-kms`; a list matches without case and ignores blanks; `*` allows anyone; a set list applies with `local` too | R-19 |
| An email off the list on a first request → `401 SIGNUP_CLOSED` (a valid `Problem`), no `users` row, no key created, no uid or email in the body | R-19 |
| `DELETE /v1/account` from an email off the list with no account → `401 SIGNUP_CLOSED`, nothing created | R-19 |
| An email on the list (other case) → `200`, account created | R-19 |
| An existing account still gets `200` after the list stops naming it | R-19 |

### Extension: `syncClient.test.ts`, `syncScheduler.test.ts`, `auth.test.ts`, `App.test.tsx` (added 2026-12-02)

| Test | Requirement |
|---|---|
| A second `401 SIGNUP_CLOSED` after the forced refresh fails with `SIGNUP_CLOSED`, not `SESSION_EXPIRED`, and keeps the queue | R-19 |
| The scheduler signs out once with the notice `SIGNUP_CLOSED` and schedules no retry; the queue is kept | R-19 |
| `expire('SIGNUP_CLOSED')` signs out and leaves that notice | R-19 |
| The sign-in screen with that notice says the account isn't allowed yet | R-19 |

### `tests/test_firebase_accounts.py`

| Test | Requirement |
|---|---|
| The account is deleted with the same Admin SDK app as the token check | R-5, R-15 |
| `UserNotFoundError` from the Admin SDK → success; any other `FirebaseError` → raised | R-5, R-15 |
| No `FIREBASE_PROJECT_ID` → `FirebaseAuthUnavailable` (the deletion stays marked) | R-6, R-15 |

### `tests/test_auth.py` (added 2026-11-28)

| Test | Requirement |
|---|---|
| The Admin SDK raises `UserNotFoundError` → `401` problem JSON with code `ACCOUNT_DELETED` | R-17 |
| `UserDisabledError`, `RevokedIdTokenError` and `InvalidIdTokenError` → `401` with code `UNAUTHENTICATED`; a missing bearer token too | R-17 |

### `tests/test_migrations.py`

| Test | Requirement |
|---|---|
| `006` up creates `deleted_identities`; down removes it | R-9 |

## 3. Manual checks (Docker PostgreSQL, Firebase project `topictrail`, a throwaway Google account)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Sign in to the dashboard with the test account; call `GET /v1/me` with its token | `200` with that email | R-1 |
| M2 | Upload one item from the extension, then `DELETE /v1/account` | `202 {deletionRequestedAt}`; the user is gone in the Firebase console; no rows in the database; the key file is replaced by `.destroyed` | R-2, R-5 |
| M3 | Reuse the same ID token from before M2 on `GET /v1/me` and `GET /v1/settings` | `401` both times, code `ACCOUNT_DELETED` (R-17, from 2026-11-28) | R-13, R-17 |
| M4 | Sign in again with the same Google account | New Firebase UID; `GET /v1/me` returns a new `id` | R-11 |
| M5 | Leave a deletion unfinished right after the mark: set `users.deletion_requested_at` by hand in SQL, the state a crash after step 1 leaves. Call `GET /v1/me`, then run `python -m app.reconcile` twice | `401` while marked; the first run finishes the deletion (row, key, Firebase account, tombstone); the second run finishes 0 | R-8 |
| M6 | Second test account signed in during M2 | Its settings and items are unaffected | R-14 |
| M7 | Production, after `deploy.sh` with the secret `topictrail-signup-allowlist`: sign in with a Google test user that is not on the list | `GET /v1/me` → `401 SIGNUP_CLOSED`; no new row in `users`; the listed accounts still work. `gcloud secrets get-iam-policy topictrail-signup-allowlist` grants only `topictrail-api` | R-19 |

## 4. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-15)
- [x] All automated tests in section 2 written and passing (CI, 2026-11-15 and 2026-11-17)
- [x] Manual checks M1–M6 run and recorded in `CHANGELOG.md` (2026-11-17, all passed)
- [x] `openapi.yaml`, the data schema and `server/README.md` updated
- [x] Feature and top-level `CHANGELOG.md` entries written
- [x] CI green (PR #52, run 44039777434, 2026-11-17)
