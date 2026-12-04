# BAC-85 – Tidy project IAM: plan

Companion files: `requirement.md`, `validation.md`.

### Step 1 – Script and README (code PR, stacked on this spec)
`setup.sh` grants `roles/cloudbuild.builds.builder` to the Compute account with `gcloud projects add-iam-policy-binding` (adding a binding that exists changes nothing). It then reads the project policy and prints a warning naming "Project IAM (BAC-85)" if the account still holds `roles/editor` (R-2). `server/README.md` gets that section with the removal, the check and the undo (R-3), and "Access you need" says which roles Cloud Build runs with. Changelog entries.

### Step 2 – Production
An Owner grants `roles/cloudbuild.builds.builder` to the Compute account, then removes `roles/editor` from it, with the README commands (R-1, R-3). The grant comes first, so builds never run without the roles they need. The same Owner removes the leftover BAC-47 `roles/firebaseauth.viewer` binding from the person's account, after checking that the account is still an owner (R-6). Then `deploy.sh` runs from main with a commit that has no image yet, so Cloud Build builds again (R-4). If the build fails on a permission, the undo goes back in at once and the error is recorded. The result and the owners by role (R-5) go in this folder's `CHANGELOG.md`, and Linear BAC-85 is closed.

## Risks

| Risk | Handling |
|---|---|
| A build step needs a permission the builder role lacks | The build fails with a permission error and no deploy happens; the undo restores Editor in one command, and the missing role is added to R-1 instead. |
| Something other than Cloud Build runs as the Compute account | Checked on 2026-12-04: the service, both jobs and both Scheduler jobs use `topictrail-api` or `topictrail-tasks`; Cloud Functions isn't enabled. Step 2 checks again before removing the role. |
| An owner isn't intended | Out of scope (R-5); raised on the pull request as its own change. |
