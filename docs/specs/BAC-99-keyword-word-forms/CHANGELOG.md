# BAC-99 – Keyword search: match word forms: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-31 — Spec drafted

**Who:** Habib.

**Why:** Testing search on Habib's archive in the deployed dashboard showed keyword search missing plain word forms (`story` against "Stories", `perceptrons` against "perceptron"), and the empty-result message blaming indexing.

**What changed:** `requirement.md`, `plan.md` and `validation.md` drafted. The pure keyword measurement (validation §2) was made with a prototype of the rule, to choose its parameters. `server/tests/fixtures/search_eval/queries_wordforms.tsv` comes with the code pull request.

**Backup:** Git history.
