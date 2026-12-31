# BAC-60 – Dashboard search: requirements

Linear: BAC-60 (dashboard search; assignee Samuel). Habib reviews this spec in the pull request before any code is written.
Builds on: BAC-27 (dashboard skeleton: sign-in, `loadItems`), BAC-41 (`GET /v1/items` list mode, merged), BAC-56 (`GET /v1/items?q=…&mode=SEMANTIC`, `score`, `matchedChunk`, merged in #70, deployed in #74).
Builds on BAC-59 code (PR #68, merged): `dashboard/src/api.ts` (`apiRequest`, `ApiError`, `messageFor`), the `View` state and `reloadItems` in `App.tsx`.
Runs alongside: BAC-55 (keyword search, Habib, not started). Decision 2 says how the dashboard handles it.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

A signed-in user can type a search in the dashboard library and see their own items ranked by meaning, with the passage that matched under each title. Clearing the search returns to the newest-first list. The page says plainly when search can't run (model not loaded, server unreachable) and when new items aren't searchable yet. This is the search half of the end-of-sprint demo (BAC-34).

Must never happen:
- The search text ends up anywhere but the one request to our API: not in the dashboard URL or browser history, not in `localStorage`/`sessionStorage`, not in the console, not in an error message, not sent to a third party.
- A result for an earlier search, or for another account, is shown after the user changed the search or switched account.
- A snippet or title is rendered as HTML.
- The page pretends keyword or hybrid search exists before BAC-55.
- A raw server error, problem `title`/`detail` or response body is shown.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-60 | Search box in the dashboard over `GET /v1/items?q=`. |
| `openapi.yaml` `searchItems` | `q` 1–500 characters, trimmed, blank is `422`. `mode` `KEYWORD \| SEMANTIC \| HYBRID`; only `SEMANTIC` works until BAC-55, the others and a missing `mode` are `422`. With `q`: best first, capped at 100 items, each page re-runs the search; follow `nextCursor` with the same `q`, `mode` and filters. Items not embedded yet don't appear in semantic results. `503 UNAVAILABLE` when the model can't load; list mode still works. `ItemPage.items[]` carries `score` (only comparable within one response) and `matchedChunk { position, textOrigin, snippet ≤ 300 }`. `ContentItem.title`: "The dashboard must never render it as HTML." |
| BAC-56 spec | R-2 (fixed `422` message for keyword/hybrid), R-9 (cursor, cap, fewer than 100 results possible), R-16 (query never logged or stored server-side), R-19 (`503 UNAVAILABLE`), Decision 2 (callers send `mode=SEMANTIC` explicitly), Decision 3 (first search after a cold start pays about 1.7 s model load). |
| BAC-54 R-15, R-16 | The API's access log drops the query string (`app/access_log.py`), and a log exclusion drops Cloud Run request-log entries whose URL has a query string, because search text travels in it. The dashboard adds no other hop: Firebase Hosting rewrites `/v1` to Cloud Run. |
| BAC-59 code (PR #68, merged) | `apiRequest(idToken, path, { guard })` with shape guards; `messageFor(error, overrides)` maps problem `code`s to fixed messages; `App.tsx` drops answers for an older request or account (`generation`, `account` refs); per-row delete reloads the list. |
| Dashboard `items.ts` | `loadItems` fetches `/items?limit=50` with a guard for `id`, `title`, `platform`, `sourceUrl`, `capturedAt`. |
| Class diagram v3 | `WebApp.search(text)` → `SearchService.search(userId, text, dateRange)`. No diagram change needed. |

### What the request missed

1. **`mode` must be sent.** The contract's default is `HYBRID`, which answers `422` until BAC-55. A search box that omits `mode` fails every time (R-3).
2. **Search text in the URL.** A search route like `/?q=…` would put captured interests into browser history and any screenshot of the address bar. The page keeps the search in component state only (R-8).
3. **Slow first search.** The first semantic search after a Cloud Run cold start loads the model (about 1.7 s, BAC-56 Decision 3). Without a visible "Searching…" state the page looks broken (R-5).
4. **Typing races.** Searching as the user types sends several requests; a slow answer for "clim" must not replace the answer for "climate" (R-6). A submit button instead of live search avoids most of it (Decision 1).
5. **Fresh items are missing from results.** An item uploaded seconds ago has no embedding yet. The empty state says so, otherwise the user thinks capture failed (R-7).
6. **Deleting while a search is shown.** The per-row Delete from BAC-59 reloads the newest-first list; in search view it must re-run the search instead. Deletes on the Privacy page (date range, all) must not leave deleted items in held search results (R-10).
7. **`messageFor` has no `UNAVAILABLE` case.** BAC-59's helper maps `503` to the generic text, so search checks `UNAVAILABLE` itself (R-11).
8. **Browser form history.** A submitted text field can be saved by the browser as an autofill suggestion, and a native form submit would put `?q=` in the URL (R-1, R-8).

## 3. In scope

- Search form (text field, Search and Clear buttons) above the library list.
- `GET /v1/items?q=…&mode=SEMANTIC&limit=25`, results with snippet, "Load more" through `nextCursor`.
- Loading, empty, error and "not searchable yet" states.
- Stale-answer and account-switch guards for search.
- Per-row delete inside search results.
- Dashboard README, dashboard and top-level changelogs.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Keyword and hybrid modes, a mode switch | After BAC-55 merges: add the switch (Decision 2). Done 2026-12-02 in the BAC-65 follow-up, with `SEMANTIC` as default because of note (2). *KEYWORD and HYBRID are available since BAC-55 (2026-11-28). Notes for the follow-up: (1) `HYBRID` paging can repeat or skip an item while embedding jobs finish (BAC-55 R-9), so "Load more" should drop an item it already shows. (2) Over BAC-55's candidate cap, `KEYWORD`, `HYBRID` and a search without `mode` answer a fixed `422` (BAC-55 R-20), so the page must show a message that suggests a date range or semantic search, or keep sending `mode=SEMANTIC`.* |
| Date range and content-type filters in the search form | Later; the API supports them already, the demo doesn't need them |
| Topic filter | BAC-57 (`topicId` is `422` until then) |
| Highlighting the query words inside the snippet | Later; semantic matches often share no words with the query |
| Search history, suggestions, saved searches | Never in this prototype (the query is not stored, BAC-56 R-16) |
| Showing `score` as a number | Not shown: it is only comparable within one response and means nothing to a user |

## 5. Requirements

### Form

- **R-1** In the library view, a search form with a field of `type="search"` (label "Search your library", `maxLength` 500, `autoComplete="off"`), a Search button and, while a search is shown, a Clear button. Submitting with Enter or the button starts a search (the submit handler calls `preventDefault()`); typing alone does not (Decision 1).
- **R-2** The text is trimmed before sending. Blank text after trimming doesn't send a request; it returns to the list view if a search was shown.
- **R-3** The request is `GET /v1/items?q=<encoded>&mode=<mode>&limit=25` through `apiRequest`, with `q` encoded by `URLSearchParams`. Until 2026-12-02 `mode=SEMANTIC` was always sent (Decision 2); since the BAC-65 follow-up the mode is the form's "Mode" choice, default `SEMANTIC` (no candidate cap), and Load more and a re-run keep the mode of the search they continue. A first-page `422` in `KEYWORD` or `HYBRID` shows "Too many items for Hybrid or Keyword search. Choose Semantic." (BAC-55 R-20).

### Results

- **R-4** Results keep the server's order. Each row shows the title and platform/date line as in list mode, the Open source link (http/https only, as today), the Delete button, and under the title the `matchedChunk.snippet` when present, as plain React text. `score` is not shown. A heading says "Results for “<text>”" with the text as React text.
- **R-5** While a search request is in flight, the page shows "Searching…" (`role="status"`) and the Search button is disabled; the previous results stay visible but marked busy (`aria-busy`). After 1 s without an answer the status reads "Searching… the first search can take a few seconds." The busy state ends with the answer, and also when the search is superseded (a newer search, Clear, a list reload, a view or account change), so a dropped answer never leaves the form disabled.
- **R-6** Only the answer to the latest search (or Load more) of the current account is applied. An answer for an older search, a cleared search, a search superseded by a list reload, or a previous account is dropped. Search and list share one request counter, as `reloadItems` in BAC-59 does. A list load that a search supersedes never leaves the list stuck on loading: starting a search ends the list's loading state, and if no list had loaded yet, the list is loaded when the search ends or fails.
- **R-7** No results: "No matching items. Recently captured items may not be searchable yet." (BAC-56 R-5: items not embedded yet, waiting after a model change, or that can't be embedded don't appear.) Only this text shows in search view; "No captured items yet." shows only in list view. BAC-99 R-7 (2026-12-31): in `KEYWORD` mode the text is "No item contains these words. Try other words, or Semantic search to search by meaning."
- **R-8** The search text, including the unsent draft in the field, lives only in React state in `App`. It is not written to the dashboard URL, `history`, `localStorage`, `sessionStorage` or cookies, never passed to `console.*`, and never included in an `Error` message. Both the draft and the shown search are cleared on sign-out and on account switch.

### Pagination

- **R-9** When the answer has a non-null `nextCursor`, a "Load more" button fetches the next page with the same `q`, `mode` and `limit` plus `cursor`, and appends it. The search cursor is an offset into a re-run search (BAC-56 R-9), so if items change between pages one may shift; items already shown are not added twice (by `id`), and a skipped item is accepted for the prototype. A `422` on Load more (cursor not accepted) shows "Search again to see more results.", keeps what is shown and hides Load more for that search.

### Changes from search view

- **R-10** Deleting an item from search results uses the BAC-59 confirm dialog and then re-runs the current search from the first page (not the list), so the deleted item disappears and the order is the server's. Clear returns to the list and reloads it. Opening the Privacy view ends the search (as Clear, without the reload); the list reload after Privacy-page deletes (`onItemsChanged`) stays as in BAC-59.

### Errors

- **R-11** Errors are mapped by problem `code` and status, never by `title` or `detail`. Problem code `UNAVAILABLE`, or status `503` without a problem body (Google Front End, cold start), is checked first (`messageFor` has no case for it): "Search isn't available right now. Your items are still listed.", the search ends and the list is reloaded; the message stays shown after the list reload answers, until the next search, Clear or account change. A `422` on Load more is handled by R-9 before any of the following. Everything else goes through `messageFor` with the overrides `validation: "Search text must be 1 to 500 characters."` for a `422` on the first page (the only `422` the form can cause after R-2 and R-3) and `badResponse` (R-12); network, `401`, `429`, other `5xx` and the rest get the existing `messageFor` texts. A failed search never clears the list loaded before it.
- **R-12** The search answer is checked by a shape guard: `items` as in `loadItems`, plus optional `matchedChunk.snippet` string and optional `nextCursor` string or null. A failing guard → "The server returned an unexpected result." Nothing from the body is shown or logged.

### Quality

- **R-13** Lint, type check, tests and build pass in `dashboard/` (`npm run lint`, `npm run compile`, `npm test`, `npm run build`), as in CI.

## 6. Decisions (proposed, for review)

Proposed by Samuel; Habib reviews in the spec PR.

1. **Search on submit, not while typing.** Each semantic search decrypts every chunk vector of the user (BAC-56 R-6, about 0.65 s at 25 000 chunks) and the first one loads the model. Live search would send one such request per pause in typing. Rejected: debounced live search (300 ms); it multiplies server load for little gain in a demo, and the race guard (R-6) is needed anyway.
2. **The dashboard always sends `mode=SEMANTIC` and shows no mode switch** until BAC-55 (done 2026-12-02 in the BAC-65 follow-up: a "Mode" select; its default stays `SEMANTIC`, because `KEYWORD` and `HYBRID` answer `422` above BAC-55's candidate cap). A switch with two disabled options adds nothing for a user. When BAC-55 lands, a follow-up adds the switch with `HYBRID` as default, so FR-5's comparison can be shown in the demo. Rejected: send no `mode` and rely on the default; that is `422` today (BAC-56 Decision 2).
3. **Search state stays out of the URL** (R-8). Captured items say a lot about a person; a search term in the address bar ends up in browser history, sync and screenshots. The cost: a reload or the back button doesn't restore a search. Rejected: `?q=` in the URL for shareable searches; nothing in TopicTrail is shared.
4. **No score in the UI.** The contract says `score` is only comparable within one response. Order already carries that information.
5. **No class-diagram, schema or API change.** `WebApp.search(text)` exists; everything else is UI.
