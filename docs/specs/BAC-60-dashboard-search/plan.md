# BAC-60 – Dashboard search: plan

Requirements: `requirement.md` (R-1 … R-13). Proof: `validation.md`.
Estimate: 5 h. Spec branch `samuel/bac-60-dashboard-search-spec` from `main`; code branch `samuel/bac-60-dashboard-search` from `main`. It reuses `api.ts` and the `App.tsx` view state from BAC-59 code (#68, merged).
Each step ends with `npm run lint && npm run compile && npm test` green in `dashboard/`. No router, state library or UI kit.

## 1. Target layout

```
dashboard/src/
  search.ts            new: searchItems(idToken, text, cursor?) → { items, nextCursor }; isSearchPage guard;
                       SEARCH_MODE = 'SEMANTIC' (R-3, R-9, R-12); since the BAC-65
                       follow-up: SEARCH_MODES, default SEMANTIC, mode passed in
  search.test.ts       new
  SearchForm.tsx       new: field, Search, Clear (R-1, R-2)
  App.tsx              library view: search state, results list with snippet, Load more,
                       delete re-runs the search (R-4 to R-11)
  App.test.tsx         + search cases
  index.css            snippet and form styles
dashboard/README.md    search section
dashboard/CHANGELOG.md entry
```

## 2. Steps

1. **`search.ts` (1 h).** `searchItems` builds the path with `URLSearchParams({ q, mode: SEARCH_MODE, limit: '25' })` plus `cursor`, calls `apiRequest` with `isSearchPage`. The guard reuses the item check from `items.ts` (move it to a shared `isCapturedItem`) and accepts an optional `matchedChunk` object with a string `snippet` and `nextCursor` string, null or absent. Errors propagate as `ApiError`; `search.ts` never builds a message containing the text (R-8). Tests: path and encoding (spaces, `&`, `#`, Danish letters), `cursor` passed, guard cases.
2. **`SearchForm.tsx` (0.5 h).** Controlled input whose value and setter come from `App` (so the account reset clears the draft, R-8), `type="search"`, `maxLength={500}`, `autoComplete="off"`. `onSubmit` calls `preventDefault()`, trims, and calls `onSearch(text)`, or `onClear()` when blank (R-1, R-2). Clear button only while a search is shown. Search button disabled while busy.
3. **App state (1.5 h).** Add `draft`, `search: { text, items, nextCursor } | null` and `searching`. Run a search with the same request counter as `reloadItems` (one shared `generation` ref, so a list reload and a search can't overwrite each other; R-6). One `endSearch()` sets `search` null and `searching` false and clears the slow-hint timer; Clear, the Privacy button, `reloadItems` and the account reset call it, so a superseded search never leaves the form busy (R-5, R-10). The timer is also cleared on every answer and on unmount. The existing `onAuthStateChanged` reset also clears `draft` (R-8).
   - **Loading.** Starting a search calls `setLoading(false)`, because the list request it supersedes will drop its own `finally`. If that list request had not answered yet (no list loaded), the list is reloaded when the search ends or fails, so the library is never left empty and loading (R-6).
   - **Search messages.** Search errors go into their own `searchMessage` state, not `message`, because `reloadItems` calls `setMessage('')` when the list answers. `searchMessage` is cleared by a new search, Clear and the account reset, not by `reloadItems` (R-11).
   - **Errors, in this order.** (1) Load more with `422` → R-9 text (step 4). (2) `ApiError` with code `UNAVAILABLE` or status `503` → unavailable text in `searchMessage`, `endSearch()`, `reloadItems`. (3) Everything else → `messageFor(error, { validation: 'Search text must be 1 to 500 characters.', badResponse: 'The server returned an unexpected result.' })` (R-11, R-12).
4. **Results and Load more (1 h).** Render rows as in list mode plus `<p className="snippet">{item.matchedChunk.snippet}</p>`. Load more appends, skipping ids already shown; `422` → "Search again to see more results." and `nextCursor` set to null so Load more disappears, checked before the shared error path in step 3 (R-9). Empty result → R-7 text; the list-view empty text is rendered only when `search` is null.
5. **Delete in search view (0.5 h).** In `confirmDelete`, read `const inSearch = search !== null` before awaiting the delete, and replace the current unconditional `reloadItems(user)` at the end with `inSearch ? rerunSearch() : reloadItems(user)`. `rerunSearch` must not call `endSearch()` or `reloadItems`, since `reloadItems` ends the search (R-10).
6. **Docs (0.5 h).** README: how search works, that only semantic mode exists, that new items take a moment. Changelogs.

## 3. Risks

| Risk | Handling |
|---|---|
| BAC-55 lands while this is in review | Decision 2 stays: add the mode switch in a follow-up, not here |
| The first search after a cold start takes several seconds in the demo | R-5 hint; for the demo, run one search before presenting |
| A search term leaks through a test helper or `console.error` in a guard | Validation checks spy on `console` and storage with a marker query (the R-8 test in `App.test.tsx`) |

## 4. Settled questions

1. Page size: 25 per page with Load more (R-3, R-9), kept by Samuel on 2026-11-24. A search returns at most 100 items (BAC-56 R-9), so four pages at most; 25 keeps the first answer small and exercises the cursor in the demo.
