# BAC-84 – Require TLS on the Cloud SQL instance: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-03 — Script and README (plan step 1)

**Who:** Samuel.

**Why:** Plan step 1, following the spec.

**What changed:**
- `server/deploy/setup.sh` creates the instance with `--ssl-mode=ENCRYPTED_ONLY` (R-1). For an existing instance it only reports the mode and warns when TLS isn't required (R-2).
- `server/README.md` gains "Cloud SQL TLS (BAC-84)" with the owner's patch, the check and the undo (R-3, R-4).

The production instance is not changed yet: that needs the owner's approval.

**Backup:** Git history.

## 2026-12-03 — Spec

**Who:** Samuel.

**Why:** BAC-63 finding S-11: the instance accepts connections without TLS.

**What changed:** New `requirement.md`, `plan.md` and `validation.md`. Proposed decision: `setup.sh` warns about an existing instance and doesn't patch it.

**Backup:** Git history.
