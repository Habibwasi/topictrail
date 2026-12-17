# BAC-93 – Library and Topics redesign: requirements

Linear: BAC-93 (Dashboard: Library and Topics redesign; assignee Habib since 2026-12-15, created by Samuel). Spec drafted by Habib from the design handoff in `docs/proposals/library-redesign/README.md`. Samuel reviews it in the pull request before any code is written.
Builds on: BAC-27 (dashboard skeleton), BAC-59 (privacy page, `api.ts`), BAC-60 (search, `SearchForm.tsx`, `search.ts`), BAC-61 (`TopicsPage.tsx`, `SummaryPanel.tsx`, `ItemRow.tsx`, `topics.ts`).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

The library and the Topics page look calm and varied instead of a column of identical boxes. Each saved link gets a generated preview, a site icon, its domain and its title. The library is a card grid by default, with a compact list view to switch to, grouped by day and filterable by kind. The Topics page shows each topic as a shelf of its first four items. The approved look is in the mockups (images A, B and C in the proposal). The privacy page takes the look of the extension's privacy settings page (BAC-94), so both privacy pages look the same.

This is a **presentation change**. What the dashboard fetches, stores, deletes and sends stays as BAC-59, BAC-60 and BAC-61 specify.

Must never happen:
- An image, font or script is loaded from a host other than the dashboard's own, or `dashboard/firebase.json`'s CSP is loosened.
- An item title, topic name, URL or search text is written to the dashboard URL, `localStorage`/`sessionStorage`, the console or an error message (BAC-60 R-8, BAC-61 R-15). The only value stored is the view choice (R-12).
- A link built from API data skips `isWebUrl()` or opens without `rel="noopener noreferrer"`.
- A preview shows text that isn't in the item: no price, no invented code, no topic tag.
- Delete runs without the existing `ConfirmDialog`, or a delete action appears on the Topics page (BAC-61 Decision 3).
- A control can only be reached with a mouse, or loses its visible focus ring.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-93 | Why (the dashboard "looked plain" at the sprint meeting; agreed with the supervisor), the rules (no clutter, no extra text, no slower pages; privacy behaviour unchanged), "done when" (spec agreed, prototype approved, rebuilt with tests, reviewed, deployed; closes BAC-90). |
| `docs/proposals/library-redesign/README.md` | The design handoff: what to build (§1), constraints (§2), tokens (§3), previews (§4), library (§5), Topics (§6), responsive and accessibility (§7), what is not in v1 (§8). |
| `docs/proposals/library-redesign/mockups/*.html` | Exact sizes, colours and spacing behind images A, B and C. Not runnable pages. |
| `dashboard/firebase.json` | CSP: `img-src 'self' data:`, `font-src 'self'`, `style-src 'self'`, `script-src 'self' https://apis.google.com`. |
| `dashboard/src/items.ts`, `search.ts`, `topics.ts` | `CapturedItem { id, title, platform, sourceUrl, capturedAt }`, `SearchResult.matchedChunk.snippet`, `Topic { id, name: string \| null, itemCount, isStale, hasSummary, updatedAt }`. The library loads `GET /v1/items?limit=50`; `loadTopicItems(token, topicId, cursor?)` always sends `limit=25`. |
| BAC-81 spec R-2 | Only `GET /v1/items` **with `q`** is rate-limited (30 a minute). Listing, including `topicId` lists, is not, so one small request per shelf is allowed. |
| `App.test.tsx`, `TopicsPage.test.tsx`, `ItemRow.test.tsx`, `PrivacyPage.test.tsx` | The accessible names and roles the tests query (see "What the handoff missed" 1 to 4). |

### What the handoff missed

Checked against `main` at `26296fe` (2026-12-15).

1. **Delete moves into a menu, so the tests can't find it as a button.** Ten queries in `App.test.tsx` and one in `ItemRow.test.tsx` look for `role 'button', name 'Delete <title>'`. In the grid, Delete is a `menuitem` inside the closed More menu, so it isn't in the page until the menu opens. Those tests must open "More actions for <title>" first. One test focuses the Delete opener and checks that focus returns there after Cancel; with the menu closed, focus returns to the More button instead (R-10). These are deliberate test changes.
2. **Mode is a select today.** Six lines in `App.test.tsx` use `getByLabelText('Mode')` with `fireEvent.change` or `.value`. The segmented control (R-6) has three radios in a group named "Search mode", so that test changes on purpose too.
3. **Privacy inside the account menu would hide a tested button.** The handoff puts Privacy in the avatar menu, but image C shows it as a nav button next to Library and Topics, and `App.test.tsx` clicks `button 'Privacy'`. This spec follows image C: Privacy stays a nav button, and the account menu holds only the email and Sign out (R-4, Decision 1).
4. **Two `h1` texts change, not one.** Besides "Captured items" → "Your library", the Topics view's `h1` changes from "Topics" to "Your topics". `App.test.tsx` asserts these four times on `main` ("Captured items" at lines 158, 923 and 947; "Topics" at 917), and line 1027 checks there is exactly one `h1`, which must stay true.
5. **"`{n}` links saved" isn't true at 50.** The library loads only the latest 50, so 50 can mean "50 or more". R-5 says "Your latest 50 links" when the page is full.
6. **Copy link can fail.** `navigator.clipboard.writeText` rejects without permission or outside a secure context. R-10 gives a failure message.
7. **One PR or four?** BAC-93 first said "the implementation in one pull request"; the handoff says four small PRs. The plan uses four, each green and reviewable alone (Decision 2). The issue text was updated to four PRs on 2026-12-15.
8. **Scope.** BAC-93 first covered the whole dashboard. This spec covers the library and the Topics page, and (added 2026-12-16 at Habib's request) the look of the privacy page, so it matches the extension's privacy settings page (R-22). The sign-in page only gets the shared tokens and fonts; anything more is a later spec.
9. **Fonts cost bytes.** BAC-93 says "no slower pages". R-1 limits the fonts to the Latin subset and five weights, and validation measures the built `dist` before and after.

## 3. In scope

The library (grid and list), search results, filter chips, the app bar and account menu, the Topics list as shelves, the topic page restyle, generated previews, tokens and self-hosted fonts, and the privacy page restyled to match the extension's privacy settings page (R-22).

## 4. Out of scope (handoff §8)

Real thumbnails (Option P), a topic tag on items (Option T), bulk delete (Option B), paging the library past 50 (now BAC-95), topic-scoped search, topic descriptions, Unread, Favourites, a sidebar. Any of these needs its own spec. Option P and Option T also need a proposal or a schema and class-diagram change first.

## 5. Requirements

### Foundation

- **R-1 Tokens and fonts.** `index.css` defines the handoff §3 tokens as custom properties on `:root`, and every new style uses them. Inter (400, 500, 600) and Space Grotesk (600, 700) are bundled from `@fontsource/*` (Latin subset only), imported in `main.tsx`. No CDN, no `<style>` text injected, and React `style` objects only for per-item computed colours.
- **R-2 Focus and motion.** Every interactive element shows `outline: 2px solid var(--accent); outline-offset: 2px` on `:focus-visible`. Where a control draws no outline of its own (the search input), its field draws the same ring around itself. Targets are at least 44×44 px. Under `prefers-reduced-motion` there is no hover lift and no shimmer.

### App bar and search

- **R-3 App bar.** A white bar with the logo, nav buttons **Library**, **Topics** and **Privacy**, and an avatar button. The current view's button has `aria-current="page"` and the accent tint. The accessible names `Library`, `Topics` and `Privacy` don't change.
- **R-4 Account menu.** The avatar button (the first letter of the email, `aria-label="Account"`, `aria-haspopup="menu"`, `aria-expanded`) opens a menu with the signed-in email as text and **Sign out**. Keyboard behaviour as R-10.
- **R-5 Title row.** `h1` "Your library" and a sub-line: "`{n}` links saved" when fewer than 50 are loaded, "Your latest 50 links" when the page is full; no sub-line while search results are shown. On the right, the view toggle (R-12). *BAC-95 R-7 replaces the full-page rule: "Your latest `{n}` links" while a next page exists.*
- **R-6 Search form.** `SearchForm`'s props and behaviour stay. One 52 px field with a search icon, a visually hidden label "Search your library", and an icon submit button `aria-label="Search"`. Mode becomes a `fieldset` with a visually hidden legend "Search mode" and three radios (Semantic, Keyword, Hybrid). Changing the mode still doesn't search (BAC-60 Decision 2). **Clear** shows as a text button when a search is shown.

### Previews

- **R-7 `previewFor(item)`** is a pure function in `preview.ts` that returns `{ kind, host, monogram, monogramBg, tint, overlay }`. `kind` follows the handoff §4 rules in order (video, code, doc, shop, social, generic), matching host and path case-insensitively. The host lists are one exported constant. `host` drops `www.`. An unparsable `sourceUrl` gives `kind` from `platform` alone, `host` "", and monogram "?". The same item always gives the same preview.
- **R-8 `cleanTitle(title)`** removes a leading `(n) ` counter, then a trailing site name after the last ` | `, ` - ` or ` · ` when that part is shorter than 30 characters, trims the result, and cuts it at 60 characters with `…`. If nothing would be left, it returns the original title.
- **R-9 `<Preview>`** draws the six kinds as in handoff §4 at sizes `card` (16:9), `thumb` (120×68) and `tile` (16:10). It is `aria-hidden="true"`, and the text it draws (the overlay title, the site letter) comes from `data-*` attributes through CSS `content: attr()`, so the title appears once as text on the page (tests and find-in-page see one copy). Text on a tint passes 4.5:1 (ink on the pale tints, white on the deep ones). The code preview uses fixed placeholder bars, never code text. The shop preview never shows a price.

### Library

- **R-10 Card (grid view).** A card with the preview, a meta line (monogram and host, plus the date in search results, which have no day headings), the title (heading level from props, 2-line clamp, full title in `title`), the snippet in search results, and a footer with **Open** (a link with `aria-label="Open source"`, only when `isWebUrl`) and **More** (`aria-label="More actions for <title>"`, `aria-haspopup="menu"`, `aria-expanded`). The More menu has "Open in new tab" (only when `isWebUrl`), "Copy link", a divider and **Delete** (`aria-label="Delete <title>"`, in `--danger`). Delete calls the existing `onDelete(item)` and the existing `ConfirmDialog`. Copy link announces "Link copied." in the polite status region, or "Couldn't copy the link." if the clipboard refuses. Menus follow the menu-button pattern: focus moves to the first item on open, arrow keys move, Home/End jump, Escape closes and returns focus to the trigger, Tab or a click outside closes. When the confirm dialog closes, focus returns to the More button. The card itself is not a link.
- **R-11 List row (list view).** The thumb preview (hidden below 520 px), the title on one line with an ellipsis, a meta line (monogram, host, local time `HH:mm` in day groups or the date in search), the snippet in search results, and three 44×44 actions: Open (a link named "Open source", as on cards), Copy link (`aria-label="Copy link for <title>"`, since every row has one) and Delete (`aria-label="Delete <title>"`); Open and Copy link only for a web URL. Rows have no More menu. At thumbnail size a preview shows one thing (a video its play badge, shop and social their icon, the others a short title). The actions sit at 70 % opacity (above WCAG 1.4.11's 3:1) and go to full on row hover or `:focus-within`; on touch screens (`hover: none`) they are always at full strength. They are never hidden from the keyboard.
- **R-12 View toggle.** Two buttons, `aria-label="Grid view"` and `"List view"`, with `aria-pressed`. Grid is the default. The choice is stored as `localStorage['tt.libraryView'] = 'grid' | 'list'` inside try/catch; any other stored value means grid, and storage that throws is ignored. Nothing else is written to storage.
- **R-13 Day groups.** Without a search, items are grouped by the local calendar day of `capturedAt`, newest first. Labels are "Today", "Yesterday", then `Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' })`. The label is an `h2` and item titles are `h3` (outline: h1 › day h2 › item h3). An item with an unparsable `capturedAt` goes into a last group "Earlier".
- **R-14 Search results.** "Results for “…”" `h2`, ranked order, no day groups, item titles `h3`, the snippet under the title (2-line clamp). Search's Load more, Clear and the superseding logic are unchanged.
- **R-15 Filter chips.** When no search is shown: All, Videos, Articles, Code, Shopping, Social, Other, mapping to kinds video, doc, code, shop, social, generic. Only All shows a count. A chip that would match nothing is hidden. Chips are buttons with `aria-pressed` and filter the loaded items client-side. If a filter leaves nothing: "No links of this kind in your latest 50." (*BAC-95 R-8 changes this text and adds Load more.*) The chosen chip then stays visible and pressed even with no items. The filter is kept through list reloads (a delete reloads the list) and resets to All when the account changes.
- **R-16 States.** Today's texts and roles stay. While the list loads, 6 skeleton cards show in place of the grid (`aria-hidden`, shimmer off under reduced motion). The "Loading your items…" status text stays for screen readers.

### Topics

- **R-17 Shelves.** The Topics list (not-selected branch) shows `h1` "Your topics" and a sub-line "`{total}` links in `{count}` topics, grouped automatically." (`total` is the sum of `itemCount`). Then one `<section aria-labelledby>` per topic, in the server's order. Each section has an `h2` with a colour dot (from a hash of `topic.id`, inside the heading and `aria-hidden`, so a name that wraps keeps it on its first line) and the name or "Updating…", a count pill, the existing badges ("Being updated", "Summary available" / "No summary yet"), and an **Open topic →** button whose accessible name stays `Open topic <name>`.
- **R-18 Shelf items.** Each shelf shows its first 4 items from `loadTopicItems(token, topic.id, undefined, 4)`. `loadTopicItems` gains an optional `limit` (default 25, unchanged for the topic page). At most 3 shelf requests run at a time. Each shelf shows 4 skeleton tiles until its own answer arrives. An answer for a shelf that was reloaded, or after the page unmounted or the account changed, is dropped. A failed shelf shows "Couldn't load these items." and a **Try again** button (`aria-label="Try again: <name>"`, since every failed shelf has one); the rest of the page keeps working. Opening a topic stops the shelves; going back loads the list and its shelves again.
- **R-19 Tiles.** A tile is one link to the source (through `isWebUrl`, now in `urls.ts`; a plain `div` if that fails) with the tile preview, the title (2-line clamp) and "host · date". The accessible name is the title (`aria-label`). No delete.
- **R-20 Topic page.** Structure, `SummaryPanel` and texts stay. "Back to topics" is a text button with a ← icon (name unchanged). The topic name `h2` uses Space Grotesk 32/700. The summary sits in a white card. "Items in this topic" (`h3`) is the card grid with item titles `h4`, the Open link only (no More menu), and the existing Load more.

### Responsive

- **R-21 Narrow screens.** At 360 px: the app bar wraps with the nav still visible, the view toggle sits under the title, chips scroll sideways, the grid has 1 column, list thumbnails are hidden, and each topic shelf scrolls sideways (one tile and the edge of the next) instead of stacking four tall tiles. No horizontal page scroll.

### Privacy page

- **R-22 Same look as the extension's privacy page.** `PrivacyPage` takes the layout and styles of the extension's privacy settings page (BAC-94 R-16 to R-18, `extension/entrypoints/privacy/`), inside the dashboard's own app bar:
  - A section nav beside the content, above it below 820 px, with an in-page link to each section; the current section is highlighted where `IntersectionObserver` exists, and the links work without it.
  - The `h1` "Privacy settings" moves from the title row into the page, with one intro line under it: "Changes are saved to your account once you confirm them. Pausing tracking, the video rule and reminders are in the extension's privacy settings." The status and alert lines sit under the intro.
  - Each section is a white card with an `h2`, in the extension's order: **What TopicTrail may capture** (was "Consent": the allowed types as chips, "Consent given on <date>." and Withdraw consent as an outline danger button), **Excluded sites** (the hosts in a bordered list, an "Excluded by default." pill on the default sites, Remove as a danger text button, the "Add site" label above the field), **Delete data** (the two date fields side by side, then Delete everything with Delete all data as an outline danger button) and **Account** (Sign out and Export my data as outline buttons, Delete my account as an outline danger button).
  - The extension-only sections (Tracking, When a video counts, Reminders) are not added; the dashboard has no such controls (pausing was removed from the dashboard on 2026-11-24, BAC-59 R-4).
  - Behaviour stays as BAC-59 specifies: the same requests, `ConfirmDialog`s, messages, roles and accessible names. The only text changes are the consent heading and sentence, the chips and the intro line. Targets stay 44 px (R-2).

### Fixes from the manual check (added 2026-12-16)

- **R-23 Focus on the topic pages.** "Open topic" and "Back to topics" disappear when pressed, so focus moves on: opening a topic focuses its name `h2` (`tabIndex={-1}`, with no focus ring, since a heading is not a control); Back focuses that topic's **Open topic** button once the list is loaded again (once only; if the topic is gone, focus stays where it is).
- **R-24 Short dates.** Cards and rows in search results, topic-page cards and shelf tiles show the date as `Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' })` ("Nov 29"), with the year only when it isn't the current year, like the mockups and the day headings. An unreadable date shows nothing.
- **R-25 Destructive dialogs.** `ConfirmDialog` takes `danger`; its confirm button is then drawn in `--danger` (as Delete in the menus). It is set for Delete item, Withdraw consent, Delete items, Delete all data and Delete my account; not for Exclude site and Remove site.
- **R-26 No sign-in flash.** Until Firebase reports who is signed in, the page shows an empty, `aria-busy` main area instead of the sign-in screen. At phone size a tile's code preview shows three bars, so the bars never run into the two-line title (R-9).

## 6. Decisions

1. **Privacy stays a nav button** (What the handoff missed 3). It matches image C, keeps the test, and leaves the account menu for account things.
2. **Four PRs, not one** (What the handoff missed 7). Each is small enough to review and passes CI alone: (1) tokens, fonts, app bar, search form; (2) previews, cards, grid, day groups, chips, More menu; (3) list rows and view toggle; (4) shelves, tiles and the topic page. A fifth, (5) the privacy page (R-22), was added on 2026-12-16, and a sixth, (6) the fixes from the manual check (R-23 to R-26), the same day. If Samuel prefers one PR in review, the steps stay the same.
3. **Generated previews only** in v1. Real thumbnails would break the CSP or need a server feature (handoff §8, Option P).
4. **The deliberate test changes** are exactly those in "What the handoff missed" 1, 2 and 4, plus three found while building: in PR 4, `TopicsPage.test.tsx`'s fetch stub answers shelf requests (`limit=4`) at once with no items, as it already does for summaries, so its numbered requests stay the list and the topic page (the new shelf tests use their own stub); `ItemRow.tsx` and `ItemRow.test.tsx` are removed (cards replace the row everywhere) and the `isWebUrl` test moves to `urls.test.ts`; in PR 2, one assertion that found an item title as `h2` now expects `h3` (R-13 moves titles under the day heading); and in PR 1, an `App.test.tsx` test (R-17 of BAC-61) lists every labelled button on the Topics view and expects only the topic rows; the app bar's Account button is labelled too, so the list is scoped to `ul.topics`. In PR 5, one assertion in `PrivacyPage.test.tsx` matched the old consent sentence ("video, article") and now expects the chips (R-22). In PR 6, one assertion in `App.test.tsx` that expected `toLocaleDateString()` in a search-result row now expects the short date (R-24). Every other existing test passes unchanged.

## 7. Open questions

1. Does Samuel agree to four PRs (Decision 2)? Habib builds them and Samuel reviews.
2. *Decided 2026-12-16 (Samuel's review on #165):* the row actions from mockup B were at 35 %, below WCAG 1.4.11's 3:1 until the row was hovered or focused. They now sit at 70 %, and at full strength on touch screens (R-11).
3. Should the redesign be deployed as part of BAC-93 (it says so, and that closes BAC-90), or after the hand-in?
