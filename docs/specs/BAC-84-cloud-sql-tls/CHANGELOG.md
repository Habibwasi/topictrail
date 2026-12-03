# BAC-84 – Require TLS on the Cloud SQL instance: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-03 — Spec

**Who:** Samuel.

**Why:** BAC-63 finding S-11: the instance accepts connections without TLS.

**What changed:** New `requirement.md`, `plan.md` and `validation.md`. Proposed decision: `setup.sh` warns about an existing instance and doesn't patch it.

**Backup:** Git history.
