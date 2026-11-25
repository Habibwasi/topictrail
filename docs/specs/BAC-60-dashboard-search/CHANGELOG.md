# BAC-60 – Dashboard search: change log

## 2026-11-25 — Review fixes

**Who:** Habib.

**Why:** Review of PR #76 found that the plan as written would produce bugs: the library could stay on loading when a search supersedes the first list load, the R-11 unavailable message was wiped by the list reload, a bad response showed the generic text instead of R-12's, and deleting from results would end the search instead of re-running it. A `422` on Load more could get the first-page text, the R-8 test checked `history.length` (a number), and the spec still said BAC-59 (#68) was open.

**What changed:** `requirement.md`: R-6 says a superseded list load never leaves the list on loading; R-11 keeps the unavailable message after the list reload, handles Load more `422` first and adds the `badResponse` override; #68 marked merged. `plan.md`: step 3 adds the loading rule, a separate `searchMessage` state and the error order; step 4 checks Load more `422` first; step 5 says `confirmDelete` picks `rerunSearch` or `reloadItems` instead of always reloading; code no longer waits for #68 and the #68 risk row is gone. `validation.md`: new case for a search during the first list load, the R-11 case checks the text after the list reload, and the R-8 case checks `location.search`, `location.hash`, `history.state` and `pushState`/`replaceState` spies instead of `history.length`.

**Backup:** Git history.

## 2026-11-24 — Page size settled

**Who:** Samuel.

**Why:** Open question 1 in `plan.md`: 25 per page with Load more, or one page of up to 100.

**What changed:** `plan.md` §4 now records the answer: 25 per page with Load more, as R-3 and R-9 already say. No requirement changed.

**Backup:** Git history.

## 2026-11-24 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** BAC-60 is unblocked now that semantic search (BAC-56, #70) is merged and deployed. Spec-driven: requirements, plan and validation before code.

**What changed:** New `requirement.md` (R-1 to R-13, five decisions: search on submit, always `mode=SEMANTIC` until BAC-55, search text kept out of the URL and storage, no score in the UI, no diagram or API change), `plan.md` (6 steps, 5 h, code after BAC-59 #68 merges) and `validation.md` (unit tests, page tests, manual checks M1 to M7).

**Backup:** Git history.
