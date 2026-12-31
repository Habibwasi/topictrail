# BAC-101 – Keyword search: exact matches first: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-31 — Deployed, M1 passed

**Who:** Habib.

**Why:** Plan step 5 and validation M1.

**What changed:** `main` at `01992dc` deployed as `topictrail-api-00013-qkc` (only `server/app/search/keyword.py` changed since `00012`; no migrations, the dashboard unchanged). `/health`, the hosting 404 and the 401 without a token answer as expected. M1 on Habib's archive passed: exact matches now rank above "Google One storage management" for `story` and above "Moho Animation Software" for `animate` (validation §3). Checklist ticked.

**Backup:** Git history.

---

## 2026-12-31 — Server code and measurement

**Who:** Habib.

**Why:** Plan steps 2 to 4.

**What changed:**
- `server/app/search/keyword.py`: `Doc.inexact`, `EXACT_MARGIN`; `make_doc` records the query terms an item holds only as a form or part word; `bm25` scales those shares per query term below the lowest exact share. `server/tests/test_search_keyword.py`: T1 to T3, T4 extended.
- Validation §2: all three settings (BAC-99, BAC-100, BAC-101) measured on one corpus, twice. BAC-101 equals BAC-100 on all three files. The paired runs correct BAC-100's hybrid MRR claim (a tie-order effect); BAC-100's validation says so.
- The whole server suite passes against PostgreSQL 16 locally, apart from the three tests that fail on Windows on `main` too; one topic-regroup timing test failed once in the full run and passed three times alone.
- Review fixes (Samuel): the `animate` test's filler uses two-letter words, since one-letter words are not terms and added no length, so the test now reproduces the deployed case (without the scaling "Moho Animation Software" ranks above "Adobe Animate Guide"); the other-terms test now checks that item 2 keeps its `anime` share and its `story` share becomes `EXACT_MARGIN` of item 1's, which fails without the scaling.

**Backup:** Git history.

---

## 2026-12-31 — Spec drafted

**Who:** Habib.

**Why:** After BAC-99 and BAC-100 were deployed, `story` ranked "Google One storage management" above titles with "Story", and `animate` ranked "Moho Animation Software" above "Adobe Animate Guide" (BAC-99 M1). Habib decided exact matches must rank first.

**What changed:** `requirement.md`, `plan.md` and `validation.md` drafted. The pure keyword measurement (validation §2) was made with the code of the next pull request, to choose between the variants.

**Backup:** Git history.
