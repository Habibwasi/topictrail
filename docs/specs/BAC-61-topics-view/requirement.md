# BAC-61 – Dashboard topics view and topic summary: requirements

Linear: BAC-61 (dashboard topics view and topic summary; assignee Samuel). Habib reviews this spec in the pull request before any code is written.
Builds on: BAC-27 (dashboard skeleton), BAC-59 code (`dashboard/src/api.ts`: `apiRequest`, `ApiError`, `messageFor`; the `View` state and `reloadItems` in `App.tsx`), BAC-60 code (`search.ts`, the result rows in `App.tsx`).
Blocked by:
- BAC-57 (topic grouping, Habib): spec merged in `docs/specs/BAC-57-topic-grouping/`, code not merged. Gives `GET /v1/topics` and `GET /v1/items?topicId=`. Until it merges, both are not available (`openapi.yaml`: `topicId` answers `422` "until topics land (BAC-57)").
- BAC-58 (summarizer job and summary endpoints): no spec in `docs/specs/` and no pull request (`gh pr list --state all --search BAC-58` finds none about it, checked 2026-11-28). What BAC-58 will do is known only from `openapi.yaml` (Summaries, "the shapes may still change") and BAC-17 (the design BAC-58 applies). Every place this spec leans on that is marked **Assumption** and the dashboard stays tolerant of it.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

A signed-in user can open a Topics view, see their topics largest first, open one, see its items, and read a short summary of the topic with a way to expand it. Every summary says it was written by a machine and may be out of date, shows when it was written, and links back to the original items. The user can ask for a new summary; the page waits for it without hammering the server and gives up with a clear message. This is the topic half of the end-of-sprint demo (BAC-34) and the dashboard side of FR-4 (browse by topic) and FR-7 to FR-9 (structured summary, short with expand, links to sources).

Must never happen:
- Summary text, a topic name or a source title is rendered as HTML, or a source link points anywhere but an item URL the API returned.
- A summary is shown without links back to its sources, or presented as a replacement for them (FR-9).
- A topic name or summary text ends up anywhere but React state: not in the dashboard URL or browser history, not in `localStorage`/`sessionStorage`, not in the console, not in an error message.
- Polling keeps running after it succeeded, timed out, failed, or the user left the topic, the view or the account; or two summary requests are in flight for one topic.
- An answer for another topic or another account is shown after the user changed topic or account.
- A raw server error, problem `title`/`detail` or response body is shown.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-61 | Scope and "done when" (tests for polling stop on success, timeout and unmount; stale and empty states; works against the mock summarizer locally). |
| `openapi.yaml` `listTopics` | `GET /v1/topics` → `200 { topics: Topic[] }`, "All of the user's topics, largest first"; `401`. "Topics are computed in the background, so a list can be stale for a while after new uploads or deletions (`isStale`)." |
| `openapi.yaml` `Topic` | Required `id` (uuid), `name` (string), `itemCount` (integer ≥ 0), `isStale` ("Items were added or deleted since the topic was computed; a rebuild is queued."), `hasSummary` (boolean), `updatedAt`. |
| `openapi.yaml` `searchItems` | `topicId` query: "Only items in this topic (the browse-by-topic view, FR-4). Not available yet: answered with `422` … until topics land (BAC-57)." Without `q` it lists newest first; `limit` 1–100 (default 25); `nextCursor`. |
| `openapi.yaml` `getSummary` | `GET /v1/topics/{topicId}/summary`: "`404` if the topic has no summary yet; request one with `POST`." Responses `200 Summary`, `401`, `404`. |
| `openapi.yaml` `requestSummary` | `POST` same path: "queued as a background job (Cloud Tasks). Poll `GET` until a summary with a newer `generatedAt` appears. Requesting again while a job is queued doesn't queue a second one." Responses `202`, `401`, `404`, `429`. |
| `openapi.yaml` `expandSummary` | `POST …/summary/expand`: "Returns a longer version; the stored short summary is not replaced." Responses `200 Summary`, `401`, `404`, `429`. |
| `openapi.yaml` `Summary`, `SourceLink` | `Summary { topicId, overview, sections[{heading, body}], sources[], generatedAt, modelVersion, isStale }`. `sources`: "Links back to the original items (FR-9). Never empty" (`minItems: 1`). `SourceLink { contentItemId, title, sourceUrl, sourceTimestampSec? (number or null) }`. Note: `sources` belongs to the whole summary; a section has only `heading` and `body`. |
| `openapi.yaml` `Problem` | Codes `UNAUTHENTICATED` (401), `CONSENT_REQUIRED` (403), `NOT_FOUND` (404), `VALIDATION_FAILED` (422), `RATE_LIMITED` (429), `INTERNAL` (500), `UNAVAILABLE` (503). |
| BAC-57 spec R-22 | `GET /v1/topics` returns topics with `itemCount` > 0, "ordered by `itemCount` descending, then `id`"; `name` is `null` "for a topic that lost a member and isn't rebuilt yet"; "BAC-61's dashboard shows such a topic as "Updating…"". `hasSummary` is `false` until BAC-58. `200` with `[]` when there are none; `503 UNAVAILABLE` when KMS is down; `Cache-Control: private, no-store`. Makes `Topic.name` `[string, 'null']` in `openapi.yaml` (BAC-57's pull request, not merged yet). |
| BAC-57 spec R-23 | `GET /v1/items?topicId=…` lists only that topic's items of the caller, in list mode too; a `topicId` that doesn't exist or belongs to someone else is `200` with an empty page. |
| BAC-57 spec R-6 | Below `MIN_ITEMS` (proposed 10) items there are no topics and `GET /v1/topics` returns `[]`. |
| BAC-17 spec R-9, R-14 | One model call makes both tiers; `expand` "returns the stored detail tier: the same `Summary` with each section's `body` replaced by its `detail`. It doesn't call the model, and the stored short version is unchanged." So expand is quick and synchronous. |
| BAC-17 spec R-14a | When items are deleted, the summary of every topic they belonged to is deleted and a rebuild is queued; until it succeeds `GET` answers `404` and `Topic.hasSummary` is false. A summary whose topic only gained items keeps its text with `isStale` true. |
| BAC-17 spec R-18 | Summaries are off unless switched on and the account is on an allow-list; for any other account `POST …/summary` and `…/expand` are refused before anything is queued. The status and `code` are open question 13 there (proposed `403` with new code `SUMMARIES_DISABLED`). |
| BAC-17 spec "What the request missed" 3, open question 1 | `sources` is per summary, so the dashboard can't tell which items back which section. Proposed there: `sections[]` gains `sourceIds` (a subset of `sources`) in BAC-58's pull request. |
| BAC-17 spec "What the request missed" 4 | The model endpoint scales to zero and a cold start can take minutes; this is why the polling timeout here is minutes, not seconds. |
| BAC-17 spec R-10 | `sourceTimestampSec` comes only from a chapter line in a video description, so most values are `null`. |
| Class diagram v3 | `WebApp.showTopics()`, `WebApp.showSummary(topicId)`. No diagram change needed. |
| Dashboard code | `App.tsx` has no router: `View = 'library' \| 'privacy'`, `PrivacyPage` is keyed by `user.uid`. The item row (title, snippet, platform and date, Open source, Delete) is inline JSX inside `App.tsx`, not a component. `isWebUrl` is a private function there. `search.ts` `isSearchPage` is a shape guard for an item page with `nextCursor`. |
| BAC-60 spec | Format of this spec; R-8 (search text kept in React state only), R-11 (messages by `code`, never by `title`/`detail`), no router. |

### What the request missed

1. **"Reusing the search result component" has nothing to reuse yet.** The rows live inline in `App.tsx`. The plan extracts them into `ItemRow` (new) first, so library, search and topic page share one component, with Delete optional (R-6).
2. **Sections have no sources of their own in the contract.** The issue wants "each with its source links"; `openapi.yaml` only gives `sources` for the whole summary. R-9 shows the whole-summary list always and a section's own links only when `sections[].sourceIds` exists (Assumption, Decision 1).
3. **A topic name can be `null`** (BAC-57 R-22). A guard that demands a string would drop the whole list (R-2).
4. **Expand is not a model call**, so it needs no polling (BAC-17 R-14); only Generate/Refresh does (R-11, R-12).
5. **A failed or refused job looks like a slow one.** The contract has no job status; the only signal is `generatedAt` changing. Polling therefore ends with a timeout message that does not claim to know the cause (R-12). A refused request (summaries off) is told apart at the `POST` (R-13).
6. **Deleting an item deletes the summary** (BAC-17 R-14a), so `GET` can answer `404` for a topic whose list row said `hasSummary: true` a moment ago. `404` is therefore "no summary yet", never an error (R-7). It also means a `404` during polling is not a failure (R-12).
7. **A summary with no sources must not be shown.** The contract says `sources` is never empty; if it is, the response fails the guard rather than showing text without links (R-9).
8. **The BAC-58 and BAC-17 shapes may still change.** The guard is strict about what the page needs and ignores extra fields, so an added field doesn't break the page, but a missing required one does.
9. **No summaries for most accounts.** BAC-17 R-18 turns summaries off except for team test accounts, so the demo and every manual check use an allow-listed account.

## 3. In scope

- A Topics view (list, empty, stale and error states) and a topic page (items and summary), both in React state, no router.
- Items of a topic through `GET /v1/items?topicId=`, with Load more.
- The summary: overview, sections, sources, labels, Expand, Generate/Refresh with polling.
- `ItemRow` extracted from `App.tsx` and shared (a refactor with no behaviour change for library and search).
- Dashboard README, dashboard and top-level changelogs.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Topics, grouping, names, `GET /v1/topics`, `topicId` filter | BAC-57 |
| The summarizer job, its endpoints, the switch and allow-list | BAC-58 (applies BAC-17) |
| Renaming, merging or moving items between topics | Not planned for the prototype (BAC-57: `assigned_by = USER` not used) |
| Deleting an item from the topic page | Library view (Decision 3) |
| Searching inside a topic (`q` plus `topicId`) | Later; the API allows it (BAC-57 R-23) |
| A URL per topic, browser back button, deep links | Not in this prototype (Decision 4) |
| Downloading or copying a summary | Later |
| Changing `openapi.yaml`, the class diagram or the schema | BAC-57 and BAC-58 own those contract edits; this issue makes none |

## 5. Requirements

### Topics list

- **R-1** A "Topics" button in the library header (beside Privacy) opens the Topics view; `View` in `App.tsx` gains `'topics'`. The view has a "Library" button back, as Privacy has. Each open of the view requests the list again.
- **R-2** The view calls `GET /v1/topics` through `apiRequest` with a shape guard: `topics` is an array and each topic has string `id`, `name` string or `null`, number `itemCount`, boolean `isStale`, boolean `hasSummary` and string `updatedAt`. Rows keep the server's order (largest first); the page does not sort. Each row shows the name as text, "N items" (1 → "1 item"), "Being updated" when `isStale`, and "Summary available" or "No summary yet" from `hasSummary`. A `null` name shows "Updating…" as the name. Each row is a button that opens the topic (R-5).
- **R-3** States: "Loading your topics…" while loading (`role="status"`); with `topics: []`: "No topics yet. Topics appear once enough items have been captured and grouped; this can take a few minutes." (BAC-57 R-6, R-13); an error shows a message mapped by status and problem `code`, never by `title` or `detail`: network, `401`, `429` through `messageFor`; `503` or code `UNAVAILABLE` → "Topics aren't available right now."; `404` or `422` (the route or filter before BAC-57 code is deployed) → "Topics aren't available yet."; a guard failure → "The server returned an unexpected result."
- **R-4** Only the answer to the latest request of the current account is applied (a request counter and an account counter as `App.tsx` has). An answer after the user left the view, opened a topic, or switched account is dropped.

### Topic page

- **R-5** Opening a topic shows the topic page in the same view state: a "Back to topics" button, the topic name (or "Updating…") as a heading, "N items" and, when `isStale`, a notice "This topic is being updated. Its items and summary may change." The topic's `id`, name and count come from the list row the user chose and are kept in React state only. Going back requests the list again.
- **R-6** The page lists the topic's items with `GET /v1/items?topicId=<id>&limit=25` (list mode, newest first), and a "Load more" button when the answer has a non-null `nextCursor` (same `topicId` and `limit` plus `cursor`; items already shown are not added twice, by `id`). The list sits under an "Items in this topic" heading (R-17). Rows are the shared `ItemRow` (new): title as text (`h4`), platform and date, and Open source for `http`/`https` URLs only. `ItemRow` has no Delete button here (Decision 3); library and search rows keep theirs. An empty page shows "No items in this topic." Errors use the R-3 mapping, except `422` → "Topics aren't available yet." and a `422` on Load more → "Start again from the topic list to see more." (keeps what is shown, hides Load more). The items guard is the existing `isSearchPage`.

### Summary

- **R-7** Beside the items, the topic page loads `GET /v1/topics/{topicId}/summary` (id encoded with `encodeURIComponent`). `200` with a valid `Summary` shows it (R-8 to R-10). `404` is not an error: it shows "No summary yet for this topic." and the Generate button (R-11). A request for a topic the user left is dropped (R-4 counter). Loading shows "Loading the summary…" (`role="status"`). The topic's items and its summary load independently: one failing doesn't hide the other. If the first summary load fails for a reason other than `404` or a refusal (R-13), the panel shows the R-13 message and a "Try again" button that repeats the load.
- **R-8** The summary shows the `overview` and, per section, the `heading` and `body`, all as React text (line breaks are not interpreted). It is short by default, as the API returns it. An "Expand" button calls `POST …/summary/expand` once per click, and replaces the shown sections with the response's (the longer text). "Show short version" returns to the stored short summary held in state, with no request. Expanded text is kept in memory only and is tagged with the `generatedAt` of the summary it was requested for: it is dropped when the topic changes, when the page is left, when a new summary arrives from Generate/Refresh, and when its `generatedAt` no longer equals the shown summary's (so a late Expand answer can't overwrite a newer summary). While Expand is in flight the button is disabled and reads "Expanding…", and Generate/Refresh is disabled too (R-11); Expand is disabled while a generation runs (R-12). A `404` on Expand → "No summary yet for this topic." and the no-summary state; `429` and other errors → R-13.
- **R-9** Sources (FR-9). The response must have a non-empty `sources` array whose entries have string `contentItemId`, `title`, `sourceUrl` and `sourceTimestampSec` a finite number of at least 0, `null` or absent; otherwise the guard fails and nothing of the response is shown (an empty `sources` breaks the contract's "Never empty"). A list headed "Sources for this summary" is always shown under the summary: each entry's title as text; a link to `sourceUrl` only when it parses as `http` or `https`, with `target="_blank"` and `rel="noopener noreferrer"`, and the URL unchanged (no timestamp is added to it); when `sourceTimestampSec` is a number, it is shown as text, as "at m:ss" under an hour and "at h:mm:ss" from an hour on ("at 3:15", "at 1:02:03"). A link goes only to a `sourceUrl` the API returned. **Assumption (BAC-17 open question 1, BAC-58):** when a section carries `sourceIds` (an array of strings), the section lists, under its text, the entries of `sources` whose `contentItemId` is in it, rendered the same way, and ids not in `sources` are ignored. When a section has no `sourceIds`, it shows no list of its own and the "Sources for this summary" list is the single place the links appear (Decision 1). The names FR-7 to FR-9 are those `openapi.yaml` uses; the mapping to FR-O, FR-P and FR-Q is BAC-17 open question 3 and unsettled.
- **R-10** Labels (FR-9). Above the text, always visible and not collapsible: "This summary was generated by a machine and may be out of date or contain mistakes. It is a guide to your items, not a replacement for them; check the sources." The page shows "Written <date and time from `generatedAt`>" (local time) and, when `Summary.isStale`, "Items in this topic changed after this summary was written. Refresh it to include them." The same notice is shown while the topic's own `isStale` is true. An unparsable `generatedAt` shows "Written at an unknown time" (the summary is still shown).

### Generate and Refresh

- **R-11** A button "Generate summary" when the topic has none, "Refresh summary" when one is shown. Clicking sends `POST …/summary`; `202` starts polling (R-12), with the status "Generating the summary… this can take a few minutes." The baseline is the shown summary's `generatedAt` (none when there is no summary). The previous summary stays visible while it runs. The button is disabled while the `POST` is in flight, while polling runs, and while an Expand is in flight, so a second `POST` cannot start for the topic. The poller starts only if the panel's counter is unchanged after the `POST` resolves; if the panel was unmounted, the topic changed or the account changed during the `POST`, no poller is started. Another topic's page has its own state: leaving the topic stops its polling (R-12), so there is never more than one generation per open topic page.
- **R-12** Polling: after the `202`, the page asks `GET …/summary` every `POLL_INTERVAL_MS` (3 s) with a total limit of `POLL_TIMEOUT_MS` (5 minutes; the endpoint can need minutes to start, BAC-17 "What the request missed" 4). The limit is one deadline timer set when the `202` arrives and cleared on stop; when it fires, polling ends in the timeout state even if a GET has not answered (that GET's late answer is ignored by the counter). The next request is scheduled only after the previous one answered (a timer per request, not `setInterval`), so requests never overlap. It stops, clears its timer and ignores any late answer, on: (a) success, a valid `Summary` whose `generatedAt` differs from the baseline (for no baseline, any valid summary), which replaces the shown summary and clears the expanded text; (b) timeout: "The summary is taking longer than expected. Try again later."; (c) an error other than `404`, including a rejected ID token request and any error that is not an `ApiError`: the R-13 message (generic text for non-`ApiError`); (d) unmount, leaving the topic page or the view, a different topic, and a change of account. A `404` while polling is "not there yet" and polling continues (BAC-17 R-14a: a rebuild after a deletion). Each poll gets a fresh ID token. After a timeout or error the button is enabled again.
- **R-13** Messages for summary requests are mapped by status and problem `code`, never by `title` or `detail`: network → `messageFor`'s text; `401` → session expired; `429` or `RATE_LIMITED` → "Too many requests. Try again in a minute."; `503` or `UNAVAILABLE` → "Summaries aren't available right now."; **Assumption (BAC-17 R-18, open question 13):** a `403` whose code is not `CONSENT_REQUIRED` (proposed code `SUMMARIES_DISABLED`) → "Summaries are not switched on for this account.", and only the refused action is hidden for the rest of the page's life (Generate after a refused `POST …/summary`, Expand after a refused `POST …/expand`); a `403` on the summary `GET` (not in the contract; BAC-17 R-18 refuses only the `POST`s) stops polling if it runs, hides Generate only when no summary is shown, and shows the same text; `CONSENT_REQUIRED` keeps its existing text; a `404` on `POST …/summary` (the topic is gone, or the summary routes are not deployed yet: BAC-58 has no code) → "Summaries aren't available yet." and Generate is hidden for the rest of the page's life, as for a refused `403`, so a button that cannot work is not offered again; a guard failure → "The server returned an unexpected result."; anything else → the generic text. An error on Generate, Expand or a poll never removes a summary already shown, and a shown summary keeps its other action.

### Safety, privacy, access

- **R-14** Topic names, item titles, summary text, headings and source titles are rendered as React text. `dangerouslySetInnerHTML` appears nowhere in `dashboard/src` (a test fails the build if it does). A source or item link is only created for an `http` or `https` URL, with `rel="noopener noreferrer"`; other schemes (`javascript:`, `data:`) show the title as plain text with no link.
- **R-15** Topic names, item titles, summary text and source titles live only in React state. They are not written to the dashboard URL, `history`, `localStorage`, `sessionStorage` or cookies, nor to the browser's HTTP cache: the topic-items, summary and expand requests use fetch `cache: 'no-store'` (a new optional `cache` parameter of `apiRequest`; `GET /v1/topics` already answers `Cache-Control: private, no-store`, BAC-57 R-22, and A8 assumes BAC-58 does too), never passed to `console.*`, and never included in an `Error` message. They are cleared on sign-out and account switch.
- **R-16** Account and topic isolation: every answer (topics, items, summary, expand, poll) carries the request counter of its page; an answer for another topic, another account, or after the page was left is dropped, and a drop never leaves a button disabled or a status showing.
- **R-17** Accessibility: loading and generating states use `role="status"`, errors `role="alert"`; the view heading is an `h1`, the topic name `h2`, summary sections and the "Sources for this summary" heading `h3`, an "Items in this topic" heading `h3` above the topic's items, and the item titles `h4` (so an item never reads as part of the summary's source list); each button has an accessible name that includes the topic name where several look alike (a row button reads "Open topic <name>"); busy lists carry `aria-busy`.

### Quality

- **R-18** Lint, type check, tests and build pass in `dashboard/` (`npm run lint`, `npm run compile`, `npm test`, `npm run build`), as in CI. No new runtime dependency, no router, no state library, no UI kit.
- **R-19** `dashboard/README.md` gets a Topics section (what the views show, that summaries need an allow-listed account, the poll interval and timeout, how to run against the local stack). Dashboard and top-level `CHANGELOG.md` entries with the code PR.

## 6. Decisions to confirm

Proposed by Samuel; Habib reviews in the spec PR. The code implements the proposed option.

1. **Per-section sources.** The contract has sources for the whole summary only. Proposed: depend on an optional `sections[].sourceIds` from BAC-58 (BAC-17 open question 1). When it exists, each section lists its links; when it doesn't, one "Sources for this summary" list under the summary is the only source list. Rejected: showing the full list under every section, which suggests each section used all sources. Rejected: guessing the source by matching words, which can point to the wrong item. If BAC-58 doesn't add `sourceIds`, the issue's "each section with its source links" is met only at summary level; this needs Habib's agreement.
2. **Polling: 3 s interval, 5 minute limit, one request at a time.** Fits a scale-to-zero endpoint that needs minutes to start (BAC-17), without a request storm (about 100 GETs at most). Rejected: 60 s limit, which would fail on every cold start. Rejected: server push or WebSocket, which the contract doesn't have.
3. **No Delete button on topic-page rows.** Deleting an item deletes its topic's summary and makes the topic stale (BAC-17 R-14a, BAC-57 R-21), so a delete here would need three reloads and a stale-state story. Deleting stays in the Library view; the Topics view always loads fresh. Rejected: Delete here for now.
4. **No router and no URL per topic.** Topic names come from captured titles; keeping them out of the address bar and history follows BAC-60 R-8. The cost: reload or the back button returns to the library. Rejected: `/topics/<id>` routes, which need a router for no demo benefit.
5. **Expand is a request on click, held in memory only.** `POST …/summary/expand` is a stored read (BAC-17 R-14), cheap; caching it adds an invalidation problem. Rejected: fetching both tiers on load.
6. **Timestamps shown as text; the source URL is never rewritten.** Adding `?t=` or `&t=` to a YouTube link would mean building a URL the API didn't return. Rejected: deep links built from `sourceTimestampSec`; they can come later with a URL check.
7. **No topics auto-refresh.** A stale topic shows "Being updated"; the user reopens the view to see the rebuild. Rejected: polling `GET /v1/topics`, which adds a request loop without a requirement.
8. **Mock summarizer.** No mock summarizer exists in the repo. BAC-17 R-23 and plan say BAC-58 tests use "a fake" endpoint. Proposed: this issue adds none. Automated tests mock `fetch`; the manual check (`validation.md` M-checks) runs against the local server with BAC-58's fake endpoint once BAC-58 merges. Rejected: a stub server in `dashboard/` that duplicates BAC-58's contract.
9. **`ItemRow` is extracted first, in the same PR.** A pure move with the existing library and search tests as its proof. Rejected: copying the row markup into the topic page.
10. **A refused action (`403`, or `404` on `POST …/summary`) hides only that action.** For accounts not on BAC-17's allow-list, a Generate button that always fails is noise; a summary already shown keeps its other action. Rejected: showing the button and the error each time. Rejected: hiding both buttons, which would remove Expand from a shown summary.
11. **`cache: 'no-store'` on the topic-items, summary and expand requests**, as an optional `apiRequest` parameter. Summary text must not sit in the browser cache (R-15). The server already sends `Cache-Control: private, no-store` on every `/v1` response (`server/app/no_store.py`, BAC-54 R-14a, tested in `server/tests/test_no_store.py`); the client option is defence in depth, so a proxy or a future route without the header still can't cache summary text. The `403` code is an assumption until BAC-58 fixes it.

## 7. Dependencies and assumptions (to check when BAC-57 and BAC-58 merge)

| # | Assumption | Source | If wrong |
|---|---|---|---|
| A1 | `GET /v1/topics`, `GET /v1/items?topicId=` behave as BAC-57 R-22, R-23 say, and `Topic.name` can be `null` | BAC-57 spec (merged), code not merged | Code waits for BAC-57 code; manual checks M1 to M4 wait too |
| A2 | `Summary` is as in `openapi.yaml`; `sources` is never empty | `openapi.yaml`, BAC-17 | Guard and R-9 change |
| A3 | `sections[].sourceIds` may exist | BAC-17 open question 1 (proposed, not decided) | Decision 1 fallback: summary-level list only |
| A4 | A refusal because summaries are off is `403` and not `CONSENT_REQUIRED` | BAC-17 open question 13 (proposed `SUMMARIES_DISABLED`) | R-13 mapping changes |
| A5 | A deletion makes `GET …/summary` answer `404` | BAC-17 R-14a | `404` is already tolerated |
| A6 | No job status endpoint; success is a changed `generatedAt` | `openapi.yaml` `requestSummary` | R-12 changes if one is added |
| A7 | BAC-58 provides a fake endpoint for local runs | BAC-17 R-23, plan | M-checks wait for it |
| A8 | Summary and expand responses carry `Cache-Control: private, no-store` | `server/app/no_store.py` adds it to every `/v1` response (BAC-54 R-14a); BAC-58 must not bypass it | The dashboard's `cache: 'no-store'` (Decision 11) already covers it |

BAC-58 has no spec yet. If its spec contradicts A2 to A6, this spec is updated in the same pull request as BAC-58's spec, before code.
