# BAC-42 – Account endpoints: requirements

Builds on: BAC-28 (schema, `users.deletion_requested_at`), BAC-29 (`provision_user`, `destroy_user_key`, crypto-shredding), BAC-31 (Firebase token check), BAC-33 (account creation in `server/app/accounts.py`, the `user_settings` row lock).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

The signed-in user can see which account they are signed in as (`GET /v1/me`) and can delete their account (`DELETE /v1/account`). Deleting the account removes all their rows, destroys their key and deletes their Firebase account. After that, nothing they captured can be read again: not the live data, and not ciphertext copied into a backup before the delete (NFR-6).

What must never happen:
- a key is destroyed that belongs to an account the user did **not** delete;
- a deleted account comes back, or a request already in flight writes data after the delete;
- a crash halfway leaves a key or a Firebase account behind with no record that it still has to be removed.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-42 | Scope and done-when: ciphertext copied before deletion can't be decrypted; a concurrent delete and first request for the same identity is handled (cf. the PR #45 race); a token issued before deletion gets `401`. |
| `docs/design/api/openapi.yaml` | `GET /v1/me` (`getMe`) → `User {id, email, createdAt}`; `DELETE /v1/account` (`deleteAccount`) → `202 {deletionRequestedAt}`, "the token stops working immediately". |
| Class diagram v3 | `PrivacyService.deleteAccount(userId)`. |
| BAC-28 `requirement.md` | Creation and deletion for one identity must be serialised; never destroy a key that could belong to a committed account; reconcile after crashes; signing up again after deletion gets a new UUID and a new key; deletion must stop new work and drain in-flight requests **before** key destruction and row deletion. |
| BAC-29 `requirement.md` R-11 to R-13 | `destroy_user_key` makes `wrapped_data_key` impossible to open; a `UserCipher` already held by a live request keeps working until it is dropped, so callers must not keep one beyond a request. |
| BAC-33 `requirement.md` R-1, R-2, R-21 | The account creation path; uploads and generation changes take the `user_settings` row lock. |
| `server/migrations/001_initial.up.sql` | Every user table has `ON DELETE CASCADE` to `users`; `users.deletion_requested_at` exists, but nothing uses it yet. |
| `server/app/auth.py` | `verify_id_token(..., check_revoked=True)`: Firebase looks the user up on every request, so the tokens of a deleted Firebase user fail with `UserNotFoundError` and get `401`. |

### What the issue doesn't say (found while reading the code)

1. **The resurrection race.** A request whose token was verified just before the Firebase account was deleted can reach `get_or_create_user` after the `users` row is gone. Today that path would create a brand-new account, with a new key, for the deleted identity. Row locks can't stop this, because the row no longer exists. R-9 handles it.
2. **The order of the steps decides crash safety.** If the row is deleted first and the process dies, the key and the Firebase account are left behind with no record. So the `users` row, marked with `deletion_requested_at`, has to stay as the durable to-do record until the last step (R-5).
3. **Retrying the delete.** Once the account is marked, `current_user` would refuse the user. A client that retries `DELETE /v1/account` after a timeout would then get `401` even though the deletion hasn't finished. R-7 allows the retry.
4. **In-flight uploads.** An upload could read the user before the mark but take the settings lock after it, and would then still store items. The cascade would delete them later, but they shouldn't be written at all (R-4).
5. `UserRow` has no `email` or `created_at`, so `GET /v1/me` needs a wider read (R-1).

## 3. In scope

- `GET /v1/me`.
- `DELETE /v1/account` and `PrivacyService.delete_account`.
- Checking the deletion mark in `current_user` and in the upload, settings and consent write paths.
- A small Firebase account adapter (delete user), replaced by a fake in tests.
- A tombstone for deleted identities (R-9) and a migration for it.
- A reconciler, runnable as a command, that finishes deletions a crash left half-done.
- Updates to the OpenAPI contract, the data schema and the server README.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Dashboard "delete account" button and confirmation | BAC-59 |
| Cloud KMS key destruction (with its scheduled-destruction period) | BAC-47. This issue calls `destroy_user_key` on the local KEK through the same interface. |
| Sweeping orphaned keys from failed account **creation** (keys logged by BAC-33 R-2 that have no `users` row) | BAC-47, because it needs to list the keys in the key ring (decision 4) |
| Running the reconciler on a schedule (Cloud Scheduler or Cloud Tasks) | BAC-54 |
| Deleting one item, a date range or all data while keeping the account | BAC-43 |

## 5. Requirements

### `GET /v1/me`

- **R-1** `GET /v1/me` returns `200` with `{id, email, createdAt}` for the caller's account. On the first request it creates the account through the existing BAC-33 path (R-1 and R-2 there). An account marked for deletion gets `401`.

### `DELETE /v1/account`

- **R-2** `DELETE /v1/account` answers `202 {deletionRequestedAt}` once the account is deleted, or once it is marked and the remaining steps have been tried (R-6). `deletionRequestedAt` is the time of the mark.
- **R-3** Step 1, the mark: in one transaction, take the `user_settings` row lock (the BAC-33 R-21 lock), then set `users.deletion_requested_at = now()` if it isn't set yet. Uploads and settings writes hold the same lock, so every write already in progress commits before the mark, and no write that starts later can miss it.
- **R-4** After taking the `user_settings` lock, every write path (upload, settings, consent) reads `deletion_requested_at` again and refuses with `401` if it is set. Nothing is stored for a marked account.
- **R-5** After the mark, three steps run in this order, and each one can safely be run again: (a) delete the Firebase account (an account that is already deleted counts as done; each Firebase HTTP call times out after 10 s, because this step holds the row lock and a pooled connection); (b) destroy the user's KEK with `destroy_user_key` (a key that is already destroyed counts as done); (c) in one transaction, insert the identity tombstone (R-9) and delete the `users` row, which cascades to every user table. Until (c) commits, the marked row is the record that the deletion still has to be finished.
- **R-6** If step (a) or (b) fails, the request still answers `202`, because the mark is durable and the account can no longer be used. It logs only the failing step and the user ID, and leaves the row for the reconciler (R-8).
- **R-7** If an account that is already marked calls `DELETE /v1/account` again, the remaining steps run again and the answer is `202` with the original `deletionRequestedAt`. Every other `/v1` route refuses a marked account with `401`.
- **R-8** A reconciler (`python -m app.reconcile`) finds every marked `users` row and runs R-5 (a) to (c) for it. Each row is claimed with `FOR UPDATE SKIP LOCKED`, so two reconcilers, or a reconciler and a retried request, never work on the same account at the same time. It is safe to run any number of times.

### Keeping creation and deletion apart

- **R-9** When the `users` row is deleted, the same transaction writes a tombstone: a keyed hash of `(oauth_provider, oauth_subject)` and the deletion time. `get_or_create_user` refuses (`401`) to create an account for an identity that has a tombstone. Account creation and step (c) both take a transaction-level advisory lock on the identity hash; creation checks the tombstone again under that lock, in the transaction that inserts the row. So a first request whose earlier lookup and tombstone check ran before a deletion committed can't insert a new account after the row is gone (found in the PR #52 review). The reconciler removes tombstones older than 24 h. That is safe because Firebase ID tokens live at most 1 h and Firebase never reissues a deleted UID, so after that no valid token for the identity can reach the server (decision 3).
- **R-10** A request that read the user before the delete and reaches a database step after it (the row is gone, or the settings row can't be locked) gets `401`, not `500`, and creates nothing.
- **R-11** Signing up again with the same Google account after deletion creates a new account with a new UUID and a new key (Firebase gives the new sign-in a new UID).

### Proof of deletion

- **R-12** After deletion, ciphertext and the `wrapped_data_key` copied from the database before the deletion can't be decrypted with the server's KEK store (crypto-shredding, BAC-29 R-11).
- **R-13** After deletion, a token issued before the deletion gets `401` on every `/v1` route.
- **R-14** A deletion doesn't affect other users' rows, keys or requests.

### Code

- **R-15** The Firebase Admin calls live in one small module behind an interface that `delete_account` receives as a parameter, so tests can use a fake. Logs contain only step names and user IDs: never an email, a token or captured content.
- **R-16** Lint, type-check, tests and build pass (the `server/` CI job).

### Telling a deleted account from a bad token (added 2026-11-28)

Found in the review of PR #82: every `401` here has the code `UNAUTHENTICATED`, so a client can't tell "this account is deleted" from "this token was rejected". The dashboard (BAC-59 R-29) needs the difference so it never says an account was deleted when it wasn't.

- **R-17** A `401` that is caused by the account being gone carries the problem code `ACCOUNT_DELETED` (title "This account has been deleted"). That is: (i) every `account_gone()` refusal: a marked account on any route except `DELETE /v1/account` (R-1, R-4, R-7), a tombstoned identity (R-9) and a row deleted during the request (R-10); (ii) a token whose Firebase account no longer exists, i.e. `verify_id_token(check_revoked=True)` raises `UserNotFoundError` (R-5 step (a) done, R-13). Every other `401` keeps `UNAUTHENTICATED`: a missing, malformed, expired or revoked token, a disabled Firebase user, an unverified email, and an email that belongs to another account. The status stays `401` in every case, so clients that only look at the status behave as before. Case (ii) also covers a Firebase account deleted outside TopicTrail (e.g. in the Firebase console): no token can reach that `users` row again, so "deleted" is the right answer for the client, but its rows stay until someone deletes them; cleaning those up is out of scope.
- **R-18** `openapi.yaml` lists `ACCOUNT_DELETED` in the `Problem` codes and says which routes can return it (`GET /v1/me`, `DELETE /v1/account` and every other `/v1` route that needs a user). The extension needs no change: it doesn't know the code and falls back on the status (`kindFromStatus`, 401 → `UNAUTHENTICATED`).

### Who can sign up (added 2026-11-29, BAC-82)

BAC-63 finding S-5: any Google account that passes the consent screen got an account. The consent screen in Testing mode is one barrier; this is the second, in the server.

- **R-19** A first request creates an account only if the token's verified email is on the sign-up allow-list `TOPICTRAIL_SIGNUP_ALLOWLIST` (comma-separated, compared without case; `*` allows anyone). Otherwise it answers `401` with code `SIGNUP_CLOSED`, before a key is provisioned or a row written, and logs no email or UID. Unset or empty, the list allows anyone with the local KEK backend (Docker, CI, tests) and nobody with Cloud KMS, so production fails closed. It never refuses an account that already exists. It runs before the tombstone check (R-9), so a new identity off the list gets `SIGNUP_CLOSED` even if it was deleted in the last 24 h; `ACCOUNT_DELETED` (R-17) stays the answer for listed identities and for existing accounts. `DELETE /v1/account` from an identity with no account is refused the same way and creates nothing. Emails, not UIDs: signing up again after a deletion gives a new Firebase UID (R-11, M4). In production the list is the Secret Manager secret `topictrail-signup-allowlist`, with `topictrail-api` the only account granted on the secret itself (project owners can still read it), because the repository is public. `openapi.yaml` lists the code. The dashboard and the extension say "This Google account isn't allowed to use TopicTrail yet." for this code, not that the session expired; the extension signs out as for an expired session (BAC-32 R-10) and keeps the items waiting on the device.

## 6. Decisions (agreed 2026-11-15)

Habib agreed all five proposals on 2026-11-15; the alternatives are kept for the record.

1. **Run the deletion steps inside the request, not in a background job.** Proposed: run (a) to (c) synchronously and still answer `202`, as the contract says. Cloud Tasks isn't built yet, and the local KEK destroys a key at once. With Cloud KMS (BAC-47), the key is only *scheduled* for destruction, which is what the `202` already describes. Alternative: enqueue a Cloud Task and return immediately (this needs the BAC-54 infrastructure first).
2. **Order: Firebase account, then key, then rows.** Proposed as in R-5: the row stays as the to-do record until the end, and deleting the Firebase account first stops every token at once. Alternative: destroy the key first. That shreds the data a few hundred milliseconds sooner, but if the Firebase step then fails, the user is still signed in to an account whose data can't be read.
3. **An identity tombstone table (`deleted_identities`, storage-only, so in the schema only).** Proposed: store an HMAC-SHA256 of `issuer|uid` under a server-side key (`TOPICTRAIL_IDENTITY_PEPPER`), not the raw UID, and keep it for only 24 h. Alternative: no tombstone, and accept the race. A resurrected account would be empty and paused, but it would still be an account the user asked us to delete.
4. **Orphaned keys from account creation stay out of scope.** Sweeping keys that have no `users` row needs a "list keys" operation, and the KEK interface doesn't have one (BAC-29 R-12). Proposed: add it together with Cloud KMS in BAC-47. Alternative: add `list_keys` to the interface and the local store now.
5. **What starts the reconciler.** Proposed: only a command (`python -m app.reconcile`), which BAC-54 will schedule. Alternative: also run it when the app starts.
