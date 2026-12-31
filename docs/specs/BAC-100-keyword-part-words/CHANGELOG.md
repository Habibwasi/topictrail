# BAC-100 – Keyword search: find a query word inside a longer word: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-31 — Spec drafted

**Who:** Habib.

**Why:** A keyword search for `wasi` found nothing, although "Habibwasi" is in the item's title. To the user they are the same name.

**What changed:** `requirement.md`, `plan.md` and `validation.md` drafted. The pure keyword measurement (validation §2) was made with the code of the next pull request, to choose its parameters. BAC-99 §3 and BAC-55 R-3 point to this issue.

**Backup:** Git history.
