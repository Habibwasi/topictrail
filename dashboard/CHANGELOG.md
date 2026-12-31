# Dashboard – Change log

## 2026-12-31 — Empty keyword search names its cause (BAC-99 R-7)

**Who:** Habib.

**Why:** An empty keyword search said "Recently captured items may not be searchable yet", which blames indexing; for keyword search it means no item contains the words.

**What changed:** `App.tsx`: `searchStatus` shows "No item contains these words. Try other words, or Semantic search to search by meaning." when the shown search's mode is `KEYWORD`; `SEMANTIC` and `HYBRID` keep BAC-60 R-7's text. One new test in `App.test.tsx`. 330 tests.

## 2026-12-17 — Shelf requests aborted on unmount (BAC-93 R-18)

**Who:** Samuel.

**Why:** R-18 allows at most 3 shelf requests at a time, but the count was per mount: leaving Topics and coming back while requests were open let the new page open 3 more.

**What changed:** `api.ts`: `apiRequest` takes an optional `signal` and passes it to `fetch`. `topics.ts`: `loadTopicItems` takes an optional `signal`. `TopicsPage.tsx`: one `AbortController` per mount; shelf requests use its signal and unmounting aborts them. Answers were already dropped after unmount, so nothing changes on screen. One new test in `TopicsPage.test.tsx`, failing without the fix. 329 tests.

## 2026-12-16 — Review fix: Load more after an account change (BAC-95)

**Who:** Habib.

**Why:** Samuel's review of PR #173: after an account change, or a list load landing while a Load more was in flight, the new Load more stayed disabled until the old request settled.

**What changed:** `App.tsx`: `endLoadMore()` (ends the busy state and makes the old request's `finally` a no-op), called by the auth listener and when a list load's first page is applied. Two new tests in `App.test.tsx`, both failing without the fix. 326 tests.

## 2026-12-16 — Load more in the library (BAC-95)

**Who:** Habib.

**Why:** The library loaded only the latest 50 items with no way to see older ones; the filter chips filtered only those 50. See `docs/specs/BAC-95-library-paging/`.

**What changed:**
- `items.ts`: `loadItems(idToken, cursor?)` returns `{ items, nextCursor }`; the guard checks `nextCursor` (R-1).
- `App.tsx`: a Load more button under the library while a next page exists, also under a chosen chip; it appends the next page and skips shown ids (R-2, R-3). It uses `aria-disabled` while loading so keyboard focus stays on it. A failed page shows an alert and can be retried (R-4). A list load starts at the first page; a Load more answer is dropped after a list load, search or account change (R-5). With older pages shown, a delete removes the item in place instead of reloading (R-6). The count says "Your latest `n` links" only while a next page exists (R-7); the empty-filter text says to load more (R-8).
- `index.css`: `.load-more` centres the button.
- Tests: nine new (two in `items.test.ts`, seven in `App.test.tsx`); changed on purpose: the `loadItems` mock takes a next cursor, 50 items without a next page read "50 links saved", and the empty-filter text without a next page is "No links of this kind." 324 tests.

## 2026-12-16 — Review fix: Back focus only once (BAC-93, PR 6)

**Who:** Habib.

**Why:** Samuel's review of PR #172: `returnTo` was cleared only when that topic's shelf rendered, so if the list loaded after Back no longer had the topic (regrouped) or failed, a later load could move focus unasked (against R-23's "only once"). No UI path reloads the list without Back today, so this was latent.

**What changed:** `TopicsPage.tsx`: when the list load finishes, the focus target is kept only if the list contains that topic, and cleared if the load fails. Two new tests in `TopicsPage.test.tsx`. 316 tests.

## 2026-12-16 — Fixes from the manual check (BAC-93, PR 6)

**Who:** Habib.

**Why:** The BAC-93 manual check (`docs/specs/BAC-93-library-redesign/validation.md` §3) found focus, layout and wording problems; see that spec's change log.

**What changed:**
- `index.css`: the search field draws the 2 px focus ring when its input has keyboard focus (R-2); `.danger-button` for destructive confirms; the shelf dot sits inline in the heading; at phone size a tile's code preview shows three bars, not four.
- `TopicsPage.tsx`, `TopicShelf.tsx`: opening a topic focuses its heading (no ring: it isn't a control); Back to topics focuses that topic's Open topic once the list is back (R-23). The dot moved into the shelf `h2` (`aria-hidden`).
- `groupByDay.ts`: `shortDate` ("Nov 29", the year only for other years), used by `ItemCard.tsx`, `ItemListRow.tsx` and `TopicTile.tsx` instead of `toLocaleDateString()` (R-24).
- `ConfirmDialog.tsx`: a `danger` prop; set for Delete item (`App.tsx`) and for Withdraw consent, Delete items, Delete all data and Delete my account (`PrivacyPage.tsx`) (R-25).
- `App.tsx`: an empty, `aria-busy` page until Firebase reports the user, so a reload doesn't flash the sign-in screen; no count line while search results are shown (R-26, R-5).
- Tests: six new (focus on the topic pages, the dot, `shortDate`, the danger button, no flash, no count in search); one assertion changed on purpose: a search row's date is now the short date. 314 tests.

## 2026-12-16 — Privacy page in the extension's look (BAC-93, PR 5 of 5)

**Who:** Habib.

**Why:** BAC-93 R-22: Habib asked for the dashboard's privacy page to look like the extension's privacy settings page, so both privacy pages look the same. The dashboard keeps its own functions; only the look changes.

**What changed:**
- `PrivacyPage.tsx`: the extension page's frame: a section nav (What may be captured, Excluded sites, Delete data, Account) beside the main column, the `h1` "Privacy settings" with an intro line, and the status and alert lines under it. A nav click scrolls to the section and focuses its heading without changing the address. Sections in the extension's order as white cards: allowed types as chips with "Consent given on <date>."; the excluded sites as a bordered list with an "Excluded by default." pill and a danger text Remove; the "Add site" label above its field; the date fields side by side; outline and outline-danger buttons. Handlers, requests, messages, accessible names and `ConfirmDialog`s are unchanged.
- `App.tsx`: the privacy view has no title row; the page shows its own `h1`, also while loading and after an error.
- `index.css`: the privacy styles from the extension's `privacy.css` on the dashboard tokens (new `--danger-border`), with 44 px targets; the old `.privacy`, `.panel` and `.sites` rules are gone.
- Tests: two new tests (section nav and one `h1` in every state; chips and the default pill). One assertion changed on purpose: the old consent sentence ("video, article") is now the chips. 308 tests.

## 2026-12-16 — Shelf requests stay at 3 across rounds (BAC-93, PR 4 review)

**Who:** Habib.

**Why:** Samuel's review on #168: starting the shelves over (opening a topic and coming back) set the open-request count to 0 while the previous round's requests were still open, so up to six could run at once, against R-18's "at most 3".

**What changed:** `TopicsPage.tsx`: the count is no longer reset; every request counts until it answers, even when its answer is dropped. Unmounting clears the queue so nothing new starts. New test in `TopicsPage.test.tsx`: leave and come back with three requests open, and no more than 3 are ever open.

## 2026-12-16 — List row actions at 70 % (BAC-93, PR 3 review)

**Who:** Habib.

**Why:** Samuel's review on #165: at 35 % the row actions were under WCAG 1.4.11's 3:1 contrast, and on touch screens they never came up.

**What changed:** `index.css`: `.list-actions` at `opacity: .7`, and `1` under `@media (hover: none)`. Hover and `:focus-within` still bring them to full.

## 2026-12-16 — Search button at 44×44 px (BAC-93, PR 1 review)

**Who:** Habib.

**Why:** Samuel's review on #162: the icon submit in the search field was 40×40 px, below R-2's 44×44.

**What changed:** `index.css`: `.search-submit` is 44×44 px with a 4 px right margin, so it still fits inside the 52 px field.

## 2026-12-15 — Redesign: topic shelves, tiles and the topic page (BAC-93, PR 4 of 4)

**Who:** Habib.

**Why:** BAC-93 PR 4 (spec R-17 to R-21): the Topics list shows each topic's first items, and the topic page uses the same cards as the library.

**What changed:**
- New `TopicShelf.tsx` (a section per topic: colour dot, `h2` name, count, badges, Open topic, and 4 tiles; skeleton tiles while loading; "Couldn't load these items." with Try again) and `TopicTile.tsx` (one link per tile, named by the title).
- `TopicsPage.tsx`: shelves load with `GET /v1/items?topicId=…&limit=4`, at most 3 at a time; an answer after a reload, Try again, opening a topic or unmount is dropped. The list says "N links in M topics, grouped automatically." The topic page: a Back text button with an arrow, the name in Space Grotesk 32, and the items as cards with `h4` titles and Open only. `topics.ts`: `loadTopicItems` takes an optional `limit` (default 25).
- `ItemRow.tsx` removed: cards, rows and tiles replace it. `isWebUrl` moves to `urls.ts`.
- `index.css`: shelves, tiles, the topic page; on phones a shelf scrolls sideways. `README.md`: a "Library layout (BAC-93)" section, and the Topics section updated.
- Tests: six shelf and topic-page tests in `TopicsPage.test.tsx`; `urls.test.ts` (305 tests). Changed on purpose: the `TopicsPage.test.tsx` stub answers shelf requests at once; `ItemRow.test.tsx` removed with the component.

**Backup:** Git history.

## 2026-12-15 — Redesign: list view and the view toggle (BAC-93, PR 3 of 4)

**Who:** Habib.

**Why:** BAC-93 PR 3 (spec R-11, R-12): a compact list as an alternative to the card grid.

**What changed:**
- New `ItemListRow.tsx`: a thumbnail, the title on one line, site and time (date in search), the snippet in search, and Open, Copy link (`Copy link for <title>`) and Delete (`Delete <title>`) as 44 px icon buttons, faded until the row is hovered or focused. Thumbnails hidden below 520 px.
- New `ViewToggle.tsx` (Grid view / List view, `aria-pressed`) and `libraryView.ts`: the choice is stored as `localStorage['tt.libraryView']`, the only value the dashboard stores; anything else, or storage that throws, means grid.
- `App.tsx`: renders rows or cards by the view, the same headings and actions; the toggle sits in the title row on the library only. `Skeleton.tsx`: skeleton rows for the list view. `index.css`: toggle, rows, and thumbnail-size previews that show one thing each. Four icons.
- Tests: eight new App tests (300 tests). The shared `afterEach` in `App.test.tsx` now clears `localStorage`, so a stored view doesn't leak between tests.

**Backup:** Git history.

## 2026-12-15 — Redesign: generated previews, card grid, day groups, filter chips, More menu (BAC-93, PR 2 of 4)

**Who:** Habib.

**Why:** BAC-93 PR 2 (spec R-7 to R-10, R-13 to R-16): the library becomes a grid of cards with generated previews instead of a column of identical boxes.

**What changed:**
- New `preview.ts`: `previewFor(item)` picks a kind (video, code, doc, shop, social, generic) from the platform, host and path (`PREVIEW_HOSTS`), a site letter, and colours from fixed palettes by a string hash; `cleanTitle` shortens the overlay title. No network.
- New `ItemPreview.tsx` (the six preview kinds, `aria-hidden`; overlay text from `data-*` attributes via CSS so the title is on the page once), `ItemCard.tsx` (preview, site, title, snippet in search, Open, and a More menu with Open in new tab, Copy link and Delete), `FilterChips.tsx`, `Skeleton.tsx`, `groupByDay.ts`, and four icons.
- `App.tsx`: cards in a grid; the library grouped by day (`h2`) with item titles `h3`; search results ungrouped with the date on each card; filter chips over the loaded items (kept through reloads, reset on account change); "Link copied." / "Couldn't copy the link."; skeleton cards while loading. State logic unchanged.
- `Menu.tsx`: items can be `aria-disabled`. `index.css`: cards, previews, chips, day labels, skeletons; no lift or shimmer under reduced motion.
- Tests: new `preview.test.ts` (35 with `groupByDay.test.ts`) and eight App tests (292 tests). Changed on purpose: the ten Delete queries open the More menu first; the focus-return test expects the More button; one title lookup expects `h3`.

**Backup:** Git history.

## 2026-12-15 — Redesign foundation: tokens, fonts, app bar, search form (BAC-93, PR 1 of 4)

**Who:** Habib.

**Why:** BAC-93: the first of four PRs that rebuild the library and Topics page to the approved design (spec `docs/specs/BAC-93-library-redesign/`, R-1 to R-6).

**What changed:**
- `index.css`: the design tokens on `:root`, a focus ring on every control, 44 px targets, no motion under `prefers-reduced-motion`, and the existing pages restyled to the tokens. Item rows and topic rows keep their markup until PR 2 and PR 4.
- Inter and Space Grotesk bundled from `@fontsource` (Latin, five weights) and imported in `main.tsx`; the CSP is unchanged.
- New `AppBar.tsx`: logo, Library / Topics / Privacy (`aria-current` on the current one, always shown) and an Account menu with the email and Sign out. New `Menu.tsx`: one menu-button component (arrows, Home/End, Escape, Tab, outside click), reused by the More menu in PR 2. New `icons.tsx`.
- `App.tsx`: the app bar replaces the header; `h1` "Your library" / "Your topics"; a count under the library title ("Your latest 50 links" when the page is full). State logic unchanged. `items.ts` exports `LIBRARY_PAGE_SIZE`.
- `SearchForm.tsx`: one field with an icon submit (`Search`), the label kept for screen readers, Mode as radios in a "Search mode" group, Clear as a text button.
- Tests: new `Menu.test.tsx` and app-bar, count and mode tests (249 tests). Changed on purpose: four `h1` names, the six Mode lines, and one topic-row label list scoped to the topic list.

**Backup:** Git history.

## 2026-11-28 — Development-only dependency updates (BAC-63)

**Who:** Samuel.

**Why:** The BAC-63 security review's `npm audit` listed moderate findings in `typescript-eslint` and `minimatch` (a ReDoS in glob matching), used only by the linter.

**What changed:** `package-lock.json` only: `npm audit fix` moved `typescript-eslint` and its packages from 8.72.1 to 8.74.0 and `minimatch` under them to 11.0.9. Every changed package is a development dependency; none is in the built bundle. The four high findings (`@grpc/grpc-js` under `firebase`) are unchanged: Firestore is not used and not in the bundle (see BAC-63 `findings.md`). Lint, tests and build pass.

**Backup:** Git history.

## 2026-11-28 — Topics view: review fixes (BAC-61)

**Who:** Habib.

**Why:** Review of PR #103. Until BAC-58 is deployed, `POST …/summary` answers `404`, so Generate failed with the generic text on every topic and came back. Item titles on the topic page had the same heading level as the summary's source list.

**What changed:** `SummaryPanel.tsx`: a `404` on Generate shows "Summaries aren't available yet." and hides the button (`SUMMARIES_NOT_AVAILABLE_MESSAGE` in `summary.ts`); a comment typo fixed. `TopicsPage.tsx`: an "Items in this topic" `h3`, item titles `h4` (`ItemRow` accepts `'h4'`). One new test, two heading tests updated (227 tests).

**Backup:** Git history.

## 2026-11-28 — Topics view and topic summary (BAC-61)

**Who:** Samuel.

**Why:** BAC-61: browse by topic and read a short machine-written summary with links to its sources, the topic half of the BAC-34 demo (FR-4, FR-7 to FR-9).

**What changed:** A Topics button and view in `App.tsx`; `TopicsPage.tsx` (list and topic page with items and Load more), `SummaryPanel.tsx` (notice, written time, sections, sources, Expand, Generate and Refresh), `topics.ts` and `summary.ts` (requests, shape checks, messages, polling every 3 s for up to 5 minutes), `ItemRow.tsx` (the library and search row extracted, now also used on the topic page; its link gains `noopener`), an optional `cache` option on `apiRequest` (`no-store` for topic items and summaries), `noRawHtml.test.ts`. Topic names, item titles and summary text stay in React state. Runs on mocked `fetch` until BAC-57 and BAC-58 merge. See `docs/specs/BAC-61-topics-view/`.

**Backup:** Git history.

## 2026-11-25 — Search (BAC-60)

**Who:** Samuel; review fixes by Habib.

**Why:** BAC-60: search the library by meaning from the dashboard, the search half of the BAC-34 demo.

**What changed:** A search form above the library (`SearchForm.tsx`, search on submit), `search.ts` (`GET /v1/items?q=…&mode=SEMANTIC&limit=25` with a shape guard), results with the matched passage, Load more, Searching and slow-search status, the empty and error states, and delete from results re-running the search. The search text stays in React state only. Review fixes: a search that supersedes a list reload makes the list reload later (`listStale`), a plain `503` counts as unavailable, a Load more `422` hides Load more, and one status region in search view. See `docs/specs/BAC-60-dashboard-search/`.

**Backup:** Git history.

## 2026-11-24 — Privacy settings page (BAC-59)

**Who:** Samuel; review fixes by Habib.

**Why:** BAC-59: excluded sites, consent withdrawal and deletes from the dashboard. Pausing stays in the extension (spec Decision 12).

**What changed:** New privacy page (`PrivacyPage.tsx`, `ConfirmDialog.tsx`, `privacy.ts`), a Delete button per library row, one request helper (`api.ts`) used by `items.ts` too, and `features.ts` switches that keep export and account deletion disabled until BAC-44 and BAC-42 merge. Review fixes: `normalizeHost` refuses `@` without a scheme and anything but `http`/`https`; a withdrawal shows no consent as soon as the server confirmed it; `loadItems` keeps its earlier messages. See `docs/specs/BAC-59-dashboard-privacy-settings/`.

**Backup:** Git history.

## 2026-11-08 — Initial authenticated dashboard slice

**Who:** Samuel with Codex.

**Why:** Provide the first safe dashboard foundation for BAC-27.

**What changed:** Added Google Firebase Authentication, authenticated item loading, safe text/link rendering, a minimal library view and restrictive Hosting headers. The Hosting configuration intentionally has no catch-all rewrite; backend routing and live project testing remain prerequisites.

**Backup:** Git history.
