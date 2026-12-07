# BAC-85 – Tidy project IAM: change log

Newest entries at the top.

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
