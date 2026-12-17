# BAC-95 – Load more in the library: change log

Newest entries at the top.

## 2026-12-16 — Review fix (PR #173)

**Who:** Habib.

**Why:** Samuel's review: an account change didn't end a Load more in flight, so the new account's Load more stayed disabled until the old request settled. A list load landing during a Load more had the same gap.

**What changed:** No requirement change; the code now does what R-5 already says (see `dashboard/CHANGELOG.md`).

**Backup:** Git history.

## 2026-12-16 — Manual check

**Who:** Habib.

**Why:** `validation.md` §3 needs a real account with more than 50 items.

**What changed:** Nothing in the spec or code. Run on 2026-12-16 with the PR build served with the hosting CSP against the deployed API, on an account with 180 items:
- M1 passed: 50 items, "Your latest 50 links", Load more centred under the list.
- M2 passed: 50 → 100 → 150 → 180, under a second per page, each next-page request `200`; at the end "180 links saved" and no button. The Articles chip appeared only once older items were loaded.
- M3 passed: with Videos chosen, Load more stayed and the videos shown grew 27 → 60 → 87 → 89; Videos stayed pressed.
- M4 passed: with three pages shown, deleting an item from the second page sent one `DELETE` (`204`) and no list request; the item went, the other 149 stayed in order with Load more. The next Load more continued correctly (179, "179 links saved", the deleted item not back).
- M5 passed: Tab reaches Load more with the focus ring; Enter loads the next page and focus stays on the button.
- M6 passed in DevTools device mode at 400 px (the narrowest it went): Load more centred (centre 200 of 400), 44 px high, no sideways scroll. The 390 px screenshot in `screenshots/` shows the same.

**Backup:** Git history.

## 2026-12-16 — Spec and code

**Who:** Habib.

**Why:** The library showed only the latest 50 items and the filter chips filtered only those, so older items couldn't be reached from the library. BAC-93 had left paging out of scope.

**What changed:** `requirement.md` (R-1 to R-8), `plan.md`, `validation.md`. Code in `dashboard/` (see `dashboard/CHANGELOG.md`).

**Backup:** Git history.
