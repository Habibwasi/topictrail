# BAC-84 – Require TLS on the Cloud SQL instance: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-03 — Production requires TLS (plan step 2)

**Who:** Samuel.

**Why:** Plan step 2, after the spec (PR #118) merged. The change is reversible (`server/README.md` gives the undo).

**What changed:**
- `gcloud sql instances patch topictrail-db --ssl-mode=ENCRYPTED_ONLY --project=topictrail` at 16:00 UTC. `describe` now prints `ENCRYPTED_ONLY` (R-3).
- The migrate job ran at 16:01 UTC and succeeded, so the connector still connects (R-4). The API answered `200` to requests just after. The dashboard check in R-4 was not done in this step, because it needs one of us signed in; it is part of the next session.

**Backup:** Git history.

## 2026-12-03 — Script and README (plan step 1)

**Who:** Samuel.

**Why:** Plan step 1, following the spec.

**What changed:**
- `server/deploy/setup.sh` creates the instance with `--ssl-mode=ENCRYPTED_ONLY` (R-1). For an existing instance it only reports the mode and warns when TLS isn't required (R-2).
- `server/README.md` gains "Cloud SQL TLS (BAC-84)" with the owner's patch, the check and the undo (R-3, R-4).


**Backup:** Git history.

## 2026-12-03 — Spec

**Who:** Samuel.

**Why:** BAC-63 finding S-11: the instance accepts connections without TLS.

**What changed:** New `requirement.md`, `plan.md` and `validation.md`. Proposed decision: `setup.sh` warns about an existing instance and doesn't patch it.

**Backup:** Git history.
