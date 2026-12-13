# BAC-93 – Dashboard redesign: requirements

Linear: BAC-93 (Dashboard: UI/UX redesign; assignee Samuel). Samuel owns the task and decides the open points in section 6. Habib reviews once, in the single pull request at the end (section 7).
Builds on: BAC-27 (dashboard skeleton), BAC-59 (privacy page, `api.ts`, `ConfirmDialog`), BAC-60 (search), BAC-61 (topics view and summary), the BAC-65 follow-up (search mode switch). All merged.
Changes rules from: BAC-59 R-9 and R-13, BAC-60 R-1 and R-4, BAC-61 R-2, R-6, R-9 and Decision 4, BAC-65 Decision 2. Section 6 says how. No other rule of those specs changes.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

**Status of the open points.** Samuel has not answered the seven open questions yet. Every answer in section 6 is marked "Proposed, waiting for Samuel's answer". Requirements that depend on one name the decision, so a different answer changes a known set of lines.

## 1. Goal

A signed-in user finds a captured video or article again within a few seconds: by scanning recent days, by typing what it was about, or by opening its topic. They can see what TopicTrail stored and remove it without help. The dashboard works on a phone, has a dark theme, and shows more items per screen with less text around them. Only the presentation changes: every request, every confirmation and every privacy rule stays as it is.

For the thesis, a test user or examiner can see passive capture (why an item is in the archive), search by meaning, topic grouping with summaries, and the privacy controls on screens that fit one screenshot each.

Must never happen:
- Search text, a topic name, a topic id, an item title or summary text ends up in the address bar, browser history, storage, cookies, the page title, the console or an error message.
- A summary is shown without the machine-written notice before it, or without links to its sources.
- A change (deleting, excluding or removing a site, withdrawing consent) is sent without the confirmation the current page asks for.
- The page asks a third party for anything: an image, a font, a script, a favicon, a thumbnail.
- A title, snippet, topic name or summary is rendered as HTML.
- The redesign makes the page slower or the download bigger than the budget in R-37 to R-40.
- A phone user has to scroll sideways.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-93 | Redesign the dashboard's look and use. Keep it fast and uncluttered. |
| Audit of `main` at `af8bb50` (2026-12-13) | A copy of `dashboard/` run with synthetic data and a fake sign-in: 31 states at 1440x900 and 390x844, an axe-core scan, layout and timing numbers, the production build size. The numbers in this spec marked "baseline" come from it. `plan.md` step 1 puts the scripts in the repo so they can be re-run. |
| `dashboard/README.md` | The rules each screen follows today (search, topics, summary, privacy page, hosting headers). |
| `docs/design/api/openapi.yaml` | `GET /v1/items` takes `cursor`, `contentType`, `topicId`; `ContentItem` carries `contentType`, `engagementScore` and `topicIds`; `Topic { id, name (string or null), itemCount, isStale, hasSummary }`. Nothing in this spec needs a field or a route that is not there. |
| BAC-59 spec | R-3 (confirm first), R-9 (a "Delete" button on each library row), R-11 (typed `DELETE`), R-13 and R-27 (account section), R-32 (backup note in delete confirmations), Decision 12 (no pause control in the dashboard). |
| BAC-60 spec | R-1 (search form), R-4 (result rows), R-8 (search text only in React state), Decision 1 (search on submit), Decision 3 (search state out of the URL). |
| BAC-61 spec | R-2 (topic rows with badges), R-6 (topic items), R-7 to R-13 (summary, notice, sources, Expand, Generate), R-14 (no HTML), R-15 (text only in state, `no-store`), Decision 3 (no Delete on the topic page), Decision 4 (no router, no URL per topic), Decision 6 (source URLs never rewritten). |
| BAC-65 Decision 2 | The mode switch (Semantic, Keyword, Hybrid) exists so the evaluation can compare modes from the dashboard. Changing it does not search. |
| `dashboard/firebase.json` | The Content Security Policy: scripts, styles, images and connections from the same origin only (plus what Firebase sign-in needs). |
| BAC-90 | The deployed dashboard is older than `main`. The deploy at the end of this task closes it. |

### What the request missed

Found in the audit; each is a requirement below.

1. **The library stops at 50 items.** `loadItems` asks for `limit=50` and ignores `nextCursor`. Only search and topic pages have "Load more". Older items can be reached only through search or a topic (R-20).
2. **The phone layout is broken.** The header buttons do not wrap: the page is 503px wide on a 390px screen and "Sign out" is off screen (R-44).
3. **Three items fit on a desktop screen, two on a phone.** Each item is a card 173 to 202px tall and the first one starts at y=350 (R-17, R-40).
4. **Destructive buttons look like the main action.** "Withdraw consent", "Delete range" and "Delete all data" use the same green as "Search"; "Delete my account" uses the quiet style (R-30).
5. **You cannot go from Topics to Privacy in one step.** The header shows a different set of buttons on each view (R-10).
6. **On a phone, a stale topic shows three notices before the first word of the summary**, which starts at y=830 of 844 (R-26).
7. **Sources are listed twice** when sections carry their own sources (R-27).
8. **Input borders are too faint.** `#c3d3cd` on white is 1.55:1; a control's boundary needs 3:1 (R-42).
9. **The page uses fields it ignores.** `engagementScore` and `topicIds` are in every list answer and say why an item is there and where it belongs (R-18, R-22).
10. **The page title is "TopicTrail" on every view and `index.html` has no icon link**, although `public/favicon.svg` exists (R-12).
11. **A view name in the address bar is not captured content**, a topic name or a search is. Decision 4 of BAC-61 kept everything out; the back button leaving the dashboard is the cost users hit first (R-11).

## 3. In scope

- One top bar with the three views and an account menu; the view name in the address bar.
- Library: rows in place of cards, day headings, "Load more", a Videos and Articles filter, engagement and topic on each row.
- Search: one field, one way to clear, the mode switch shown only during a search.
- Topics list and topic page: fewer badges, summary beside items, one status line, sources once.
- Privacy page: settings layout, danger colour for destructive actions, default sites folded.
- A token set in `index.css`, a dark theme with a switch, focus styles, phone layout.
- The harness (synthetic data, screenshots, measurements, flow script) as dev-only files in `dashboard/harness/`.
- Updated tests, `dashboard/README.md`, changelogs, and dated notes in the BAC-59, BAC-60, BAC-61 and BAC-65 specs for the rules this spec changes.
- Deploy of the dashboard after the merge.

## 4. Out of scope

| Not here | Why, or where it belongs |
|---|---|
| Any server, API, schema or class-diagram change | Presentation only. Every field used is already in `openapi.yaml`. |
| The extension's pages | Separate code and issue. |
| Pause tracking or give consent in the dashboard | Extension only (BAC-59 Decision 12). |
| A URL per topic, a topic id or search text in the address bar | Still never (R-1, R-11). |
| Timestamp links that open a video at the cited moment | Left out (Decision 3). BAC-61 Decision 6 stays. |
| Video thumbnails and site favicons | They would ask YouTube or a favicon service about every item (R-7). |
| Search while typing, recent or saved searches | Search text is never stored; BAC-60 Decision 1 stays. |
| A statistics view, charts, totals | The API has no counts; nothing a user decides from. |
| Search inside a topic, a date filter, comparing modes side by side, selecting several items to delete, a "how your data is protected" note | Listed as "Maybe" in the proposal; not in this task (Decision 7). |
| Renaming or merging topics, tags, notes, favourites | New stored concepts. |
| A UI component library, a router package, an icon package, a web font | Size budget and CSP (R-37). |
| Logo or brand work | Not asked. |

## 5. Requirements

### Rules that must not change

These restate rules of BAC-59, BAC-60 and BAC-61. The redesign must still pass their tests, and `validation.md` adds checks for the new places text could leak (the hash, the page title, storage).

- **R-1** Search text (shown or typed), topic names, topic ids, item titles, snippets and summary text live only in React state. None of them is written to the address bar (path, query or hash), `history.state`, `localStorage`, `sessionStorage`, cookies, `document.title`, any `console.*` call or an `Error` message. `history.pushState` and `history.replaceState` are never called. Signing out or switching account drops all of it and returns to the library.
- **R-2** Nothing from the API is rendered as HTML. `src/noRawHtml.test.ts` stays and passes.
- **R-3** A link is built only from an `http` or `https` URL the API returned, unchanged, and opens in a new tab with `rel="noopener noreferrer"`. An item whose URL is anything else shows its title as plain text.
- **R-4** Every shown summary has the fixed machine-written notice, word for word as in `SummaryPanel.tsx` today, directly before the summary text and visible without any click, together with the time it was written. A summary always shows links to its sources without any click (R-27).
- **R-5** Every change still asks for confirmation first in the in-page dialog, with "Cancel" focused, `Escape` cancelling and nothing sent before the user confirms (BAC-59 R-3). The typed `DELETE` (R-11), the typed account email (R-28), the backup note (R-32) and every dialog's wording stay as they are. Deleting one item still always asks (Decision 5).
- **R-6** Messages are still chosen by problem `code` and status, never by a problem's `title` or `detail`; no response body is shown or logged. Every existing status, empty and error text keeps its wording unless a requirement below changes it.
- **R-7** The page makes no request to another origin apart from the ones Firebase sign-in makes today: no image, font, script, thumbnail or favicon from a third party. `dashboard/firebase.json` does not change.
- **R-8** Requests are the same as today plus the ones R-20, R-21 and R-22 name: the same routes, the same `cache: 'no-store'` on topic items, summary and expand, the same polling (3 s, 5 minutes), the same guards against late answers and account switches. No request body or parameter carries anything new.
- **R-9** The switches in `src/features.ts` and what they do stay.

### Navigation and page frame

- **R-10** A top bar, 52px high, on every signed-in view: a navigation region (`<nav aria-label="Main">`) with "Library", "Topics" and "Privacy", always all three, the current one marked with `aria-current="page"`; and an account control that shows the signed-in email, the theme choice (R-35) and "Sign out". The upper-case "YOUR PERSONAL LIBRARY" line and the "Signed in as …" line under the title are removed. Each view has exactly one `h1` (its name; on a topic page the topic name). A "Skip to content" link is the first focusable element.
- **R-11** The address bar's hash carries the view name and nothing else: `#library`, `#topics`, `#privacy` (Decision 2). Choosing a view sets `location.hash`; a `hashchange` (back, forward, a typed hash) switches the view; a reload opens the view the hash names. An empty or unknown hash is the library. The open topic is not in the hash: `#topics` always opens the topic list, and the browser's back button on a topic page goes to the previous view, not to the topic list (the page's own "Topics" control does that). Leaving the library still ends a shown search (BAC-60 R-10). After sign-out or an account switch the hash is `#library`. This replaces the "no router" half of BAC-61 Decision 4; the "no URL per topic" half stays.
- **R-12** `document.title` is "Library – TopicTrail", "Topics – TopicTrail" or "Privacy – TopicTrail", and "TopicTrail" when signed out. It never contains a topic name or search text, also on a topic page. `index.html` links `favicon.svg`.
- **R-13** The signed-out page keeps its texts, the "Continue with Google" button and its status and alert lines, in the new tokens, without the upper-case line.

### Search

- **R-14** The search form is the first thing in the Library view: one field (`type="search"`, accessible name "Search your library", `maxLength` 500, `autoComplete="off"`), a submit button with the accessible name "Search", and while a search is shown a "Clear" button. The visible label line above the field goes; the label stays for screen readers. The browser's own clear cross in the field is hidden, so there is one way to clear. `Escape` in the field does what "Clear" does. Search still runs on Enter or the button, never while typing (BAC-60 Decision 1). Pressing `/` outside a text field and outside a dialog moves focus to the field.
- **R-15** The mode switch is a group of three options, "Semantic", "Keyword" and "Hybrid" (accessible name "Search mode"), shown only while a search is shown or in flight (Decision 4). A first search uses Semantic. Choosing another mode while a search is shown runs that search again from its first page in the new mode; this replaces "changing it doesn't search" in BAC-65 Decision 2. "Load more" and the re-run after a delete keep the mode of the search they continue. Clear, sign-out and an account switch reset the mode to Semantic. The `422` text for Keyword and Hybrid above the candidate cap stays.
- **R-16** The results heading "Results for “<text>”" and the count ("3 results shown.") sit on one line. The count stays in the one `role="status"` region. Everything else in BAC-60 R-4 to R-12 stays: server order, the snippet as plain text (clamped to two lines), the slow-search hint, the empty text, the unavailable text, "Load more".

### Library list and rows

- **R-17** An item is a row, not a card: 56px high at widths above 520px and 64px up to 520px when the title fits one line. Line one is the title; line two is one meta line in the muted tone. Rows are separated by a 1px line. A title longer than two lines is cut with an ellipsis; the link's accessible name is the full title. In search results the snippet sits between the two lines.
- **R-18** The title is the link to the item (R-3); the separate "Open source" link is removed. The meta line shows, in this order and only when known: the kind ("Video" or "Article", from `contentType`, with a small inline glyph), the site's host name taken from `sourceUrl` without a leading `www.`, the engagement ("Watched 92%" for a video, "Read 81%" for an article, from `engagementScore` rounded to a whole percent, left out when the field is missing or 0), and the topic (R-22). In list mode the day comes from the heading (R-19); in search results and on the topic page the row also shows the capture date.
- **R-19** In list mode, rows are grouped under day headings in the user's local time zone: "Today", "Yesterday", then the weekday and date ("Tuesday 8 December"), with the year added for another year. Search results have no day headings (they keep the server's order).
- **R-20** When the list answer has a non-null `nextCursor`, a "Load more" button asks for the next page with the same `limit` and filter plus `cursor`, and appends it; items already shown are not added twice (by `id`). A `422` on "Load more" shows "Reload the list to see more.", keeps what is shown and hides the button. After a delete the list reloads from its first page, as today.
- **R-21** A filter with three options, "All", "Videos" and "Articles" (accessible name "Show"), above the list in list mode. "Videos" sends `contentType=VIDEO`, "Articles" `contentType=ARTICLE`, "All" sends no `contentType`. Changing it reloads the list from the first page. An empty filtered list says "No videos yet." or "No articles yet."; the unfiltered empty text stays "No captured items yet." The filter is hidden while a search is shown and resets to "All" on sign-out or an account switch.
- **R-22** A row whose item has a topic (`topicIds[0]`) shows that topic's name as a link-styled button that opens the topic's page in the Topics view. Names come from one `GET /v1/topics` (`cache: 'no-store'`) sent after the list request; the list never waits for it. If it fails or the topic is not in the answer, rows show no topic and no error. A topic whose name is `null` shows "Updating…". Topic names follow R-1.
- **R-23** Every library and search row keeps a delete control (Decision 5): a quiet button with the accessible name "Delete <title>", visible on the row at all times (not only on hover), at the row's right edge. It opens the same confirmation as today. This reworks BAC-59 R-9, which named a "Delete" text button. Rows on the topic page have none (BAC-61 Decision 3).

### Topics

- **R-24** A topic row is 52px high: name, item count, "Summary" when `hasSummary`, "Being updated" when `isStale` and the name is not `null`. The "No summary yet" badge is removed. A `null` name still shows "Updating…" and then needs no second badge. Order, labels for assistive technology, empty, loading and error texts stay as in BAC-61 R-2 and R-3.
- **R-25** The topic page shows the summary and the topic's items side by side from 1024px width (summary in the wide column, items in a 360px column) and, below that, a two-option switch "Summary" and "Items" with "Summary" chosen first. A "Topics" control returns to the list. The item list keeps "Load more", its texts and its heading level from BAC-61 R-6 and R-17.
- **R-26** In the summary panel the machine-written notice comes first (R-4). Under it one status line holds the written time and, when the summary or the topic is stale, the existing text "Items in this topic changed after this summary was written. Refresh it to include them." with "Refresh summary" beside it. The separate box "This topic is being updated. Its items and summary may change." shows only when no summary is shown and the topic is stale. At most two notice boxes are on screen at once. Summary text is set in the reading type of R-33.
- **R-27** Sources appear once. A section that has `sourceIds` lists its sources under it, as today. The whole-summary list "Sources for this summary" is shown open when any section lacks sources of its own, and folded under "All sources (N)" when every section lists its own, so links are always visible without a click (R-4). Timestamps stay text ("at 4:12"), links stay unchanged (Decision 3).
- **R-28** Expand, "Show short version", Generate, Refresh, polling, the timeout text, the "not switched on" and "not available yet" cases and which buttons hide work exactly as in BAC-61 R-8 and R-10 to R-13.

### Privacy page

- **R-29** The four sections (Excluded sites, Consent, Delete data, Account) stay, in this order, with the same controls, requests, dialogs and texts, laid out as a settings page: sections separated by lines, no card around each. The Account section keeps the email, "Member since", "Export my data" and "Delete my account"; its "Sign out" button is removed because the account control in the top bar has it (reworks BAC-59 R-13 and R-27 on that one button).
- **R-30** "Withdraw consent", "Delete range", "Delete all data", "Delete my account" and the confirm button of every dialog that deletes or withdraws ("Delete item", "Delete items", "Delete all data", "Withdraw consent", "Delete my account") use the danger colour. The accent fill is kept for "Search", "Add site", "Continue with Google" and "Try again". "Remove site" and "Exclude site" stay neutral.
- **R-31** Excluded sites the user added are listed first. Sites that are in the server's default list (`DEFAULT_EXCLUDED_SITES`) are grouped under a control "N default sites", folded at first; opened, each has its "Remove" button and the same confirmation as today. Folding is display only: the list sent in `PATCH /v1/settings` is built as today. With no added site the page says "No sites added." above the group; with no site at all it keeps "No sites are excluded."

### Look

- **R-32** Colours, sizes, spacing and radii are CSS custom properties in `src/index.css` with a light and a dark value each. Colour tokens: `bg` #fbfbf9 / #111413, `surface` #ffffff / #181c1b, `sunken` #f1f4f1 / #1f2523, `border` #dfe5e1 / #2a312f, `border-strong` #7b8b85 / #6f7d78, `text` #14201d / #e8edea, `text-muted` #55655f / #a3b0ab, `accent` #176b57 / #5cc4a7, `on-accent` #ffffff / #0c1a16, `accent-soft` #e1eee9 / #17332b, `danger` #a12b2b / #f08a8a, `on-danger` #ffffff / #2a0d0d, `danger-soft` #fbe9e9 / #3a1b1b, `notice-bg` #fbf3d6 / #332b12, `notice-text` #5c4a12 / #ecd893, `focus` #1a5fd0 / #8ab4ff. The accent is used for links, the one filled button of a view and the current view; `danger` only for R-30 and error text; `notice` only for the machine-written and stale notices. The prototype may adjust a value; the locked revision's values replace these in a dated note.
- **R-33** Type: the system sans-serif stack for the interface (`Inter` is removed from the stack: it was never loaded) and a system serif stack (`"Iowan Old Style", Charter, Georgia, serif`) for summary text only, so machine-written text looks different from the interface and from item titles. Six sizes: 12, 13, 15, 17, 20 and 26px. Summary text is 17px with line height 1.6 and at most 68 characters a line. Spacing steps: 4, 8, 12, 16, 24, 32, 48px. Radii: 6px (controls), 10px (dialog, notice), 999px (badge). One border width, 1px. A shadow only on the dialog. Content column 760px; the topic page 1120px.
- **R-34** Icons are inline SVG in the code, at most six (video, article, search, delete, close, external). Each is hidden from assistive technology when it sits beside text and has an accessible name when it stands alone.
- **R-35** The dark theme follows the system setting (`prefers-color-scheme`) unless the user chooses otherwise (Decision 6). The account control offers "System", "Light" and "Dark". "Light" or "Dark" is stored in `localStorage` under the key `topictrail-theme`; "System" removes the key, and any other stored value is treated as "System" and removed. This is the only thing the dashboard ever writes to storage, it holds one of two fixed words, and it stays after sign-out. The theme is applied before React renders, from the bundled script (no inline script, so the CSP is unchanged).
- **R-36** Motion: a 120 ms background change on hover; the dialog fades in over 160 ms; lists never animate; loading shows still placeholder rows of the final row height. With `prefers-reduced-motion: reduce` every transition is off.

### Size and speed

Baseline: the production build of `main` at `af8bb50`, and the harness timings (390x844, CPU slowed four times, synthetic API answering at once, median of 7 runs, build without the Firebase SDK).

- **R-37** The production build's JavaScript is at most 371 kB raw and 114 kB gzip (baseline 353.61 kB and 108.62 kB, plus 5%). Its CSS is at most 12 kB raw and 4 kB gzip (baseline 3.46 kB and 1.24 kB). `dependencies` in `dashboard/package.json` does not change; new packages may only be `devDependencies` for the harness.
- **R-38** The first signed-in view needs the three static files and at most two API calls (`/v1/items`, then `/v1/topics`), and nothing from another origin.
- **R-39** In the harness no measured step is more than 10% slower than its baseline: list visible after navigation 208 ms, open Topics 123 ms, open a topic with its summary 60 ms, search submit to results 51 ms. Data arriving does not move content that is already on screen (cumulative layout shift under 0.02 on the library and the topic page).
- **R-40** With the harness data, at least 12 library rows are fully visible at 1440x900 (baseline 3) and at least 9 at 390x844 (baseline 2). On the topic page at 390x844 the first line of summary text starts above y=500 for a stale topic with a stale summary (baseline 830).

### Accessibility

- **R-41** axe-core (WCAG 2.0, 2.1 and 2.2, levels A and AA, plus best practice) reports no violation on any frame of `validation.md`, at both sizes and in both themes (baseline: none on 10 frames, light only).
- **R-42** Text contrast is at least 4.5:1, and the boundary of every input, select and unfilled button and every focus ring at least 3:1 against its background, in both themes.
- **R-43** Every control is at least 24px in both directions, and at least 44px high at widths up to 520px (baseline: 19 of 42 library controls under 44px).
- **R-44** No view scrolls sideways at 320px width, and every view works at 200% zoom on a 1440px screen.
- **R-45** The primary flow works by keyboard alone: skip link, `/` to the search field, Enter, `Escape`, the mode switch and the filter by arrow keys or Tab, a row's link and delete control by Tab, dialogs as today. Tab order follows the screen. Every focusable element shows a 2px focus ring in the `focus` colour on `:focus-visible`. Focus returns to the opener when a dialog or the account control closes. Switching view moves focus to the view's `h1`.
- **R-46** Every state keeps what it has today for assistive technology: `role="status"` and `role="alert"` lines, `aria-busy` on lists, heading levels that step down without gaps, labels on every field.

### States

- **R-47** Every state listed in `validation.md` section 3 exists in the implementation, in both themes and at both sizes: signed out (plain, sign-in failed, account deleted notice); library (loading, list, more to load, empty, filtered empty, error, session ended); search (searching, slow first search, results, more to load, no results, unavailable, too many items for Keyword or Hybrid, text too long); the delete dialog (plain, busy, failed); topics (loading, list, empty, error, stale, unnamed); topic page (summary loading, shown, expanded, stale, absent, generating, timed out, not switched on, not available yet, items loading, items empty, items error); privacy (loading, error, page, no consent, field error, site limit reached, default sites folded and open, export preparing and saved, each dialog plain, typed, busy and failed, account deleted); and for each kind of control hover, focus and disabled.

### Quality and process

- **R-48** Lint, type check, tests and build pass in `dashboard/` (`npm run lint`, `npm run compile`, `npm test`, `npm run build`), as in CI. A test is changed only where this spec changes the rule it proves; no requirement of BAC-59, BAC-60 or BAC-61 that still holds loses its test.
- **R-49** No code is written before Samuel has approved one revision of the clickable prototype (`plan.md` step 4). The approved revision is named in this spec's change log and the implementation is compared with it frame by frame.
- **R-50** The work reaches `main` as one pull request from `samuel/dashboard-redesign` when R-1 to R-49 are proven. It carries the changelog entries, the README update and dated notes in the BAC-59, BAC-60, BAC-61 and BAC-65 specs for each rule changed here.

## 6. Decisions

All seven are **proposed, waiting for Samuel's answer**. They are the answers to the open questions of the redesign proposal. The prototype and this spec use the proposed option; an answer that differs is recorded here as a dated revision with the old wording struck through.

1. **Direction: "Quiet index".** *Proposed, waiting for Samuel's answer.* One centred column, a top bar, plain rows grouped by day, the summary beside its items on the topic page. Rejected: "Topic desk", three panes like a mail client with topics as the home view; an archive with fewer than 10 items has no topics, so the home view would be empty, and the phone version would be a second design.
2. **The hash carries the view name only** (`#library`, `#topics`, `#privacy`). *Proposed, waiting for Samuel's answer.* Never a topic id, a topic name or search text. Back, forward and reload then work between views. This supersedes the "no router" half of BAC-61 Decision 4 and is recorded there with a dated note in the code pull request; BAC-60 Decision 3 (search state out of the URL) stays. Implemented with `location.hash` and `hashchange`, no router package and no `history.pushState`, so the existing leak tests keep their meaning. Rejected: `#topics/<id>`, which puts an identifier of captured interests into history. Rejected: staying without any URL state.
3. **Timestamp links are left out.** *Proposed, waiting for Samuel's answer.* "at 4:12" stays text and the link opens the video at the start. BAC-61 Decision 6 stays: the dashboard never builds a URL the API did not return. Rejected for now: adding `t=` in the dashboard; it can come later if the server returns the timestamped URL.
4. **The search mode switch shows only while a search is active.** *Proposed, waiting for Samuel's answer.* A first search is Semantic; the switch appears with the results and choosing a mode re-runs the search (R-15). The evaluation still reaches all three modes from one screen (BAC-65). Rejected: always visible beside the field, where it reads as jargon to someone who has not searched yet. Rejected: removing it, which breaks BAC-65.
5. **A quiet delete control, still visible on every row.** *Proposed, waiting for Samuel's answer.* An icon button named "Delete <title>" in place of the text button. This reworks BAC-59 R-9; deleting still always asks for confirmation (R-5). Rejected: a control that appears only on hover, which touch and keyboard users cannot see. Rejected: a row menu, one more step for the only action in it.
6. **The dark theme follows the system, with a switch.** *Proposed, waiting for Samuel's answer.* The only stored value is the theme choice in `localStorage` (R-35). It is a setting, not captured content, and holds one of two fixed words. Rejected: system only, which leaves no way to choose on a shared or misconfigured machine. Rejected: storing it on the server, which would need an API change.
7. **No "Maybe" item is in the prototype.** *Proposed, waiting for Samuel's answer.* The prototype shows only what R-10 to R-36 describe. The items in section 4's "Maybe" row stay out of this task.

Settled without a question, because they follow from rules that already exist:

8. **Search stays in the Library view**, not in the top bar on every view. Search state then keeps the rules of BAC-60 (it ends when the user leaves the library), and the top bar fits a 320px screen.
9. **The filter applies to list mode only** (R-21). Search with a content-type filter changes what the candidate cap counts (BAC-55 R-20) and needs its own messages; it is not needed to find an item.
10. **No class-diagram, schema or API change.** `WebApp` already has browse, search, topics, summary and privacy operations; this task changes how they are shown.

## 7. Dependencies and assumptions

- `engagementScore`, `contentType` and `topicIds` are in every `GET /v1/items` answer on `main` (BAC-41, BAC-57). The item guard accepts an item without them and the row then leaves that part out (R-18, R-22).
- `GET /v1/items` accepts `contentType` and `cursor` in list mode (BAC-41).
- The summary routes behave as BAC-61 assumes. Nothing here depends on the model endpoint being deployed.
- Habib is not asked to review before the final pull request. He runs his check on that pull request and merges it; the deploy follows.
