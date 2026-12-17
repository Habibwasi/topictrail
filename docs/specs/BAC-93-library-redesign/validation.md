# BAC-93 – Library and Topics redesign: validation

How to prove each requirement in `requirement.md`. Vitest covers the pure functions, the components and the pages with mocked `fetch` and Firebase. Manual checks cover the real browser, the CSP and the look.

## 1. Commands (same as CI)

```
cd dashboard
npm run lint
npm run compile
npm test
npm run build
```

## 2. Automated tests

### `src/preview.test.ts`

| Test | Requirement |
|---|---|
| Each kind from at least two hosts and one path rule: youtube.com, youtu.be and `platform 'YOUTUBE'` → video; github.com, `x.vercel.app` → code; developer.mozilla.org, `/docs/` path → doc; power.dk, `/product` path → shop; linkedin.com → social; example.org → generic | R-7 |
| Order: a youtube.com URL with `/docs/` in the path is video; matching ignores case | R-7 |
| `www.` is dropped from `host`; the monogram is the upper-case first letter of the name | R-7 |
| Same item twice → equal previews; two video items with the same host and different ids can get different tints | R-7 |
| An unparsable `sourceUrl` gives `host` "", monogram "?", and kind from `platform` | R-7 |
| Every tint with its text colour has contrast ≥ 4.5:1 (computed in the test) | R-9 |
| `cleanTitle`: `(9) Inbox` → `Inbox`; `What is a URL? - Learn web development \| MDN` → `What is a URL? - Learn web development`; a long tail (≥ 30 characters) is kept; a 70-character title ends in `…` at 60; `\| MDN` alone returns the original | R-8 |

### `src/groupByDay.test.ts`

| Test | Requirement |
|---|---|
| Items from today, yesterday and three days ago (with a fixed clock) → three groups, newest first, labels "Today", "Yesterday" and the `Intl` format | R-13 |
| 23:30 and 00:30 local time fall on different days | R-13 |
| An invalid `capturedAt` goes into a last group "Earlier" | R-13 |
| `shortDate`: month and day this year, the year for other years, "" when unreadable | R-24 |

### `src/Menu.test.tsx`

| Test | Requirement |
|---|---|
| Enter on the trigger opens the menu, `aria-expanded` is true and focus is on the first item | R-4, R-10 |
| Arrow Down/Up wrap; Home/End jump | R-10 |
| Escape closes and focuses the trigger; Tab and an outside click close | R-10 |

### `src/App.test.tsx` (new and changed)

| Test | Requirement |
|---|---|
| Nav: Library, Topics and Privacy are buttons; the current one has `aria-current="page"` | R-3 |
| Account menu shows the email and Sign out; Sign out calls `signOut` | R-4 |
| `h1` is "Your library" (changed); one `h1` per view | R-5 |
| Sub-line says "`n` links saved" for fewer than 50 and "Your latest 50 links" for 50 (with a next page since BAC-95 R-7) | R-5 |
| Mode radios: choosing Keyword doesn't send a request; the next search uses it (the six changed `Mode` lines) | R-6 |
| Grid: each card has "Open source" only for a web URL; More → Delete → `ConfirmDialog` → `POST /v1/items/delete` (the ten changed Delete queries) | R-10 |
| After Cancel in the dialog, focus is on "More actions for <title>" | R-10 |
| Copy link: `clipboard.writeText` gets the URL and the status says "Link copied."; a rejected write says "Couldn't copy the link." | R-10 |
| List view: each row has Open, Copy link and Delete; Delete opens the dialog | R-11 |
| View toggle: List sets `aria-pressed`, stores `'list'`; a reload renders rows; a stored `'bogus'` or a throwing `localStorage` gives grid; storage holds no other key | R-12 |
| Day `h2`s in the library, item titles `h3`; in search no day groups, titles `h3`, snippet shown | R-13, R-14 |
| No count line while search results are shown | R-5 |
| The delete dialog's confirm button has `danger-button`; Cancel doesn't | R-25 |
| Before Firebase answers, no sign-in button and `main` is `aria-busy`; after `null`, the sign-in button | R-26 |
| Chips: counts on All only; an empty kind's chip is absent; Videos shows only videos; chips hidden during search; reset on account change | R-15 |
| While items load: status text present, skeletons `aria-hidden` | R-16 |
| The existing marker tests (title and search text not in storage, URL or console) pass unchanged | Must never happen |

### `src/TopicsPage.test.tsx` (new and changed)

| Test | Requirement |
|---|---|
| `h1` "Your topics" (changed in `App.test.tsx`); sub-line total and count; one section per topic, server order; `Open topic <name>` and `Open topic Updating…` | R-17 |
| Shelf requests use `limit=4`; with 5 topics, no more than 3 requests are open at once | R-18 |
| Opening a topic and coming back while shelf requests are still open: the old requests still count, so no more than 3 are open at once | R-18 |
| Unmounting the topics page (another view, or an account change) aborts its open shelf requests, so a new mount cannot open 3 more on top of them | R-18 |
| A shelf's answer that arrives after Try again, after unmount, or after an account change is dropped | R-18 |
| One shelf failing shows "Couldn't load these items." and Try again; the other shelves render | R-18 |
| A tile is a link named by the title for a web URL and not a link for `javascript:`; no `Delete` button or menu item on the page | R-19 |
| Opening a topic focuses its `h2`; Back focuses that topic's Open topic once the list is back, and only once | R-23 |
| The shelf dot is inside the `h2`, `aria-hidden`, and adds no text | R-17 |
| The topic page: Back to topics, items as cards with `h4` titles, no More button, Load more works; `loadTopicItems` without `limit` still sends 25 | R-18, R-20 |

### `src/PrivacyPage.test.tsx` (new)

| Test | Requirement |
|---|---|
| The section nav has a link to each section (`#consent`, `#sites`, `#delete`, `#account`) and each section exists with its `h2` | R-22 |
| The `h1` "Privacy settings" shows while loading, after loading and after a load error, and there is one `h1` | R-22 |
| Active consent shows one chip per allowed type ("Videos", "Articles and web pages") and "Consent given on <date>."; no consent shows the existing text | R-22 |
| A default site has the "Excluded by default." pill; another site doesn't | R-22 |
| Every existing BAC-59 test passes unchanged, except the one line that matched the old consent sentence, which now expects the chips (Decision 4) | R-22 |

### `src/noRawHtml.test.ts`, `hostingConfig.test.ts`

Pass unchanged: no raw HTML, and the CSP in `firebase.json` is the same (Must never happen).

## 3. Manual checks

| # | Check | Requirement |
|---|---|---|
| M1 | `npm run build` before and after PR 1: note the total size of `dist/assets`. Fonts come from `dist`, Latin only | R-1 |
| M2 | Against the deployed API, with DevTools Network open on the library and Topics pages: every request goes to the dashboard's own host, the API or the Firebase hosts in the CSP. The console shows no CSP violation | R-1, Must never happen |
| M3 | At 1280 px, compare with images A, B and C, allowing for the exceptions in handoff §1. Screenshots go in each PR | R-3 to R-20 |
| M4 | Keyboard only: search, change mode, filter, switch views, open a link, copy it, delete it with the dialog, open a topic, go back. Focus is visible at every step | R-2, R-10, R-11 |
| M5 | At 360 and 390 px: nav visible, chips scroll, one column, no thumbnails in the list, no horizontal page scroll | R-21 |
| M6 | With reduced motion switched on in the OS: no lift on hover, no shimmer | R-2, R-16 |
| M7 | Screen reader (NVDA or VoiceOver): heading list reads h1 › day h2 › item h3; previews are not read; menus announce as menus | R-9, R-10, R-13 |
| M8 | Contrast checker on meta text, chips, badges and every preview tint: ≥ 4.5:1 | R-9 |
| M9 | The dashboard's privacy page beside the extension's (BAC-94 PR 3 screenshots) at 1280 and 390 px: same nav, cards, chips, list, fields and buttons; keyboard through every control with visible focus | R-22 |
| M10 | After PR 6, again at 1280, 390 and 360 px: Tab to the search field shows the 2 px ring around the field; Open topic and Back move focus to the heading and back to that Open topic; a long topic name wraps with its dot on the first line; a tile's code preview doesn't overlap its title; dates read "Nov 29"; the delete dialog's confirm button is red; a reload while signed in doesn't show the sign-in screen | R-2, R-23 to R-26 |
