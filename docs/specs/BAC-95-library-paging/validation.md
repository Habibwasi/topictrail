# BAC-95 – Load more in the library: validation

## 1. Commands

`npm run lint`, `npm test`, `npm run build` in `dashboard/` (CI `dashboard` job).

## 2. Automated tests

| Test | Requirement |
|---|---|
| `items.test.ts`: the first page asks for `limit=50`; the next sends `cursor` and returns the next cursor; no `nextCursor` means `null` | R-1 |
| `items.test.ts`: a `nextCursor` of the wrong type is a bad response | R-1 |
| Load more sends the cursor, is `aria-disabled` and ignores clicks while loading, appends the page without repeating shown ids, and goes when the page has no cursor; the count and the All chip cover every loaded item | R-1 to R-3, R-7 |
| Under a chosen chip, Load more stays and finds older items of that kind; the chip stays chosen and new kinds' chips appear | R-3 |
| A failed Load more keeps the items, shows the alert, and can be retried; the retry clears the alert | R-4 |
| A Load more answer is dropped when a search started meanwhile; Clear loads the first page again | R-5 |
| An account change drops a Load more in flight | R-5 |
| With older pages shown, a delete removes the item in place, sends no list request and keeps Load more | R-6 |
| 50 items without a next cursor read "50 links saved"; with one, "Your latest 50 links" | R-7 |
| An empty filter says "Load more to look further back" while a next page exists, else "No links of this kind." | R-8 |

## 3. Manual check (signed in, more than 50 items)

| # | Step | Expected | Requirement |
|---|---|---|---|
| M1 | Open the library | 50 items, "Your latest 50 links", Load more under the list | R-2, R-7 |
| M2 | Load more until it goes | Each click adds older items; the count reads "`n` links saved" at the end | R-2, R-7 |
| M3 | Choose Videos, then Load more | Older videos appear under Videos | R-3 |
| M4 | With two pages shown, delete an item from the second | It goes; the other items and Load more stay | R-6 |
| M5 | Keyboard only: Tab to Load more, Enter | Items load; focus stays on the button | R-2 |
| M6 | At 390 px | The button is centred and full-size (44 px high) | R-2 |
