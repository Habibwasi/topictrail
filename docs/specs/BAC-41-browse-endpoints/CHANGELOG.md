# BAC-41 – Browse endpoints: change log

Newest first.

## 2026-11-17 — Decisions agreed

**Who:** Habib decided; Samuel reviews in the spec pull request.

**Why:** The code must not start before the filter, paging and error rules are settled.

**What changed:** All six decisions in `requirement.md` agreed as proposed: (1) the date filter matches any capture in `[from, to)`, the same rule as BAC-43's date-range delete; (2) order by `capturedAt`, as in the contract; (3) `q` and `topicId` answer `422` until BAC-55 and BAC-57; (4) a row that fails to decrypt fails the request with `500`; (5) `topicIds` left out until BAC-57; (6) the cursor is encoded, not signed. The code goes on `habib/bac-41-browse-code` from `main`.

## 2026-11-17 — Spec first written

**Who:** Habib (with Claude Code).

**Why:** The deployed dashboard (BAC-54) calls `GET /v1/items?limit=50`, and no branch implements it, so captured items can't be shown. The spec settles the filter and paging rules before code.

**What changed:** New `requirement.md` (R-1 to R-20, 6 decisions to confirm), `plan.md` (8 steps, about 10 h), `validation.md` (automated tests, manual checks M1–M8). Found while reading the sources: the contract's date filter (`capturedAt` only) disagrees with BAC-43's date-range delete (any capture); `captured_at` has no index; `captured_at` can move earlier after a late capture (BAC-33 R-17), which bounds what "stable paging" can promise; migration number `003` is already used twice on open branches.
