# BAC-99 – Keyword search: match word forms: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-31 — Report updated

**Who:** Habib.

**Why:** R-10, plan step 6.

**What changed:** `docs/report/Chapters/Implementation.tex`: Search paragraph, Search Quality table and text. The table now has BAC-100's numbers (word forms and part words together, BAC-100 validation §2), since both are deployed. To be merged after the server change is deployed, since the table describes the deployed code.

**Backup:** Git history.

---

## 2026-12-31 — Dashboard message

**Who:** Habib.

**Why:** Plan step 5.

**What changed:** `dashboard/src/App.tsx` shows R-7's text for an empty `KEYWORD` search; T7 in `App.test.tsx`. Screenshots at 1280 and 390 px with sample data in `screenshots/`.

**Backup:** Git history.

---

## 2026-12-31 — Server code and measurement

**Who:** Habib.

**Why:** Plan steps 2 to 4.

**What changed:**
- `server/app/search/keyword.py`: `same_word`, `FORM_MIN`, `FORM_MAX_EXTRA`, `FORM_WEIGHT`; `make_doc` counts forms at half weight behind a first-four-letters filter. `server/tests/test_search_keyword.py`: T1 to T4; the no-stemming test now only checks that terms are not stemmed.
- `server/tests/fixtures/search_eval/queries_wordforms.tsv` (35 queries) and `eval_search.py --queries`; `test_eval_search.py` checks the new file.
- Validation §2: all three modes measured before and after on both files. Keyword recall@10 on `queries.tsv` 0.583 → 0.650, hybrid 0.794 → 0.828, semantic unchanged.
- The whole server suite passes against PostgreSQL 16 locally, apart from three tests that fail on Windows on `main` too (two key-file permission tests, one migration deploy check).

**Backup:** Git history.

---

## 2026-12-31 — Spec drafted

**Who:** Habib.

**Why:** Testing search on Habib's archive in the deployed dashboard showed keyword search missing plain word forms (`story` against "Stories", `perceptrons` against "perceptron"), and the empty-result message blaming indexing.

**What changed:** `requirement.md`, `plan.md` and `validation.md` drafted. The pure keyword measurement (validation §2) was made with a prototype of the rule, to choose its parameters. `server/tests/fixtures/search_eval/queries_wordforms.tsv` comes with the code pull request.

**Backup:** Git history.
