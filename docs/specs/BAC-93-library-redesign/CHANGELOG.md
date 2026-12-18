# BAC-93 – Library and Topics redesign: change log

## 2026-12-17 — Redesign deployed; open questions closed

**Who:** Samuel (check and documents).

**Why:** §7 still asked whether to deploy before or after the hand-in, but `https://topictrail.web.app` already serves the redesign (last modified 2026-12-17 17:51 UTC).

**What changed:** `requirement.md` §7, questions 1 and 3. Checked: a build of main at `53b3b41` gives the same content-hashed files as the live site (`index-CRFRYpIm.js`, `index-DOJNqfDW.css`), so the R-18 fix of #176 is live too. The backup note that TC-H05 missed (BAC-90) is in the live bundle.

**Backup:** Git history.

## 2026-12-17 — R-18 limit across a remount

**Who:** Samuel.

**Why:** Samuel's last review of #168: the count of open shelf requests lived in the page, so leaving Topics and coming straight back (or an account change) started a new count while the old requests were still open, and up to 6 could be in flight.

**What changed:** No requirement change; unmounting the page now aborts its open shelf requests (see `dashboard/CHANGELOG.md`). `validation.md`: a new R-18 row for it.

**Backup:** Git history.

## 2026-12-16 — Notes for BAC-95

**Who:** Habib.

**Why:** BAC-95 adds Load more to the library, which this spec had left out of scope, and changes the count and empty-filter texts.

**What changed:** `requirement.md` R-5, R-15 and §5 and `validation.md` (R-5 row) point to BAC-95 R-7 and R-8.

## 2026-12-16 — PR 6 review fix (PR #172)

**Who:** Habib.

**Why:** Samuel's review: R-23's Back focus could fire later than the list load that follows Back.

**What changed:** No requirement change; the code now clears the focus target when that list load finishes (see `dashboard/CHANGELOG.md`).

**Backup:** Git history.

## 2026-12-16 — PR 6: fixes from the manual check (R-23 to R-26)

**Who:** Habib.

**Why:** The manual checks in `validation.md` §3, run on 2026-12-16 on top of PR 5 against the deployed API with the hosting CSP, passed M1, M2, M4, M8 and M9 but found: the search field's focus was only a 1 px border colour (against R-2); focus fell to the top of the page after Open topic and Back to topics; at 390 and 360 px a wrapping topic name left its dot on a line of its own, and a tile's code preview ran into its title; dates showed as "11/29/2026" where the mockups and day headings say "Nov 29"; the delete dialog's confirm button was green while Delete in the menu is red; the count line stayed above search results; and a reload flashed the sign-in screen.

**What changed:** `requirement.md`: R-2 (the field ring), R-5 (no count line in search), R-17 (the dot inside the `h2`), new R-23 to R-26, Decisions 2 and 4 (a sixth PR; one changed date assertion). `plan.md`: PR 6. `validation.md`: new test rows and M10. Code as in `dashboard/CHANGELOG.md`. M7 passed on 2026-12-16 with Windows Narrator (NVDA isn't installed): the heading list and the menus read as specified. M6 (reduced motion switched on in the OS) still needs a person; its CSS is checked. Screenshots `screenshots/pr6-*.png`, rendered with sample data.

**Backup:** Git history.

## 2026-12-16 — PR 5: privacy page in the extension's look

**Who:** Habib.

**Why:** Plan step "PR 5" (R-22).

**What changed:** Code as in `dashboard/CHANGELOG.md`. Decision 4, the plan and `validation.md` name the one changed assertion (the old consent sentence, now the chips). Screenshots `screenshots/pr5-1280-privacy.png` and `pr5-390-privacy.png`, rendered with sample data, to compare with BAC-94's `pr3-1280.png` and `pr3-600.png`.

**Backup:** Git history.

## 2026-12-16 — Privacy page added to the scope (R-22)

**Who:** Habib.

**Why:** Habib asked for the dashboard's privacy page to look like the extension's privacy settings page (BAC-94), so both privacy pages look the same. The dashboard page keeps its own functions (delete data, export, account); only the look changes.

**What changed:** `requirement.md`: the goal and scope name the privacy page; new R-22 under "Privacy page"; Decision 2 adds a fifth PR. `plan.md`: PR 5 and `PrivacyPage.tsx` in the layout. `validation.md`: `PrivacyPage.test.tsx` rows and M9.

## 2026-12-16 — PR 4 review fix: shelf request limit

**Who:** Habib.

**Why:** Samuel's review on #168: R-18's "at most 3 shelf requests at a time" broke when the shelves started over with requests still open.

**What changed:** The code now counts open requests across rounds (see `dashboard/CHANGELOG.md`); R-18 is unchanged. `validation.md`: a new row for leaving and coming back with requests still open.

**Backup:** Git history.

## 2026-12-16 — PR 3 review fix: row action contrast

**Who:** Habib.

**Why:** Samuel's review on #165: at 35 % opacity the row actions came out at about 1.9:1 against white, under WCAG 1.4.11's 3:1, and phones have no hover to bring them up.

**What changed:** R-11: the actions sit at 70 % and at full strength under `hover: none`. Open question 2 is marked decided. The code change is in `dashboard/CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-16 — PR 1 review fixes

**Who:** Habib.

**Why:** Samuel's review on #162.

**What changed:** The search button is 44×44 px, as R-2 asks (it was 40×40). Fonts: the `@fontsource` `latin-*.css` imports also ship a `.woff` fallback for each weight (about 120 KB in `dist`). They are kept on purpose: current browsers fetch only the `.woff2` files, so the fallbacks are shipped but never loaded.

## 2026-12-15 — PR 4: topic shelves, tiles and the topic page

**Who:** Habib.

**Why:** Plan step "PR 4" (R-17 to R-21), the last of the four.

**What changed:** Code as in `dashboard/CHANGELOG.md`. R-18 names Try again (`Try again: <name>`) and says opening a topic stops the shelves; R-19 says the tile is named with `aria-label`; R-21 adds sideways-scrolling shelves on phones (four stacked tall tiles made a very long page); Decision 4 names the PR 4 test changes; the plan's file list has `urls.ts` instead of `ItemRow.tsx`. The screenshots found two bugs jsdom can't see: tile titles in link green (an old `.items a` rule) and a shelf widening the page at 390 px (`minmax(0, 1fr)`, as in PR 3). Screenshots `pr4-*` in `screenshots/`, with sample data.

**Backup:** Git history.

## 2026-12-15 — PR 3: list view and view toggle

**Who:** Habib.

**Why:** Plan step "PR 3" (R-11, R-12).

**What changed:** Code as in `dashboard/CHANGELOG.md`. R-11 now names the row actions ("Open source", "Copy link for <title>", "Delete <title>"), says rows have no More menu, and that a thumbnail shows one thing (the overlay title over the play badge was unreadable at 120 × 68 px). New open question 2: the 35 % faded row actions are below WCAG 1.4.11's 3:1 until hovered or focused. The screenshots found a layout bug at 390 px that jsdom can't see (rows overflowed; fixed with `minmax(0, 1fr)`). Screenshots `pr3-*` in `screenshots/`, with sample data.

**Backup:** Git history.

## 2026-12-15 — PR 2: previews, card grid, day groups, chips, More menu

**Who:** Habib.

**Why:** Plan step "PR 2" (R-7 to R-10, R-13 to R-16).

**What changed:** Code as in `dashboard/CHANGELOG.md`. Spec updates found while building: R-9 says the preview's text comes from `data-*` attributes (about 40 tests find items by title text, and a second visible copy would break them); R-10 adds the date to cards in search results; R-15 keeps the filter through list reloads and keeps an emptied chip visible (resetting on every reload would undo the filter after each delete); Decision 4 names one more deliberate test change (a title found as `h3`); plan step 7 moves the `ItemRow.test.tsx` change to PR 4. Screenshots `pr2-*` in `screenshots/`, with sample data.

**Backup:** Git history.

## 2026-12-15 — PR 1: tokens, fonts, app bar, search form

**Who:** Habib.

**Why:** Plan step "PR 1" (R-1 to R-6).

**What changed:** Code as in `dashboard/CHANGELOG.md`. Decision 4 names one more deliberate test change (the topic-row label list, scoped to `ul.topics`). Screenshots in `screenshots/`, rendered with sample data: the library at 1280 and 390 px, search results, the account menu (1280 and 390 px), the Topics list and the Privacy page. M1: `dist/assets` grew from 357,173 to 591,501 bytes on disk; a browser fetches only the five `.woff2` files (about 98 KB), so Inter 500 stays.

**Backup:** Git history.

## 2026-12-15 — Issue reassigned and rewritten

**Who:** Habib.

**Why:** Habib took over BAC-93 from Samuel, and the issue text still described a whole-dashboard redesign in one PR.

**What changed:** BAC-93 in Linear: retitled "Dashboard: Library and Topics redesign", description rewritten to this spec's scope and four PRs. `requirement.md`: the header names Habib as assignee; "What the handoff missed" 7 and 8, Decision 2 and the open questions follow the new issue text (the "who builds" question is gone). `REVIEW.md` and `OVERVIEW.md` likewise.

**Backup:** Git history.

## 2026-12-15 — Spec drafted from the design handoff

**Who:** Habib.

**Why:** BAC-93 asks for a spec before the dashboard is rebuilt. The design (card grid, list view, topic shelves) was approved on 2026-12-15 and handed over in `docs/proposals/library-redesign/`.

**What changed:** New `requirement.md` (R-1 to R-21, four decisions, three open questions), `plan.md` (four PRs) and `validation.md`. Checked against `main` at `26296fe`: the handoff missed that Delete, Mode and the `h1` of the Topics view are queried by tests, and that Privacy in the account menu would contradict image C.

**Backup:** Git history.
