# BAC-95 – Load more in the library: plan

Stacked on BAC-93 PR 6 (#172): the library code with the filter chips exists only in that stack.

## Steps

1. `items.ts`: `loadItems(idToken, cursor?)` returns `{ items, nextCursor }`; the guard accepts a missing, `null` or string `nextCursor`. (R-1)
2. `App.tsx`: state `nextCursor`, `loadingMore`, `moreAlert`; refs `pagesShown` and `moreRequest`. `reloadItems` sets the first page and resets them (R-5). `loadMore` reads `generation` at the start and drops its answer if it changed; only the latest request ends the busy state (R-2, R-4, R-5). The Load more button and its alert under the day groups (R-2, R-3). `confirmDelete` removes in place when `pagesShown > 1` (R-6). `libraryCount` and the empty-filter text use `nextCursor` (R-7, R-8).
3. `index.css`: `.load-more` centres the button with 24 px above it. (R-2)
4. Tests in `items.test.ts` and `App.test.tsx`; the test mock of `loadItems` takes an optional next cursor and records each request's cursor.
5. Screenshots (1280 and 390 px, sample data), changelogs, BAC-93 spec notes for R-5 and its out-of-scope line.

## Risks

| Risk | Handling |
|---|---|
| A Load more answer lands after a reload and mixes old and new pages | Dropped when `generation` changed since it started (R-5). One started after a reload is keyset-based and skips shown ids, so it continues the new list. |
| Hundreds of items loaded make the page slow | Each page is a user's click; 50 items per page as today. |
