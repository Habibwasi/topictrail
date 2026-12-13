# BAC-93 – Dashboard redesign: validation

How to prove each requirement in `requirement.md`. Vitest covers logic and the pages with mocked `fetch` and Firebase. The harness in `dashboard/harness/` covers what a unit test cannot see: rendered layout, contrast, size, speed and a whole flow in a real browser, all with synthetic data and a fake sign-in. Manual checks cover the running stack and the deployed site.

## 1. Commands

Same as CI:

```
cd dashboard
npm run lint
npm run compile
npm test
npm run build
```

Harness (not in CI; needs a local browser from `npx playwright install chromium`):

```
cd dashboard
npx vite --config harness/vite.harness.config.ts        # dev server with the synthetic API, port 5199
node harness/shoot.mjs                                  # frames, axe-core scan, layout numbers
npx vite build --config harness/vite.harness.config.ts
npx vite preview --config harness/vite.harness.config.ts
node harness/measure.mjs                                # row counts, timings, layout shift
npm run build && node harness/size.mjs                  # production build size
node harness/flow.mjs                                   # the real-flow script
```

## 2. Automated tests (Vitest)

### Rules that must not change

| Test | Requirement |
|---|---|
| With a marker as search text, as a topic name and as an item title: after search, opening a topic, an error, a view change and sign-out, the marker is in none of `location.href`, `location.hash`, `history.state`, `localStorage`, `sessionStorage`, `document.cookie`, `document.title` or any `console.*` spy; `pushState` and `replaceState` spies were never called | R-1 |
| A topic id never appears in `location.hash` after opening a topic from the list or from a row | R-1, R-11 |
| `noRawHtml.test.ts` unchanged and passing; a title, snippet, topic name and summary text containing `<img src=x onerror=…>` render as literal text in the new row, topic row and summary | R-2 |
| A row whose `sourceUrl` is `javascript:` or `data:` shows the title as text with no link; a web URL is used unchanged with `target="_blank"` and `rel="noopener noreferrer"` | R-3 |
| For a plain, a stale and an expanded summary: the notice text equals the constant in `SummaryPanel.tsx`, comes before the overview in document order and is not inside a closed disclosure; the written time is shown | R-4 |
| For a summary whose sections all have `sourceIds`, and one whose sections have none: at least one source link is visible without a click | R-4, R-27 |
| Every existing BAC-59 dialog test (Cancel focused, `Escape`, nothing sent before confirm, typed `DELETE`, typed email, backup note) passes; deleting from the new row control opens the dialog and sends nothing until confirmed | R-5, R-23 |
| Every existing message test of BAC-59, BAC-60 and BAC-61 passes with its text unchanged; problem `title` and `detail` markers appear nowhere | R-6 |
| `hostingConfig.test.ts` unchanged and passing | R-7 |
| The requests sent for the library, a search, a topic page, Generate and each privacy action have the same method, path and body as before, apart from `cursor` and `contentType` on the list and the one `GET /v1/topics` from the library | R-8 |
| With each `features.ts` switch off, its control is disabled and no request is sent, as today | R-9 |

### Navigation, search, library

| Test | Requirement |
|---|---|
| All three destinations are present on every view; exactly one has `aria-current="page"`; the navigation has its label; each view has one `h1`; the skip link is first in tab order | R-10 |
| Choosing a view sets the hash to its name; setting `#topics` or `#privacy` and firing `hashchange` switches the view; an unknown or empty hash shows the library; mounting with `#privacy` opens Privacy; sign-out and an account switch end at `#library` | R-11 |
| With a search shown, a hash change to `#topics` ends the search as leaving the library does today | R-11 |
| `document.title` per view and signed out; on a topic page it is "Topics – TopicTrail" | R-12 |
| Signed-out page: texts, button, status and alert lines as before | R-13 |
| The field has the accessible name "Search your library", `type="search"`, `maxLength` 500, `autoComplete="off"`; typing sends nothing; Enter and the Search button send one request; `Escape` in the field with a search shown returns to the list; `/` pressed on the page focuses the field, and does nothing while a text field or a dialog has focus | R-14 |
| No mode group before a search; it appears with the search in flight and with results; choosing "Keyword" sends one request with `mode=KEYWORD` and the same text from the first page; "Load more" and the re-run after a delete keep that mode; Clear and an account switch reset to Semantic; the candidate-cap `422` text is unchanged | R-15 |
| Heading and count are both shown; the count is inside the single status region | R-16 |
| A row shows the title as a link and no "Open source" link; the meta line shows kind, host without `www.`, "Watched 92%" for a video, "Read 81%" for an article, nothing for a missing or zero score; the full title is the link's accessible name | R-17, R-18 |
| `days.ts`: an item from today, yesterday, six days ago and last year gets "Today", "Yesterday", the weekday and date, and the date with the year; an item at 23:59 and one at 00:01 local time fall under different headings; search results have no day headings and show a date per row | R-19 |
| `loadItems` sends `limit=50`, plus `cursor` and `contentType` when given, and returns `nextCursor`; "Load more" appends page 2 and skips a duplicate id; a null `nextCursor` shows no button; a `422` on "Load more" shows the text, keeps page 1 and hides the button; a delete reloads from the first page | R-20 |
| "Videos" sends `contentType=VIDEO`, "Articles" `contentType=ARTICLE`, "All" none; a change reloads from the first page; each filtered empty text; the filter is hidden during a search and resets on account switch | R-21 |
| Topic names appear on rows after `GET /v1/topics` answers; the list is shown before it answers; a failed or late answer shows rows without a topic and no alert; a `null` name shows "Updating…"; clicking opens that topic's page; an answer for a previous account is dropped | R-22 |
| Every library and search row has a button named "Delete <title>"; topic-page rows have none | R-23 |

### Topics, summary, privacy, theme

| Test | Requirement |
|---|---|
| A topic with a summary shows "Summary"; one without shows no summary badge; a stale named topic shows "Being updated"; an unnamed stale topic shows "Updating…" and no "Being updated" | R-24 |
| The topic page has the "Summary" and "Items" switch with "Summary" chosen first; choosing "Items" shows the list; the "Topics" control returns to the list and reloads it | R-25 |
| A stale summary shows the stale text and "Refresh summary" in the status line; a stale topic with no summary shows the topic notice; a stale topic with a stale summary shows at most two notice boxes | R-26 |
| With `sourceIds` on every section, the whole list is inside a closed "All sources (N)" control and each section lists its own; with a section lacking `sourceIds`, the whole list is open; timestamps are text, hrefs equal the API's URLs | R-27 |
| Every existing BAC-61 test for Expand, Generate, Refresh, polling, timeout, `403` and `404` passes | R-28 |
| The four sections in order, each control present; the Account section has no "Sign out"; the account control has one | R-29 |
| The listed buttons carry the danger class and the others do not; each destructive dialog's confirm button carries it | R-30 |
| Added sites are listed; default sites sit in a closed "N default sites" control; opening it shows each with "Remove"; removing a default site sends the full list without it; adding a site sends the full list including the folded defaults; both empty texts | R-31 |
| Choosing "Dark" sets `data-theme="dark"` on the root element and stores `dark` under `topictrail-theme`; "System" removes the key; a stored `light` is applied at start; a stored value that is neither word is ignored and removed; after a full session the only `localStorage` key is `topictrail-theme` and `sessionStorage` is empty; the key survives sign-out | R-35 |
| Switching view moves focus to the `h1`; closing a dialog or the account control returns focus to its opener | R-45 |
| Status, alert and `aria-busy` checks of the earlier specs pass | R-46 |

## 3. Frames

`shoot.mjs` renders each frame at 1440x900 and 390x844 in the light and the dark theme. The prototype uses the same list and numbers, so a frame of the implementation is compared with the locked frame of the same name (R-49). The baseline of `main` has frames for the states that exist there.

| Group | Frames | Requirement |
|---|---|---|
| Signed out | plain; sign-in failed; "Your account was deleted." notice | R-13, R-47 |
| Library | loading; list with day headings; more to load; empty; filtered empty (Videos, Articles); error; session ended; keyboard focus on a row link and on a delete control; long title; item without host, score and topic | R-17 to R-23, R-47 |
| Search | searching; slow first search; results with mode group; more to load; no results; unavailable; too many items for Keyword or Hybrid; text too long | R-14 to R-16, R-47 |
| Delete dialog | plain; busy; failed | R-5, R-30, R-47 |
| Topics | loading; list; empty; error; stale topic; unnamed topic | R-24, R-47 |
| Topic page | summary loading; shown; expanded; stale; absent; generating; timed out; not switched on; not available yet; items loading; items empty; items error; phone with "Items" chosen | R-25 to R-28, R-47 |
| Privacy | loading; error; page with default sites folded; default sites open; no added site; no consent; field error; site limit reached; export preparing; export saved; each dialog plain, typed, busy and failed; account deleted | R-29 to R-31, R-47 |
| Controls | each kind of button, field, option group and link in rest, hover, focus and disabled | R-30, R-32, R-45, R-47 |
| Account control | closed; open with each theme choice | R-10, R-35 |

## 4. Harness checks

| Check | How | Requirement |
|---|---|---|
| H1 Size | `size.mjs` reads `dist/assets` after `npm run build` and fails if the JavaScript is over 371 kB raw or 114 kB gzip, or the CSS over 12 kB raw or 4 kB gzip; it also fails if `dependencies` in `package.json` differs from `main` | R-37 |
| H2 Requests | `measure.mjs` records every request of the first signed-in view: three static files, `/v1/items`, `/v1/topics`, and no other origin; `flow.mjs` fails on any request to another origin during the whole flow | R-7, R-38 |
| H3 Speed | `measure.mjs`, median of 7 runs at 390x844 with the CPU slowed four times: each of the four steps at most 10% over its baseline; layout shift under 0.02 on the library and the topic page | R-39 |
| H4 Density | `measure.mjs` counts fully visible library rows (at least 12 and 9) and reads the y position of the first summary line on the stale-topic frame at 390x844 (under 500) | R-40 |
| H5 axe-core | `shoot.mjs` runs axe-core with the WCAG 2.0, 2.1, 2.2 A and AA and best-practice rules on every frame, both sizes, both themes: no violation | R-41 |
| H6 Contrast | A script computes the ratio of every token pair in use (text on each background, boundaries and focus ring on each background) for both themes from the values in `index.css`: text at least 4.5, boundaries and focus at least 3 | R-32, R-42 |
| H7 Targets | `shoot.mjs` measures every visible control on every frame: none under 24px; none under 44px high on the 390px frames | R-43 |
| H8 Narrow and zoom | `shoot.mjs` renders the main frame of each view at 320px width and at 1440px with 200% zoom: document width equals viewport width, no control past the edge | R-44 |
| H9 Tokens | `shoot.mjs` collects computed font sizes, radii and families over all frames: at most six sizes, three radii, two families; no computed font family is a web font; no `<img>` and no `url(` to another origin | R-7, R-33, R-34 |
| H10 Motion | With reduced motion emulated, no element has a transition or animation duration above 0 | R-36 |
| H11 Keyboard | `flow.mjs` runs the primary flow with key presses only (Tab, Enter, `Escape`, `/`, arrow keys) and checks after each step that the focused element is visible and has an outline of at least 2px | R-45 |
| H12 Real flow | `flow.mjs` on the production build with the synthetic API: sign in, list, load more, filter, search, change mode, open a topic from a row, expand the summary, Privacy, add a site (cancel, then confirm), delete an item, switch theme, back and forward, reload on `#topics`, sign out. Fails on a console error, a hash other than the three names, a storage key other than `topictrail-theme`, or a title containing the marker or a topic name | R-1, R-10 to R-12, R-35, R-47 |
| H13 Parity | `prototype/COMPARISON.md` lists every difference between the implementation's frames and the locked revision's frames; no blocker or major is left open | R-49 |
| H14 Screenshot gate and blind review | The gate report has no blocker on any frame. `prototype/REVIEW.md` holds each round's scores for the new screens, the baseline and the reference products, and the fixes applied | R-47, `plan.md` step 13 |

## 5. Manual checks

Local Docker stack (server, Postgres) plus `npm run dev`, signed in with a test account that has more than 50 captured items and at least one topic with a summary. M1 to M4 are repeated on `https://topictrail.web.app` after the deploy.

| Check | Requirement |
|---|---|
| M1 Find a captured video three ways: by scrolling to its day, by searching for what it was about, by opening its topic from its row. Each ends on the original page in a new tab | R-17 to R-22 |
| M2 DevTools, Network and Application: during M1 the address bar shows only `#library`, `#topics` or `#privacy`; storage holds at most `topictrail-theme`; no request leaves the origin except Firebase sign-in | R-1, R-7, R-11, R-35 |
| M3 "Load more" reaches items older than the newest 50; "Videos" and "Articles" list only that kind; the percentages match what was watched or read | R-18, R-20, R-21 |
| M4 Back and forward move between the three views; a reload stays on the view; Back on a topic page leaves the Topics view | R-11 |
| M5 On a phone (or 390px emulation): no sideways scroll on any view; every control can be tapped; the topic page's switch works | R-43, R-44 |
| M6 With a screen reader (VoiceOver): the navigation, the search form, a result row, the summary notice and a confirm dialog are announced with their names and states | R-10, R-45, R-46 |
| M7 Switch the system between light and dark with "System" chosen, then choose each theme by hand; reload | R-35 |
| M8 Every privacy action once on test data: add and remove a site, a default site from the folded group, withdraw consent, delete a range, export, delete one item from a row | R-5, R-29 to R-31 |
| M9 A topic with a stale summary: notice first, one status line, Refresh works; Expand and "Show short version" | R-26 to R-28 |
| M10 Firefox and Safari: the library, a search, a topic page and the Privacy page look and work as in Chromium | R-47 |
| M11 Samuel compares the implementation with the locked prototype revision and accepts it | R-49 |

Proof of R-48: CI on the pull request. Proof of R-50: the pull request itself (one branch, changelogs, README, dated notes in the four earlier specs).

## 6. Results

Filled in by the code commits on `samuel/dashboard-redesign` before the pull request is opened.
