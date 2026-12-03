# BAC-80 – Set the identity pepper in production: requirements

Builds on: BAC-42 R-9 (deleted-identity tombstones), BAC-54 (the deploy scripts), BAC-63 finding S-3 (`docs/specs/BAC-63-security-review/findings.md`, in PR #97). Also touches BAC-79 (the reconciler job, PR #110) and BAC-82 (the allow-list secret, PR #111), which change the same lines of `deploy.sh`.
Companion files: `plan.md`, `validation.md`.

## 1. Goal

When an account is deleted, the server stores a tombstone: an HMAC of the Firebase issuer and UID under `TOPICTRAIL_IDENTITY_PEPPER`, never the UID itself (BAC-42 R-9). The tombstone stops a request whose token was checked just before the deletion from creating the account again. Production doesn't set the pepper, so the server uses the development pepper, which is in the public source code. Then anyone who can read `deleted_identities` and knows a UID can test whether that identity was deleted. UIDs can't be guessed, and the table holds no content, so the risk is low (S-3 "should-fix"), but the README says to set the pepper in every deployment.

## 2. Requirements

- **R-1** The pepper is a random value of at least 32 bytes, kept in Secret Manager as `topictrail-identity-pepper` in `europe-west1` (user-managed replication, like the database URL). It is never printed, committed or put in a plain environment variable.
- **R-2** Only `topictrail-api` can read the secret (`roles/secretmanager.secretAccessor` on that secret only).
- **R-3** Every process that reads or writes tombstones gets the same pepper from the same secret: the API service, and the reconciler job once BAC-79 adds it. The migrate job doesn't need it. If one of them used another pepper, its tombstones wouldn't match the other's, and the race guard would fail silently.
- **R-4** `deploy.sh` passes the secret only when it exists. Then it passes it to the service and the reconciler job together. If the secret is missing, it says so and deploys as before, with the development pepper and the existing warning in the log.
- **R-5** Creating the secret is the owner's step (BAC-63 S-3). `server/README.md` gives the command, which never prints the value.
- **R-6** The switch reopens the 24-hour race window once: tombstones written under the development pepper no longer match. This is accepted (BAC-42 R-9 and `config.py` say losing or changing the pepper only matters for deletions in the last 24 hours). Before the switch, `deleted_identities` for rows from the last 24 hours and records the count, not the rows. If there are any, the switch waits a day.
- **R-7** The pepper is never changed again without a new decision. Losing it has the same one-time effect as R-6.

## 3. Decisions (proposed)

1. **Optional in `deploy.sh`, like the allow-list** (R-4). A deploy before the owner's step keeps working. Rejected: failing the deploy without the secret, which would block every deploy until the owner acts.
2. **No start-up refusal in the app.** The app keeps warning when the pepper is missing, as BAC-42 decided, so local development and CI need nothing. Rejected: refusing to start with `gcp-kms` and no pepper, which would turn a missed secret into an outage.
3. **The code waits for PRs #110 and #111.** All three change the service's `--set-secrets` and the reconciler job, so the code step is stacked after they merge (R-3). Writing it now on top of both would mean resolving the same lines three times.
