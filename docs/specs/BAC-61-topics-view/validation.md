# BAC-61 – Dashboard topics view and topic summary: validation

How to prove each requirement in `requirement.md`. Vitest covers the request builders, the guards, the polling and the pages with mocked `fetch` and Firebase; manual checks cover the running stack and the browser.

## 1. Commands (same as CI)

```
cd dashboard
npm run lint
npm run compile
npm test
npm run build
```

## 2. Automated tests

### `src/topics.test.ts`

| Test | Requirement |
|---|---|
| `listTopics(token)` calls `/v1/topics` with the bearer token and returns the topics in the server's order | R-2 |
| Guard accepts a topic with `name` string and with `name` null; rejects a missing `id`, a string `itemCount`, a missing `isStale` or `hasSummary` | R-2 |
| `loadTopicItems(token, id)` calls `/v1/items?topicId=<id>&limit=25`; with a cursor, the same plus `cursor=` | R-6 |
| `404`, `422`, `429`, `503 UNAVAILABLE` and a plain `503` reach `topicsMessage` and give the texts of R-3; a problem `title`/`detail` marker never appears | R-3 |

### `src/summary.test.ts`

| Test | Requirement |
|---|---|
| `getSummary`, `requestSummary` and `expandSummary` use `GET`, `POST` and `POST` on `/v1/topics/<id>/summary` and `…/summary/expand`; an id with `/` or `?` is encoded | R-7, R-8, R-11 |
| Guard accepts a full summary with and without `sourceIds` and `sourceTimestampSec`; rejects empty `sources`, a missing `generatedAt`, a section without `body`, a non-array `sourceIds`; ignores an extra field | R-9 |
| `summaryMessage`: `403` with code `SUMMARIES_DISABLED` and a `403` with another code → the "not switched on" text; `403 CONSENT_REQUIRED` → the consent text; `429`, `503`, network, guard failure → the texts of R-13 | R-13 |
| Polling, fake timers: first GET only after `intervalMs`; stops and calls `onSuccess` once when `generatedAt` differs from the baseline; no further timers or requests afterwards | R-12 (a) |
| Polling with no baseline: any valid summary ends it | R-12 (a) |
| Polling with the same `generatedAt` keeps going; `404` keeps going; after `timeoutMs` it calls `onTimeout` once and sends no more requests | R-12 (b) |
| Polling: `500`, `401`, a guard failure → `onError` once, stops | R-12 (c) |
| Polling: `stop()` while a GET is pending drops its answer (no callback), and clears the pending timer (`vi.getTimerCount()` is 0) | R-12 (d) |
| Polling never has two GETs in flight: with a GET that resolves after 2× the interval, the second GET starts only after the first resolved | R-12 |
| Polling asks for a fresh token each time (`getToken` called per GET) | R-12 |
| A GET that never resolves: at `timeoutMs` the deadline timer calls `onTimeout` once, stops, and a late resolution afterwards calls nothing | R-12 (b) |
| `getToken` rejecting, and a GET that throws a plain `Error` (not `ApiError`), call `onError` once and stop | R-12 (c) |
| `stop()` clears both the poll timer and the deadline timer (`vi.getTimerCount()` is 0) | R-12 (d) |
| `guard` rejects `sourceTimestampSec` of `-1`, `NaN` and `"5"`; accepts `0`, `195`, `null`, absent | R-9 |
| `formatTimestamp(195)` → "3:15", `formatTimestamp(3723)` → "1:02:03" | R-9 |
| `apiRequest` with `cache: 'no-store'` passes it to `fetch`; `loadTopicItems`, `getSummary`, `requestSummary`, `expandSummary` use it; `searchItems` and `loadItems` don't | R-15 |

### `src/TopicsPage.test.tsx`

| Test | Requirement |
|---|---|
| Rows show name, "3 items" (1 → "1 item"), "Being updated" for `isStale`, "Summary available" or "No summary yet"; a `null` name shows "Updating…"; server order kept (a smaller topic listed first stays first) | R-2 |
| Names, titles and `<img src=x onerror=…>` in each render as literal text; no `img` element | R-14 |
| Loading status; `[]` → the empty text; `503 UNAVAILABLE` → "Topics aren't available right now."; `404` → "Topics aren't available yet."; guard failure → the unexpected-result text | R-3 |
| Answer for an older request, after account switch, or after leaving the view is dropped | R-4, R-16 |
| Clicking a row shows the topic page: heading, count, stale notice, Back button; items requested with `topicId`; Back reloads the list | R-5 |
| Items: Load more appends and skips a duplicate id; null cursor → no button; `422` on Load more → the "Start again" text, items kept, button gone; empty page → "No items in this topic."; items error doesn't hide the summary panel | R-6, R-7 |
| Item rows have no Delete button on the topic page; `javascript:alert(1)` as `sourceUrl` → no link | R-6, R-14 |

### `src/SummaryPanel.test.tsx`

| Test | Requirement |
|---|---|
| `404` → "No summary yet for this topic." and a "Generate summary" button; `200` → overview, section headings and bodies, button reads "Refresh summary" | R-7, R-11 |
| Summary text, headings and source titles with `<img src=x onerror=…>` and `<b>` render as literal text | R-8, R-14 |
| Notice text, "Written …" from `generatedAt` (and "Written at an unknown time" for `"nope"`), stale notice when `Summary.isStale` or the topic is stale | R-10 |
| Sources: a link per source with `rel="noopener noreferrer"` and `target="_blank"` and the `href` equal to the API's `sourceUrl`; `javascript:` and `data:` URLs → plain title, no link; timestamp 195 → "at 3:15" text and an unchanged `href`; 3723 → "at 1:02:03"; the list is headed "Sources for this summary" | R-9 |
| With `sourceIds`: each section lists only its sources, unknown ids ignored; without: no per-section list and one "Sources for this summary" list | R-9 |
| A response with empty `sources` is not shown (guard failure text), no overview on screen | R-9 |
| Expand sends one `POST …/expand` per click, shows the returned sections; "Show short version" shows the short text with no request; the expanded text is gone after Refresh succeeds and after unmount and remount for another topic | R-8 |
| Expand `404` → no-summary state; `429` → rate-limit text and the short summary stays | R-8, R-13 |
| Generate: one `POST`, status "Generating the summary…", previous summary still shown, Generate and Expand disabled; a double click sends one `POST` | R-11, R-12 |
| Polling success (fake timers): `generatedAt` changes on the third poll → new summary shown, status gone, button enabled, timers cleared | R-12 (a) |
| Polling timeout (fake timers, 5 min): the "taking longer" text, button enabled, no further requests | R-12 (b) |
| Polling error: `500` on a poll → "Something went wrong. Try again.", old summary kept, button enabled | R-12 (c), R-13 |
| Unmount while polling (render, start, `cleanup()`): no request after unmount, no state-update warning, `vi.getTimerCount()` is 0 | R-12 (d), R-16 |
| Switching topic while polling (rerender with another `topicId` key): polling for the first topic stops; its late answer is dropped | R-12 (d), R-16 |
| `404` during polling continues; the summary shows when it appears | R-12 |
| Unmount, topic change (rerender with another key) and account change, each while the `POST` is still pending: after the `POST` resolves with `202`, no `GET` is sent, no timer is left and no state is set | R-11, R-16 |
| A GET that never resolves: after 5 minutes (fake timers) the "taking longer" text shows and Generate is enabled again | R-12 (b) |
| `getToken` rejecting during polling → the generic text, Generate enabled | R-12 (c) |
| While an Expand is in flight, Generate is disabled; while Generate runs, Expand is disabled; the Expand button reads "Expanding…" in flight | R-8, R-11 |
| An Expand answer that arrives after a Refresh succeeded (its `generatedAt` differs) is dropped: the new summary and its "Written" date stay | R-8 |
| `403` on `POST …/expand` with a summary shown: the summary and Generate stay, Expand is gone, the "not switched on" text shows; `403` on `POST …/summary`: Generate gone, Expand stays | R-13 |
| `403` on the summary `GET`: with nothing shown → the text, Generate hidden; with a summary shown during polling → polling stops, summary kept, the text shows | R-13 |
| Every dropped answer (older request, left topic, account switch): no button stays disabled and no "Loading…", "Generating…" or "Expanding…" text remains | R-16 |
| `POST` `403 SUMMARIES_DISABLED` → "Summaries are not switched on for this account." and no Generate button (Expand, if a summary is shown, stays); no poll started | R-13 |
| `POST` `429` → the rate-limit text, no poll started | R-13 |
| `POST …/summary` `404` → "Summaries aren't available yet.", Generate gone, no poll started; `summaryMessage` gives that text only for the `POST` | R-13 |

### `src/App.test.tsx` (added cases)

| Test | Requirement |
|---|---|
| The header has a Topics button; opening it requests `/v1/topics`; the Library button returns and shows the library; opening Topics ends a shown search | R-1 |
| A direct account switch while on a topic page returns to the library and shows nothing from the first account | R-4, R-15, R-16 |
| With a marker topic name and summary text: `location.href`, `location.search`, `location.hash`, `history.state`, `localStorage`, `sessionStorage`, `document.cookie` and every `console.*` spy contain no marker after opening a topic, generating, an error and sign-out; `history.pushState` and `replaceState` never called | R-15 |
| Heading levels: `h1`, topic `h2`, summary section `h3`; loading and generating use `role="status"`, errors `role="alert"` | R-17 |
| Row buttons have the accessible name "Open topic <name>"; the topic list, items list and summary region carry `aria-busy` while loading and not after | R-17 |
| Topic page: "Items in this topic" is an `h3` and item titles are `h4` | R-17 |
| With a marker item title added to the marker set, the R-15 check also covers it; `fetch` spies show `cache: 'no-store'` on the topic-items, summary and expand calls | R-15 |
| Existing library, search, privacy and delete cases pass unchanged after `ItemRow` is extracted | R-18 (step 1) |

### Source check

| Test | Requirement |
|---|---|
| `noRawHtml.test.ts` globs `dashboard/src/**/*.{ts,tsx}` with `?raw` and fails if any file other than itself contains `dangerouslySetInnerHTML` or `innerHTML` | R-14 |
| `git diff main -- dashboard/package.json` shows no change under `dependencies` (a review step of the code PR; the CI commands in §1 are the rest of R-18) | R-18 |
| The code PR touches `dashboard/README.md` (a Topics section), `dashboard/CHANGELOG.md` and the top-level `CHANGELOG.md` with a BAC-61 entry; checked in review of the code PR with `git diff --stat main` | R-19 |

## 3. Manual checks

Local Docker stack (server, Postgres) plus `npm run dev`, signed in with a test account that has at least 10 captured items (BAC-57 `MIN_ITEMS` proposed) and is on BAC-17 R-18's allow-list. M5 to M9 need BAC-58 with its fake endpoint (A7); M1 to M4 need BAC-57 code.

| Check | Requirement |
|---|---|
| M1 Open Topics: topics appear largest first with counts; names look like keywords; a freshly captured item makes a topic show "Being updated" for a while | R-1, R-2 |
| M2 With an account under the item threshold: the empty text | R-3 |
| M3 Open a topic: its items match the topic; Load more works when the topic has more than 25 items; Open source opens the page in a new tab with no opener (DevTools: `window.opener` is null) | R-5, R-6, R-14 |
| M4 DevTools Network: one `/v1/topics` per open of the view, no repeat while it stays open; the address bar never changes; Application tab shows no stored topic name | R-1, R-15 |
| M5 A topic without a summary: "No summary yet", Generate; the status shows, the button is disabled, Network shows one `POST` and one `GET` every 3 s that stops when the summary appears | R-7, R-11, R-12 |
| M6 The summary shows the machine-generated notice, "Written …", headings, overview and sources; each source link opens its original page | R-9, R-10 |
| M7 Expand shows the longer text (one `POST …/expand`), Show short version restores the short text with no request; Refresh replaces the summary and collapses it | R-8, R-12 |
| M8 Make the fake endpoint slow (longer than 5 minutes) or stop the worker: after 5 minutes the "taking longer" text shows and polling stops (Network is quiet); leaving the topic mid-poll also stops it | R-12 |
| M9 Delete an item of the topic in the Library, return to Topics: the topic shows "Being updated" or a new count, its summary is gone ("No summary yet") or shown stale, never text of the deleted item | R-5, R-7, R-10 |
| M10 Use an account not on the allow-list: Generate answers with the "not switched on" message and the Generate button disappears | R-13 |
| M11 Stop the API: Topics shows the network message; a summary already shown stays when Generate fails | R-3, R-13 |
| M12 Keyboard and screen reader (VoiceOver): rows, Expand, Generate reachable; the generating and error texts are announced | R-17 |
| M13 Deployed dashboard against Cloud Run: M1, M3 and M6 again | R-2, R-6, R-9 |

## 4. Results

Run 2026-11-28 on branch `samuel/bac-61-topics-view` (steps 1 to 6), in `dashboard/`: `npm run lint`, `npm run compile`, `npm test` and `npm run build` all pass. 224 tests in 13 files: 140 existed before this issue, 84 are new. Re-run the same day after the review fixes (Habib, PR #103: `404` on Generate, items heading): all four pass, 227 tests in 13 files.

### Automated rows

| Section of §2 | Test file | New tests | Result |
|---|---|---|---|
| `topics.test.ts` | `src/topics.test.ts` | 5 | pass |
| `summary.test.ts` | `src/summary.test.ts` | 20 | pass |
| `TopicsPage.test.tsx` | `src/TopicsPage.test.tsx` | 18 | pass |
| `SummaryPanel.test.tsx` | `src/SummaryPanel.test.tsx` | 33 | pass |
| `App.test.tsx` (added cases) | `src/App.test.tsx` | 5 | pass; the 40 existing cases pass unchanged after `ItemRow` was extracted (R-18, step 1) |
| Source check | `src/noRawHtml.test.ts` | 1 | pass |
| `ItemRow` (not a row in §2) | `src/ItemRow.test.tsx` | 2 | pass: `rel="noopener noreferrer"`, Delete only with `onDelete`, `http`/`https` links only |

Every test name starts with the requirement it proves (for example `R-12 (b): …`), so a row of §2 is found by its R-number. A few §2 rows are folded into one test or shaped differently:

- `SummaryPanel.test.tsx` "An Expand answer that arrives after a Refresh succeeded is dropped": the buttons disable each other, so a late Expand answer cannot meet a newer summary through the page. The test covers the check that does exist: an expand answer whose `generatedAt` differs from the shown summary's is not shown, and the short text and its "Written" time stay. Expanded text is tagged with the answer's `generatedAt` (the same value as the summary asked about in every normal case).
- `TopicsPage.test.tsx` "Answer for an older request …": the older request is made with `StrictMode` (two loads, the first answer dropped), plus an account switch and a page left before the answer.
- `App.test.tsx` R-15: one test opens a topic, expands, gets a `429` on Generate, starts a generation and signs out, checking the URL, `history`, both storage areas, cookies and every `console.*` spy after each step, and checks `cache: 'no-store'` on every topic-items, summary, request and expand call. Library and search calls are checked in `summary.test.ts`.
- R-18, "no change under `dependencies`": `git diff origin/main -- dashboard/package.json dashboard/package-lock.json` is empty.
- R-19: this pull request changes `dashboard/README.md` (Topics section), `dashboard/CHANGELOG.md` and the top-level `CHANGELOG.md`.

### Manual checks

| Check | Result |
|---|---|
| M1 to M4 | not run yet: needs BAC-57 and BAC-58 code |
| M5 to M13 | not run yet: needs BAC-57 and BAC-58 code |

The manual checks need the running stack: BAC-57's `GET /v1/topics` and `topicId` filter (M1 to M4), BAC-58's summary endpoints with its fake summarizer (M5 to M9), and an allow-listed account. They are run before the end-of-sprint demo (BAC-34), after both merge.
