# BAC-85 – Tidy project IAM: change log

Newest entries at the top.

## 2026-12-07 — Step 2 in production

**Who:** Samuel.

**Why:** Plan step 2 (R-1, R-4, R-5, R-6).

**What changed:**
- 09:06 UTC: the Compute account was granted `roles/cloudbuild.builds.builder`, and `roles/editor` was removed from it, with the README commands. The check now prints `roles/cloudbuild.builds.builder` only (R-1). Before removing it, I checked that nothing else runs as that account: the service and both Cloud Run jobs run as `topictrail-api`, the two Scheduler jobs as `topictrail-tasks`, and there is no App Engine app and no Compute Engine.
- The leftover BAC-47 `roles/firebaseauth.viewer` binding was removed from a person's account that is still an owner. Only `serviceAccount:topictrail-api@…` holds the role now (R-6).
- R-4, build: after 10 minutes, Cloud Build built `main` (`b9ae01e80e82`) as the Compute account. Build `f2a8c090` reported `SUCCESS` in 3 min 51 s, and the image is in Artifact Registry. The deploy half of R-4 (a new revision answering `/health`) waits until both BAC-65 search sessions are done, because nothing is deployed during the evaluation (BAC-65 R-14, BAC-18). The next `deploy.sh` reuses this image.
- R-5, owners by role: three accounts hold `roles/owner`: Samuel's, Habib's, and a third account that looks like Habib's second account. Habib confirms on the pull request. No owner was changed.
- Undo: `add-iam-policy-binding` with `roles/editor` for the Compute account, or with `roles/firebaseauth.viewer` for the person's account (README "Project IAM (BAC-85)").

**Backup:** Git history; the IAM policy from before the change was saved locally and is not committed, since it contains addresses.

## 2026-12-04 — BAC-85: the Cloud Build account gets the builder role (plan step 1)

**Who:** Samuel.

**Why:** BAC-85 plan step 1 (BAC-63 finding S-12): Cloud Build runs as the Compute account, which holds the project-wide Editor role.

**What changed:**
- `server/deploy/setup.sh` grants `roles/cloudbuild.builds.builder` to the Compute account and warns while it still holds `roles/editor`; it doesn't remove Editor (R-2).
- `server/README.md` gains "Project IAM (BAC-85)" with the removal, the check and the undo (R-3) and the removal of the BAC-47 grant (R-6), and "Access you need" points to it.

**Backup:** Git history.

## 2026-12-04 — Spec: the leftover BAC-47 grant (R-6)

**Who:** Samuel.

**Why:** `OVERVIEW.md` still listed the temporary Firebase Authentication Viewer grant from the BAC-47 live test as to be removed. It is on a person's account that is also an owner, so it is a leftover of the same kind as S-12.

**What changed:** New R-6, step 2 removes the binding, and a validation row checks that only `topictrail-api` holds the role. `OVERVIEW.md` points the to-do here.

**Backup:** Git history.

## 2026-12-04 — Spec

**Who:** Samuel.

**Why:** BAC-63 finding S-12: the default Compute account, which Cloud Build runs as, holds the project-wide Editor role, and the project's three owners haven't been confirmed.

**What changed:** New `requirement.md`, `plan.md` and `validation.md`. Proposed decisions: give the Compute account the Cloud Build builder role and remove Editor instead of adding a build account; `setup.sh` grants and warns but doesn't remove; owners are confirmed on the pull request and not changed in this issue.

**Backup:** Git history.
