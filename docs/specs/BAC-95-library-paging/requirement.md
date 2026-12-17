# BAC-95 – Load more in the library: requirements

Follows BAC-93, which left "paging the library past 50" out of scope (its §5). Linear: BAC-95.

## 1. Goal

The library loads only the latest 50 items and offers no way to see older ones. The filter chips (Videos, Articles, Code, Shopping, Social, Other) filter only those 50 in the browser. A user with hundreds of items can't reach most of them from the library, and a chip can show 5 videos when the user has 80.

## 2. Sources

| Source | What it says |
|---|---|
| `dashboard/src/items.ts` | `GET /v1/items?limit=50`, once; the response's `nextCursor` is ignored. |
| `server/app/api/browse_routes.py`, BAC-41 R-3 | Listing without `q` is keyset-paged (`captured_at DESC, id DESC`); `nextCursor` is `null` when there is no next page; `limit` is 1 to 100. |
| BAC-60 R-9, BAC-61 R-6 | Search and the topic page already page with Load more and skip ids already shown. |
| BAC-59 R-9 | After a delete, the list is reloaded from the server whatever the answer. |
| BAC-93 R-5, R-15 | The count line ("Your latest 50 links" for a full page) and the filter chips over the loaded items. |

## 3. Requirements

- **R-1 Pages.** The library asks for 50 items per page. The first page is sent without `cursor`; each following page sends the `nextCursor` of the page before. A `nextCursor` that is neither a string nor `null` is a bad response.
- **R-2 Load more.** While the last page had a `nextCursor`, a **Load more** button sits under the library (centred, the secondary style). It appends the next page and skips ids already shown. It goes once a page has no `nextCursor`. While its page or a search is loading it is `aria-disabled` and does nothing (not `disabled`, which drops keyboard focus); it is absent while the list is first loading or search results are shown.
- **R-3 Filters.** The filter chips and their counts cover every loaded item. Load more is shown under any chosen chip, so older items of that kind can be loaded; the chosen chip stays chosen.
- **R-4 Errors.** A failed Load more keeps the items shown, shows the message `loadItems` already uses in an alert, and keeps the button so it can be tried again. Trying again clears the alert.
- **R-5 Starting over.** A list load (sign-in, Clear, leaving a search, a privacy change) starts again at the first page. A Load more answer is dropped when a list load, search or account change started after it.
- **R-6 Delete.** With only the first page shown, a delete reloads the list (BAC-59 R-9, unchanged). With older pages shown, a reload would drop them: the item is removed in place when the delete succeeded or the item was already gone (`404`), and the pages and cursor stay. Other errors leave the list as it is. Search's delete behaviour (BAC-60 R-10) is unchanged.
- **R-7 Count.** The sub-line says "Your latest `{n}` links" while a next page exists, else "`{n}` links saved" ("1 link saved"). Replaces BAC-93 R-5's "full page" rule, so exactly 50 items read "50 links saved".
- **R-8 Empty filter.** A chip with no loaded match says "No links of this kind in your latest `{n}`. Load more to look further back." while a next page exists, else "No links of this kind."

## 4. Decisions (proposed; change them in review)

1. **A button, not infinite scroll.** It matches search and the topic page, works by keyboard, and never loads pages the user didn't ask for.
2. **Kinds stay in the browser.** Code, Shopping and Social are guessed from the link's host (`preview.ts`); the server knows only `VIDEO`/`ARTICLE`. Server-side filtering for Videos and Articles (`contentType`) is a possible follow-up, not part of this issue.
3. **50 per page.** The existing page size; the server allows up to 100.
4. **Delete in place with older pages (R-6).** Reloading would throw the user back to the first 50 after every delete. The keyset cursor stays valid when an item before it is deleted.

## 5. Out of scope

Server-side kind filtering, a "load all" action, remembering loaded pages across reloads, and any server, API, schema or class-diagram change.
