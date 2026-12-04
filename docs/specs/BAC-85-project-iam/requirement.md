# BAC-85 – Tidy project IAM: requirements

Builds on: BAC-63 finding S-12 (`docs/specs/BAC-63-security-review/findings.md` section 7.3, in PR #97), BAC-54 (the deploy scripts).
Companion files: `plan.md`, `validation.md`.

## 1. Goal

Two things in the project's IAM policy give more access than the work needs (S-12):

- The Compute Engine default service account (`864664110012-compute@developer.gserviceaccount.com`) holds the project-wide `roles/editor`. Google grants that by default. Cloud Build runs as this account (every build in `europe-west1` so far did). Nothing else does: the API service, the migrate and reconcile jobs run as `topictrail-api`, and both Scheduler jobs sign as `topictrail-tasks` (checked 2026-12-04). Editor lets anything that runs as it change most resources in the project, such as Cloud Run services, Cloud SQL settings and storage buckets, far beyond building an image. (It holds no key decryption and no secret access, BAC-63 section 7.3.)
- Three Google accounts hold `roles/owner`. Owners can read the data and the keys by design. Two of them are team accounts on the sign-up allow-list (BAC-82); the third is not.
- One person's account still holds `roles/firebaseauth.viewer` on the project: the temporary grant from the BAC-47 live test (M6), which was to be removed after the checks (BAC-47 `CHANGELOG.md`, `OVERVIEW.md`). That account is also an owner, so the grant gives it nothing, but it is a leftover that makes the policy harder to read.

## 2. Requirements

- **R-1** The account Cloud Build runs as holds `roles/cloudbuild.builds.builder` at project level and no `roles/editor`. That role covers what a build does here: read the source from the staging bucket, write build logs, and push the image to Artifact Registry.
- **R-2** `server/deploy/setup.sh` grants `roles/cloudbuild.builds.builder` to the Compute account if it is missing. If the account still holds `roles/editor`, the script prints a warning that names the README section. It doesn't remove the role itself, so a re-run changes only what is missing (BAC-54 R-22).
- **R-3** `server/README.md` has a section "Project IAM (BAC-85)" with the command that removes Editor from the Compute account, the check, and the undo (one command that grants it again). The production change is made by an Owner with that command.
- **R-4** After the change, `server/deploy/deploy.sh` still builds and deploys: Cloud Build succeeds, and the new revision answers `/health` with 200.
- **R-5** The owners are recorded in this folder's `CHANGELOG.md` by role (team member or not) and never by address, since the repository is public. Samuel and Habib confirm on the pull request that each owner is intended. Removing an owner isn't part of this issue: if one turns out not to be intended, that is a separate change with its own approval.
- **R-6** The temporary BAC-47 grant of `roles/firebaseauth.viewer` to a person's account is removed. `topictrail-api` keeps its own `roles/firebaseauth.viewer` (BAC-54 R-4). The removal is made only while that account is still an owner, so no one loses access; the undo is one command.

## 3. Decisions (proposed; please confirm on the pull request)

1. **Grant `roles/cloudbuild.builds.builder` to the Compute account instead of creating a build service account** (R-1). A dedicated account (`topictrail-build`) would also need `--service-account` and a logs bucket or logging option on every `gcloud builds submit`, and deployers would need act-as on one more account. The Compute account is used by Cloud Build only, so removing Editor from it gives the same result with one grant. Rejected: a dedicated build account.
2. **The script warns and doesn't remove Editor** (R-2), as in BAC-84: a script meant to create missing resources shouldn't change production access on a re-run.
3. **Owners stay as they are in this issue** (R-5). Removing a person's access needs that person's and the team's agreement; tightening the service account doesn't.
