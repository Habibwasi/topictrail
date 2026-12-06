# BAC-80 – Set the identity pepper in production: validation

Companion files: `requirement.md`, `plan.md`.

## 1. Automated tests (CI)

| Test | Requirement |
|---|---|
| A reconciler test: a run logs the number of accounts waiting for deletion and of tombstones from the last 24 hours, and no identity, hash or id | R-6, Decision 3 |
| shellcheck on the deploy scripts | R-4 |

## 2. Manual checks

| Check | How | Requirement |
|---|---|---|
| The secret is in `europe-west1`, user-managed, and its value was never printed | The README commands; `gcloud secrets describe topictrail-identity-pepper --project=topictrail` shows the replication | R-1, R-5 |
| The only grant on the secret is `topictrail-api` | `gcloud secrets get-iam-policy topictrail-identity-pepper --project=topictrail` | R-2 |
| The service and the reconciler job use the secret | Read `deploy.sh`: one variable in both `--set-secrets`. After the deploy, `gcloud run services describe topictrail-api --region=europe-west1 --project=topictrail` and `gcloud run jobs describe topictrail-reconcile --region=europe-west1 --project=topictrail` both list `TOPICTRAIL_IDENTITY_PEPPER` from `topictrail-identity-pepper` | R-3, R-4 |
| A failed lookup can't undo the switch | Read `deploy.sh`: when the secret has no enabled version, or can't be read, and the service already has the pepper, the deploy dies | R-4, R-7 |
| A failed describe of the service stops the deploy | Read `deploy.sh`: only "not found" counts as no pepper in production | R-4, R-7 |
| A failed secret lookup other than "not found" stops the deploy | Read `deploy.sh` | R-4, R-6 |
| Before the switch, the deploy still works without the secret | Read `deploy.sh`: when the secret isn't usable and the service has no pepper, it prints a message and deploys as before | R-4 |
| Manual reconciler runs go through the job | Read `server/README.md` and the `app/reconcile.py` docstring | R-3 |
| The gate held | The reconciler's counts from just before the switch (both 0), in `CHANGELOG.md` | R-6 |

## 3. Done when

- The spec and code PRs are merged.
- The owner's step is done and checked, with the counts in `CHANGELOG.md`.
- Linear BAC-80 is closed with a link to the PRs.
