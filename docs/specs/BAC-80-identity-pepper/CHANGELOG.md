# BAC-80 – Set the identity pepper in production: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2027-01-01 — Production (plan step 3)

**Who:** Samuel.

**Why:** Plan step 3: production stops using the development pepper that is in the public code.

**What changed (production, project `topictrail`, `europe-west1`):**
- **Gate (R-6):** a reconciler run at 2027-01-01 15:52 UTC logged `reconcile gate: 0 accounts waiting for deletion, 0 tombstones from the last 24 h`. The hourly runs since 2026-12-31 09:30 logged the same.
- **Secret (R-1, R-5):** `topictrail-identity-pepper` created with user-managed replication in `europe-west1`. Version 1 (enabled) was added from `openssl rand -base64 48` piped into `gcloud secrets versions add --data-file=-`; the value was never printed or written to a file.
- **Deploy:** `bash server/deploy/deploy.sh` from main `a9786a01119f` printed "identity pepper from topictrail-identity-pepper". Revision `topictrail-api-00014-2t8` serves 100 % of traffic, and `/health` answers.
- **Checks (validation.md):**
  - `gcloud run services describe topictrail-api` and `gcloud run jobs describe topictrail-reconcile` both list `TOPICTRAIL_IDENTITY_PEPPER` from `topictrail-identity-pepper:latest` (R-3, R-4).
  - `gcloud secrets get-iam-policy` shows one binding: `roles/secretmanager.secretAccessor` for `topictrail-api` (R-2).
  - A reconciler run after the deploy (15:59 UTC) logged the same 0 and 0.

**Backup:** Git history. From now on, a deploy that can't read the secret stops (R-4).

---

## 2026-12-03 — Code (plan step 2)

**Who:** Samuel.

**Why:** Plan step 2, stacked on BAC-79 (PR #110), which adds the reconciler job. BAC-82 (PR #111) has merged.

**What changed:**
- `server/deploy/env`: `PEPPER_SECRET_NAME=topictrail-identity-pepper`.
- `deploy.sh`: before the service deploy it checks whether the secret has an enabled version and whether the deployed service already has `TOPICTRAIL_IDENTITY_PEPPER`. Usable: grant `topictrail-api` accessor and add one `pepper_secret` to both the service's and the reconciler job's `--set-secrets` (R-3). Not usable and no pepper in production: say so and deploy as before. Not usable but a pepper in production: stop (R-4). Only "Cannot find service" counts as no pepper in production, and only "not found" makes the secret not usable; any other failure of either lookup stops the deploy and shows gcloud's error.
- `app/reconcile.py`: `ReconcileResult` carries the number of accounts still waiting for deletion and of tombstones from the last 24 h; each run logs them on one `reconcile gate:` line, numbers only (R-6, Decision 3). The docstring points manual runs at the job (R-3). `repo/users.count_marked` and `repo/deleted_identities.count_recent` give the counts.
- `tests/test_account_pg.py`: the gate counts before and after a failed and a finished deletion, and the reconciler's own log lines hold no UID, user id or key name.
- `server/README.md`: the reconciler section says manual runs go through the job; a new "Identity pepper (BAC-80)" section with the owner's steps.

The secret doesn't exist yet, so production keeps the development pepper until plan step 3.

**Backup:** Git history.

## 2026-12-03 — Spec

**Who:** Samuel.

**Why:** BAC-63 finding S-3: production uses the development pepper from the public source code for the deleted-identity tombstones.

**What changed:** New `requirement.md`, `plan.md` and `validation.md`. Proposed decisions:
- the secret is optional in `deploy.sh` until the switch, and required after it;
- the app keeps warning instead of refusing to start;
- the reconciler logs two counts, so the owner can check the R-6 gate;
- the code waits for PRs #110 and #111, which change the same lines.

**Review fixes (same day):**
- A failed lookup can't switch production back to the development pepper.
- "Usable" means an enabled version.
- Manual reconciler runs go through the job.
- The switch waits until no deletion is pending.
- The checks use the deploy descriptions, not the log.
- R-2 names only the grant on the secret.
- Only "not found" for the service counts as no pepper in production.
- A deploy comes before the gate, so the job logs the counts.
- The gate reads the one counts line.
- The commands carry region and project.

**Backup:** Git history.
