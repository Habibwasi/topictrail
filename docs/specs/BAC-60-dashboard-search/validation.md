# BAC-60 – Dashboard search: validation

How to prove each requirement in `requirement.md`. Vitest covers the request builder, the guard and the page with mocked `fetch` and Firebase; manual checks cover the running stack and the browser.

## 1. Commands (same as CI)

```
cd dashboard
npm run lint
npm run compile
npm test
npm run build
```

## 2. Automated tests

### `src/search.test.ts`

| Test | Requirement |
|---|---|
| `searchItems(token, 'climate change')` calls `/v1/items?q=climate+change&mode=SEMANTIC&limit=25` with the bearer token (`SEMANTIC` is the default; since the BAC-65 follow-up a chosen mode is sent instead) | R-3 |
| Text with `&`, `#`, `=`, `%` and `æøå` round-trips through the query string unchanged | R-3 |
| With a cursor, the same path plus `cursor=` | R-9 |
| Guard accepts items with and without `matchedChunk`, `nextCursor` string, null or absent; rejects a missing `title`, a non-string `snippet`, a numeric `nextCursor` | R-12 |
| A `503 UNAVAILABLE` and a `422` reach the caller as `ApiError` with `code`/`status`; no error message contains the query | R-8, R-11 |

### `src/App.test.tsx` (search cases)

| Test | Requirement |
|---|---|
| The form shows a labelled `type="search"` field with `maxLength` 500 and `autoComplete="off"` and a Search button; typing sends nothing; Enter sends one request and the URL is unchanged; Clear appears only while a search is shown | R-1, Decision 1 |
| Submitting `"  climate  "` sends `q=climate`; submitting blank sends nothing and returns to the list | R-2 |
| Results keep server order, show the snippet, the title and the "Results for" heading as text (`<img src=x onerror=…>` in each renders as literal text), show no score | R-4 |
| While the request is pending: "Searching…" status, Search disabled, earlier results still shown with `aria-busy`; after 1 s (fake timers) the slow hint | R-5 |
| A search pending when Clear, the Privacy button or a list reload happens: Search is enabled again and the status gone, and the late answer is dropped | R-5, R-6 |
| A search submitted while the first list load is still pending: the list loading state ends; after the search answers and then Clear, or after the search fails, the list is loaded and shown (never stuck on loading) | R-6 |
| Search A answered after search B: only B's results shown; search answered after Clear: dropped; search answered after account switch: dropped | R-6 |
| Empty result → the "may not be searchable yet" text and not "No captured items yet."; empty archive in list mode → "No captured items yet." only | R-7 |
| With a marker query: `window.location.href`, `location.search`, `location.hash`, `history.state`, `localStorage`, `sessionStorage`, `document.cookie` and every `console.*` spy contain no marker after search, error and sign-out; spies on `history.pushState` and `history.replaceState` were never called | R-8 |
| A typed but unsent draft and a shown search are both gone after a direct switch to another account | R-8 |
| `nextCursor` → Load more appends page 2, skips a duplicate id; null → no button; `422` on Load more → "Search again to see more results.", page 1 kept and Load more gone | R-9 |
| Deleting from results re-runs the search from page 1 (second `q=` request), not the list request; Clear sends the list request; opening Privacy and coming back shows the list, not the old results | R-10 |
| `503 UNAVAILABLE` → "Search isn't available right now. Your items are still listed." and a list request is sent, and the text is still shown after that list request resolves; a `503` without a problem body → the same text; a `500` and a non-problem `502` → the generic text, not the unavailable text; `422` → the 1 to 500 text; network, `401` and `429` → existing texts; in every case the list loaded before stays; problem `title`/`detail` markers never appear | R-11 |
| Guard failure → "The server returned an unexpected result." | R-12 |
| A delete in list view, then a search before the list reload answers: if the search fails, the list is reloaded and the deleted item is gone; if it succeeds, opening Privacy reloads the list | R-6 |
| A delete in search view: "Item deleted." and the result count share one `role="status"` region | R-5, R-10 |

## 3. Manual checks

Local Docker stack (server with the real model, Postgres) plus `npm run dev`, signed in with a test account that has captured items.

| Check | Requirement |
|---|---|
| M1 Search a topic of a captured video; it appears with a snippet from its title or description | R-3, R-4 |
| M2 First search after restarting the API container shows the slow hint, then results | R-5 |
| M3 DevTools Network: one request per submit, with the chosen mode (`mode=SEMANTIC` by default); the dashboard address bar never changes; Application tab shows no stored query | R-3, R-8 |
| M4 Capture a new page with the extension and search for it at once: the "not searchable yet" text, then it appears a minute later | R-7 |
| M5 Delete an item from results: it disappears, the rest keep their order | R-10 |
| M6 Stop the API: search shows the network message, the list stays | R-11 |
| M7 Deployed dashboard against Cloud Run: M1 and M3 again | R-3, R-4, R-8 |

## 4. Results

Filled in by the code PR.
