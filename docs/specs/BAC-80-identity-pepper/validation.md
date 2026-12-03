# BAC-80 – Set the identity pepper in production: validation

Companion files: `requirement.md`, `plan.md`.

| Check | How | Requirement |
|---|---|---|
| The secret is in `europe-west1`, user-managed, and its value was never printed | The README commands; `gcloud secrets describe` shows the replication | R-1, R-5 |
| Only `topictrail-api` reads it | `gcloud secrets get-iam-policy topictrail-identity-pepper` | R-2 |
| The service and the reconciler job get the same secret | Read `deploy.sh`: one variable used by both `--set-secrets`; after the deploy, `gcloud run services describe` and `gcloud run jobs describe` both list it | R-3 |
| Without the secret, the deploy still works | Read `deploy.sh`: the missing branch prints a message and leaves the secrets as before; CI's shellcheck passes | R-4 |
| The development pepper is no longer used | After the deploy, the service log has no "TOPICTRAIL_IDENTITY_PEPPER is not set" | R-1 |
| The race window was checked | The count of tombstones from the last 24 hours, in `CHANGELOG.md` | R-6 |

## Done when

- The spec and code PRs are merged.
- The owner's step is done and checked, with the result in `CHANGELOG.md`.
- Linear BAC-80 is closed with a link to the PRs.
