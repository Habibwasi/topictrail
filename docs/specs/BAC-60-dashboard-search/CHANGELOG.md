# BAC-60 – Dashboard search: change log

## 2026-12-02 — Search mode switch (BAC-65 Decision 2)

**Who:** Samuel.

**Why:** The BAC-65 evaluation compares KEYWORD, SEMANTIC and HYBRID from the dashboard, and the dashboard always sent SEMANTIC until the follow-up named in BAC-60 Decision 2 added a switch. The default stays SEMANTIC (Habib's review): KEYWORD and HYBRID answer `422` above BAC-55's candidate cap of 2 000 items.

**What changed:**
- `dashboard/src/search.ts`: `searchItems` takes the mode (default `SEMANTIC`) in place of the `SEARCH_MODE` constant.
- `SearchForm.tsx`: a "Mode" choice (Semantic, Keyword, Hybrid). Changing it doesn't search; the next search uses it.
- `App.tsx`: the shown and pending search keep their mode, so Load more and the re-run after a delete continue in the same mode.
- A first-page `422` in Keyword or Hybrid says "Too many items for Hybrid or Keyword search. Choose Semantic." instead of the text-length message (BAC-55 R-20's candidate cap); an account change resets the mode to Semantic.
- BAC-60 `requirement.md` R-3 and Decision 2, `plan.md`, `validation.md`, BAC-65 Decision 2, `plan.md`, `validation.md`, `dashboard/README.md`: describe the switch and the default.
- Tests in `search.test.ts` and `App.test.tsx`; the existing ones still expect `SEMANTIC` by default.

**Backup:** Git history.

## 2026-11-25 — Code review fixes

**Who:** Habib.

**Why:** Review of PR #81. A search that superseded a list reload (for example the one after a delete) left the list out of date, because only the first load set `loading`; the check also read `loading` from an old render after an await. A 503 without a problem body showed the generic text instead of the unavailable one. After a Load more `422` the button stayed and repeated the same `422`. In search view two `role="status"` regions could be live at once. The R-8 and R-11 tests did not yet check what `validation.md` asks after PR #76.

**What changed:** `dashboard/src/App.tsx`: a `listStale` ref marks every list request until its answer applies; a failed search and opening Privacy reload the list when it is set. A plain `503` counts as unavailable. A Load more `422` hides Load more. The row status and search status share one status region. `App.test.tsx`: R-8 checks `location.search`, `location.hash`, `history.state` and `pushState`/`replaceState` spies; R-11 checks the unavailable text after the list reload and a plain `503`; R-9 checks Load more is gone; new cases for a search that supersedes the reload after a delete, and for the single status region. Spec: R-9 and R-11 say the same; `plan.md` steps 3 and 4 and `validation.md` updated. The slow-search hint keeps the wording R-5 fixes.

**Backup:** Git history.

## 2026-11-24 — Code

**Who:** Samuel.

**Why:** Build BAC-60 as specified in PR #76.

**What changed:** `dashboard/src/search.ts` (`searchItems`, `isSearchPage`, `SEARCH_MODE`), `SearchForm.tsx`, search state, results, Load more and delete-in-search in `App.tsx`, the shared `isCapturedItem` check in `items.ts`, tests in `search.test.ts` and `App.test.tsx`, and a search section in `dashboard/README.md`. Code PR #81.

**Backup:** Git history.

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
