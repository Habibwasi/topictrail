# BAC-100 – Keyword search: find a query word inside a longer word: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-31 — Report updated

**Who:** Habib.

**Why:** R-8, plan step 5.

**What changed:** `docs/report/Chapters/Implementation.tex` (in #193, with `main` merged in): Search paragraph names part words and that the source URL is not searched; the Search Quality table has validation §2's "after" numbers for `queries.tsv`; one sentence on the part-word query set. Validation checklist updated.

**Backup:** Git history.

---

## 2026-12-31 — Server code and measurement

**Who:** Habib.

**Why:** Plan steps 2 to 4.

**What changed:**
- `server/app/search/keyword.py`: `part_of`, `PART_MIN`, `PART_WEIGHT`; `make_doc` counts a query term inside a longer term at a quarter, after exact matches and forms, behind a check that the query term occurs in the field's text at all. `server/tests/test_search_keyword.py`: T1 to T4.
- `server/tests/fixtures/search_eval/queries_partwords.tsv` (12 queries); `test_eval_search.py` checks that each query word occurs in its targets only inside a longer word (T6).
- Validation §2: all three modes measured before and after on the three files. On `queries.tsv` keyword recall@10 0.644 → 0.667, hybrid MRR 0.844 → 0.867; on the part-word file hybrid 0.917 → 1.000. Nothing got worse.
- The whole server suite passes against PostgreSQL 16 locally, apart from the three tests that fail on Windows on `main` too (two key-file permission tests, one migration deploy check).

**Backup:** Git history.

---

## 2026-12-31 — Spec drafted

**Who:** Habib.

**Why:** A keyword search for `wasi` found nothing, although "Habibwasi" is in the item's title. To the user they are the same name.

**What changed:** `requirement.md`, `plan.md` and `validation.md` drafted. The pure keyword measurement (validation §2) was made with the code of the next pull request, to choose its parameters. BAC-99 §3 and BAC-55 R-3 point to this issue.

**Backup:** Git history.
