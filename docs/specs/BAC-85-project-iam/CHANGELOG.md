# BAC-85 – Tidy project IAM: change log

Newest entries at the top.

## 2026-12-04 — Spec

**Who:** Samuel.

**Why:** BAC-63 finding S-12: the default Compute account, which Cloud Build runs as, holds the project-wide Editor role, and the project's three owners haven't been confirmed.

**What changed:** New `requirement.md`, `plan.md` and `validation.md`. Proposed decisions: give the Compute account the Cloud Build builder role and remove Editor instead of adding a build account; `setup.sh` grants and warns but doesn't remove; owners are confirmed on the pull request and not changed in this issue.

**Backup:** Git history.
