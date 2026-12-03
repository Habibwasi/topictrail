# BAC-80 – Set the identity pepper in production: plan

Companion files: `requirement.md`, `validation.md`.

### Step 1 – Spec (this PR)

### Step 2 – Script and README (after PRs #110 and #111 merge)
In `server/deploy/env`, add `PEPPER_SECRET_NAME=topictrail-identity-pepper`. In `deploy.sh`, if the secret exists:
- grant `topictrail-api` `secretAccessor` on it;
- add `TOPICTRAIL_IDENTITY_PEPPER=$PEPPER_SECRET_NAME:latest` to the service's secrets and to the reconciler job's secrets, from one variable (R-3, R-4).

Otherwise print that the development pepper stays in use. `server/README.md` gets "Identity pepper (BAC-80)" with the owner's commands (R-5, R-6):

```sh
gcloud secrets create topictrail-identity-pepper --replication-policy=user-managed --locations=europe-west1 --project=topictrail
openssl rand -base64 48 | tr -d '\n' | gcloud secrets versions add topictrail-identity-pepper --data-file=- --project=topictrail
bash server/deploy/deploy.sh
```

Before running them, count the tombstones from the last 24 hours (R-6). After the deploy, the service log no longer shows "TOPICTRAIL_IDENTITY_PEPPER is not set". Changelog entries.

### Step 3 – Production (owner's approval)
The owner runs the README commands. The result (the log line gone and the count from R-6) goes in this folder's `CHANGELOG.md`, and Linear BAC-80 is closed.

## Risks

| Risk | Handling |
|---|---|
| The service and the reconciler use different peppers | Both get the secret from one variable in one deploy (R-3). The validation reads the deploy commands. |
| A deletion in the 24 hours before the switch | Counted first (R-6). If a deletion is pending, the switch waits a day. |
| The secret is lost or deleted | Same one-time effect as R-6 (R-7). Only project owners can delete the secret. |
