# BAC-80 – Set the identity pepper in production: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-03 — Spec

**Who:** Samuel.

**Why:** BAC-63 finding S-3: production uses the development pepper from the public source code for the deleted-identity tombstones.

**What changed:** New `requirement.md`, `plan.md` and `validation.md`. Proposed decisions: the secret is optional in `deploy.sh`; the app keeps warning instead of refusing to start; the code waits for PRs #110 and #111, which change the same lines.

**Backup:** Git history.
