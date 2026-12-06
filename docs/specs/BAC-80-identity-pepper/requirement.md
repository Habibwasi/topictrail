# BAC-80 – Set the identity pepper in production: requirements

Builds on: BAC-42 R-9 (deleted-identity tombstones), BAC-54 (the deploy scripts), BAC-63 finding S-3 (`docs/specs/BAC-63-security-review/findings.md`, in PR #97). Also touches BAC-79 (the reconciler job, PR #110) and BAC-82 (the allow-list secret, PR #111), which change the same lines of `deploy.sh`.
Companion files: `plan.md`, `validation.md`.

## 1. Goal

When an account is deleted, the server stores a tombstone: an HMAC of the Firebase issuer and UID under `TOPICTRAIL_IDENTITY_PEPPER`, never the UID itself (BAC-42 R-9). The tombstone stops a request whose token was checked just before the deletion from creating the account again. Production doesn't set the pepper, so the server uses the development pepper, which is in the public source code. Then anyone who can read `deleted_identities` and knows a UID can test whether that identity was deleted. UIDs can't be guessed, and the table holds no content, so the risk is low (S-3 "should-fix"), but the README says to set the pepper in every deployment.

## 2. Requirements

- **R-1** The pepper is a random value of at least 32 bytes, kept in Secret Manager as `topictrail-identity-pepper` in `europe-west1` (user-managed replication, like the database URL). It is never printed, committed or put in a plain environment variable.
- **R-2** The only grant on the secret itself is `roles/secretmanager.secretAccessor` for `topictrail-api`. Project owners keep the access they inherit from the project (BAC-85 reviews who they are).
- **R-3** Every process that reads or writes tombstones gets the same pepper from the same secret:
  - the API service;
  - the reconciler job, once BAC-79 adds it.

  After the switch, the reconciler runs against production only as that job (`gcloud run jobs execute`), never by hand with only `DATABASE_URL`. The migrate job doesn't need the pepper. If one process used another pepper, its tombstones wouldn't match the others', and the race guard would fail silently.
- **R-4** `deploy.sh` decides from two facts:
  - **The secret is usable:** it has at least one enabled version. Only "not found" makes it not usable; any other failure to list its versions stops the deploy, so a transient error can't postpone the switch to a later deploy that skips the gate (R-6). Then the deploy passes it to the service and the reconciler job, from one variable.
  - **The secret isn't usable, and production doesn't use a pepper yet:** the deployed service has no `TOPICTRAIL_IDENTITY_PEPPER`. Then the deploy says so and continues with the development pepper, as today.
  - **The secret isn't usable, but production already uses a pepper:** the deploy stops with an error. A failed lookup must never switch production back to the development pepper (R-7). So only a "not found" for the service (the first deploy) counts as no pepper in production; any other failure to describe the service stops the deploy.
- **R-5** Creating the secret is the owner's step (BAC-63 S-3). `server/README.md` gives the commands, which never print the value.
- **R-6** The switch reopens the 24-hour race window once: tombstones written under the development pepper no longer match. The service and the reconciler job are deployed one after the other, so for a short time they can use different peppers. So the switch happens only when the reconciler's last run reports:
  - no account waiting for deletion (`users.deletion_requested_at` set);
  - no tombstone from the last 24 hours.

  The counts, not the rows, go in this folder's `CHANGELOG.md`.
- **R-7** The pepper is never changed or removed again without a new decision. Losing it has the same one-time effect as R-6.

## 3. Decisions (proposed)

1. **Optional in `deploy.sh` until the switch, then required** (R-4). A deploy before the owner's step keeps working, and one after it can't quietly fall back. Rejected: always failing without the secret, which would block every deploy until the owner acts; always optional, which lets a failed lookup undo the switch.
2. **No start-up refusal in the app.** The app keeps warning when the pepper is missing, as BAC-42 decided, so local development and CI need nothing. Rejected: refusing to start with `gcp-kms` and no pepper, which would turn a missed secret into an outage.
3. **The reconciler logs two counts** (R-6): accounts waiting for deletion and tombstones from the last 24 hours, numbers only. The owner can then check the gate without a database session, because nobody knows the database password. Rejected: a manual SQL session.
4. **The code waits for PRs #110 and #111.** All three change the service's `--set-secrets` and the reconciler job, so the code step comes after they merge (R-3). Writing it now on top of both would mean resolving the same lines three times.
