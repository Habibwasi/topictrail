# BAC-85 – Tidy project IAM: validation

Companion files: `requirement.md`, `plan.md`.

| Check | How | Requirement |
|---|---|---|
| The Compute account has the builder role and no Editor | After step 2: `gcloud projects get-iam-policy topictrail --flatten=bindings --filter="bindings.members:864664110012-compute@developer.gserviceaccount.com" --format="value(bindings.role)"` prints `roles/cloudbuild.builds.builder` only | R-1 |
| The script grants and warns but doesn't remove | Read `setup.sh`: one `add-iam-policy-binding` for the builder role, and an Editor check that only prints; CI's shellcheck passes | R-2 |
| The README has the removal, the check and the undo | Read `server/README.md`, "Project IAM (BAC-85)" | R-3 |
| Deploys still work | After step 2: `deploy.sh` builds a new image (Cloud Build `SUCCESS`), and `/health` on the new revision answers 200 | R-4 |
| The BAC-47 grant is gone and only `topictrail-api` holds Firebase Authentication Viewer | After step 2: `gcloud projects get-iam-policy topictrail --flatten=bindings --filter="bindings.role:roles/firebaseauth.viewer" --format="value(bindings.members)"` prints only `serviceAccount:topictrail-api@topictrail.iam.gserviceaccount.com` | R-6 |
| Owners recorded without addresses and confirmed | This folder's `CHANGELOG.md` names each owner by role only; both people confirmed on the pull request | R-5 |

## Done when

- The spec and the code PR are merged.
- Step 2 is done and checked, with the result in `CHANGELOG.md`.
- Linear BAC-85 is closed with a link to the PR.
