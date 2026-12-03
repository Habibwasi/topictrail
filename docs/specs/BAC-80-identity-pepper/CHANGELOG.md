# BAC-80 – Set the identity pepper in production: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-03 — Spec

**Who:** Samuel.

**Why:** BAC-63 finding S-3: production uses the development pepper from the public source code for the deleted-identity tombstones.

**What changed:** New `requirement.md`, `plan.md` and `validation.md`. Proposed decisions:
- the secret is optional in `deploy.sh` until the switch, and required after it;
- the app keeps warning instead of refusing to start;
- the reconciler logs two counts, so the owner can check the R-6 gate;
- the code waits for PRs #110 and #111, which change the same lines.

**Review fixes (same day):**
- A failed lookup can't switch production back to the development pepper.
- "Usable" means an enabled version.
- Manual reconciler runs go through the job.
- The switch waits until no deletion is pending.
- The checks use the deploy descriptions, not the log.
- R-2 names only the grant on the secret.
- Only "not found" for the service counts as no pepper in production.
- A deploy comes before the gate, so the job logs the counts.
- The gate reads the one counts line.
- The commands carry region and project.

**Backup:** Git history.
