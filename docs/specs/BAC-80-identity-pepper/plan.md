# BAC-80 – Set the identity pepper in production: plan

Companion files: `requirement.md`, `validation.md`.

### Step 1 – Spec (this PR)

### Step 2 – Script, reconciler counts and README (after PRs #110 and #111 merge)
- **`server/deploy/env`:** add `PEPPER_SECRET_NAME=topictrail-identity-pepper`.
- **`deploy.sh`, before the service deploy:**
  - Check whether the secret is usable: `g secrets versions list "$PEPPER_SECRET_NAME" --filter=state:enabled --limit=1 --format='value(name)'` prints something.
  - Check whether production already uses a pepper: `g run services describe "$SERVICE"` lists `TOPICTRAIL_IDENTITY_PEPPER`.
  - Then follow R-4:
    - **usable:** grant `topictrail-api` `secretAccessor` on the secret, and add `TOPICTRAIL_IDENTITY_PEPPER=$PEPPER_SECRET_NAME:latest` to one variable used by both the service's and the reconciler job's `--set-secrets` (R-3);
    - **not usable, no pepper in production:** print that the development pepper stays in use;
    - **not usable, pepper in production:** `die`.
  - Only "not found" from the secret lookup counts as not usable; any other lookup failure stops the deploy, so a transient error can't delay the switch past its gate (R-6). (Changed in the code review.) Only "not found" from `services describe` counts as no pepper in production; any other failure there stops the deploy. So a failed lookup can only stop the deploy, never undo the switch.
- **`app/reconcile.py`:** each run logs one line starting `reconcile gate:` with the number of accounts waiting for deletion and of tombstones from the last 24 hours, numbers only (Decision 3), with a test. Its docstring points manual runs at the job (R-3).
- **`server/README.md`:**
  - Line 30: after the switch, run the reconciler only through `gcloud run jobs execute topictrail-reconcile` (R-3).
  - A new section, "Identity pepper (BAC-80)", with the owner's steps (R-5, R-6):

```sh
# 0. Deploy once before the secret exists, so the reconciler job has the code that logs the counts.
bash server/deploy/deploy.sh
# 1. The gate (R-6): the run must log 0 waiting and 0 tombstones in the last 24 h.
gcloud run jobs execute topictrail-reconcile --region=europe-west1 --project=topictrail --wait
gcloud logging read 'resource.type="cloud_run_job" AND resource.labels.job_name="topictrail-reconcile" AND textPayload:"reconcile gate:"' --project=topictrail --limit=1 --format='value(textPayload)'
# 2. The secret; the value is never printed.
gcloud secrets create topictrail-identity-pepper --replication-policy=user-managed --locations=europe-west1 --project=topictrail
openssl rand -base64 48 | tr -d '\n' | gcloud secrets versions add topictrail-identity-pepper --data-file=- --project=topictrail
# 3. The deploy passes it to the service and the reconciler job.
bash server/deploy/deploy.sh
```

- Changelog entries.

### Step 3 – Production (owner's approval)
The owner runs the README steps, starting with the deploy in step 0. Both `describe` commands then show the secret (`validation.md`). The two counts go in this folder's `CHANGELOG.md`, and Linear BAC-80 is closed.

## Risks

| Risk | Handling |
|---|---|
| The service and the reconciler use different peppers | One variable for both `--set-secrets` (R-3). They are deployed a few minutes apart, so the switch happens only with no deletion pending and no tombstone from the last 24 hours (R-6). |
| A later deploy can't read the secret | It stops instead of going back to the development pepper (R-4). |
| A manual reconciler run without the pepper | After the switch, the README allows only the job (R-3). |
| The secret is lost or deleted | Same one-time effect as R-6 (R-7). Only project owners can delete the secret. |
