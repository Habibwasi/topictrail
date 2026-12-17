# Library and Topics redesign: handoff for the coding agent

**Who:** Habib (design chosen 2026-12-15).
**Status:** proposal, approved by Habib. Put this folder at `docs/proposals/library-redesign/` and work spec-driven as `AGENTS.md` says (see §10).
**Scope:** the dashboard only (`dashboard/src`). No server changes are needed for the first version. Optional server work is listed separately in §8.

---

## 1. What we are building

| | Where | What |
|---|---|---|
| **A** | Library, **default view** | Card grid. Each link shows a preview, a site icon, the domain and the title. Links are grouped by day and can be filtered with chips. |
| **B** | Library, **list view** (toggle) | The same items as compact rows with a small thumbnail. Actions show on hover or focus. |
| **C** | **Topics page** (existing view) | Topic "shelves": one section per topic with a row of its first 4 items, plus "Open topic →". **Light theme only.** |

The look should feel calm and editorial: off-white page, white cards, one green accent, and real visual variety from the previews. Avoid the current "every item is an identical box with two buttons" look.

### Mockups

Live canvas (the source of truth for how it looks): https://claude.ai/artifact/7zSNd4MkRQ6e4HEqrwrbUA

**A: Library, card grid (default)**
![A: card grid](images/A-library-grid.png)

**B: Library, list view (toggle)**
![B: list view](images/B-library-list.png)

**C: Topics page, shelves**
![C: topic shelves](images/C-topics-shelves.png)

**Today, for comparison**
![Current library](images/current-library.jpg)
![Current topics](images/current-topics.jpg)

`mockups/*.html` hold the exact markup and inline styles behind each picture. **They are not runnable pages** (they need the design canvas runtime). Read them for exact sizes, colours and spacing. Don't copy them into the app.

### Read the mockups correctly

These parts of the mockups are illustrations and **must not be built as drawn**:

- **The topic tag on each card/row** ("Web development", "Hair dryers"). The library item API has no topic per item. Leave it out in v1 (see §8, Option T).
- **"[PRICE]" on the shop preview.** Prices are not captured. Never show one.
- **"Unread", "Favourites" and the topic sidebar in B.** These don't exist. B is adopted for its **row design**, inside A's page layout (see §5).
- **The search box on C.** There is no topic-scoped search. Leave it out on the Topics page.
- **The one-line topic descriptions on C.** Show the existing badges ("Summary available" / "No summary yet" / "Being updated") instead.
- **Item counts, dates and times** are sample data.

---

## 2. Constraints from the codebase (must hold)

1. **CSP** (`dashboard/firebase.json`): `img-src 'self' data:`, `font-src 'self'`, `style-src 'self'`, `connect-src` limited to the API and Firebase.
   - **No external images**: no favicons from Google's s2 service, no `og:image`, no `i.ytimg.com`. Previews in v1 are generated locally (§4).
   - **No Google Fonts CDN.** Self-host the fonts with `@fontsource/inter` (400, 500, 600) and `@fontsource/space-grotesk` (600, 700), imported in `main.tsx` so Vite bundles them into `dist`.
   - Put styles in `index.css` (or CSS modules) as classes. React `style={{…}}` objects only for per-item computed values (preview tint), which CSP allows because React sets them through the CSSOM. Never inject `<style>` text.
2. **No raw HTML** (`noRawHtml.test.ts`, BAC-61 R-14). Build everything as JSX. SVG icons as JSX components.
3. **Privacy (BAC-60 R-8, BAC-61 R-15):** item titles, topic names and search text never go into a URL, `localStorage`, the console or an error message. The **only** thing you may store is the view choice: `localStorage['tt.libraryView'] = 'grid' | 'list'`, wrapped in try/catch.
4. **Every link built from API data goes through `isWebUrl()`** (`ItemRow.tsx`) and opens with `target="_blank" rel="noopener noreferrer"`.
5. **Keep all existing behaviour in `App.tsx`**: the generation counters, search/list superseding, Load more, the delete flow through `ConfirmDialog`, the status/alert regions and account-change reset. This is a **presentation change**. Swap markup and styles and leave the state logic alone.
6. **Topic page has no Delete** (BAC-61 Decision 3). Shelves and topic-page tiles get no delete action.
7. **Accessibility stays at today's level or better:** heading levels (item titles `h2` in the list, `h3` in search results, `h4` on the topic page), one polite `role="status"` region, `role="alert"` for errors, 44×44 px minimum targets, visible focus rings, text contrast ≥ 4.5:1.
8. **Tests:** `App.test.tsx`, `TopicsPage.test.tsx` and `ItemRow.test.tsx` query by role and name. Keep these accessible names unchanged: `Topics`, `Privacy`, `Library`, `Load more`, `Clear`, `Back to topics`, `Open topic <name>`, `Delete <title>` (the menu item that starts a delete), `Delete item` (dialog confirm), `Continue with Google`. The `h1` changes from "Captured items" to "Your library": update those two assertions on purpose and mention it in the PR. Run `npm run lint && npm test && npm run build` before opening each PR.

### Data you actually have

```ts
// items.ts / search.ts
interface CapturedItem { id; title; platform: 'WEB' | 'YOUTUBE' | string; sourceUrl; capturedAt }
interface SearchResult extends CapturedItem { matchedChunk?: { snippet: string } }
// topics.ts
interface Topic { id; name: string | null; itemCount; isStale; hasSummary; updatedAt }
```

The library list loads `GET /v1/items?limit=50`. Topic items come from `GET /v1/items?topicId=…&limit=N`, where the server accepts `limit` 1–100.

---

## 3. Design tokens

Add these as CSS custom properties on `:root` in `index.css` and use them everywhere.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#F6F7F5` | page background |
| `--surface` | `#FFFFFF` | cards, header, inputs |
| `--surface-muted` | `#ECEFED` | segmented control track |
| `--ink` | `#14201B` | primary text, active chip, avatar |
| `--ink-2` | `#2E3B35` | secondary text on white |
| `--muted` | `#5B6B63` | meta text (passes 4.5:1 on `--bg` and white) |
| `--border` | `#E2E6E3` | card borders, dividers |
| `--border-strong` | `#D5DCD8` | inputs, chips |
| `--accent` | `#17694F` | primary buttons, links, logo |
| `--accent-hover` | `#0F4D3A` | hover |
| `--accent-tint` | `#E3F0EA` | active nav item, tag/badge background |
| `--danger` | `#B42318` | delete icon and menu item |
| `--yt-red` | `#E5322D` | play badge on video previews |

**Type:** body is Inter 15px/1.5. Headings use Space Grotesk: page title 40px/1.1, weight 700, letter-spacing −0.02em. Shelf title 24px/600. Card title is Inter 15px/600 with line-height 1.35, clamped to 2 lines. Meta is 12–13px in `--muted`. Day labels are 13px/600, uppercase, letter-spacing .06em, in `--muted`.

**Radius:** cards 14px, preview inside a card 0 (it bleeds to the card edge). Shelf tiles 12px. Inputs 12px, buttons 8–10px, chips and pills 999px.

**Shadow:** none at rest. Card hover: `0 8px 24px rgb(20 32 27 / 10%)` and `translateY(-2px)`, 150ms. Respect `prefers-reduced-motion` (no translate).

**Layout:** content `max-width: 1200px`, side padding 24px. Grid gap 20px, section gap 40px.

---

## 4. Generated previews (the core of the redesign)

Create **`dashboard/src/preview.ts`**: pure functions, no network, fully unit-tested.

```ts
export type PreviewKind = 'video' | 'code' | 'doc' | 'shop' | 'social' | 'generic'
export interface Preview {
  kind: PreviewKind
  host: string        // 'developer.mozilla.org' (without 'www.')
  monogram: string    // 'M': first letter of the registrable name, upper-case
  monogramBg: string  // from a fixed palette, chosen by a hash of host
  tint: string        // preview background, from a fixed palette, chosen by a hash of host
  overlay: string     // short title for the preview (see cleanTitle)
}
export function previewFor(item: CapturedItem): Preview
export function cleanTitle(title: string): string
```

**Kind rules** (first match wins; match on host and path, case-insensitive):

| Kind | Rule |
|---|---|
| `video` | `platform === 'YOUTUBE'`, or host is youtube.com / youtu.be / vimeo.com |
| `code` | github.com, gitlab.com, bitbucket.org, linear.app, *.vercel.app, vercel.com, stackoverflow.com |
| `doc` | developer.mozilla.org, theodinproject.com, docs.*, *.readthedocs.io, wikipedia.org, medium.com, dev.to, overleaf.com, path contains `/docs/`, `/learn/`, `/wiki/` |
| `shop` | a small list (power.dk, hm.com, zara.com, jackjones.com, amazon.*, ebay.*, elgiganten.dk), or path contains `/product`, `/p/`, `/shop` |
| `social` | linkedin.com, discord.com, web.whatsapp.com, x.com, twitter.com, facebook.com, instagram.com, reddit.com |
| `generic` | everything else |

Keep the host lists in one exported constant so they are easy to extend.

**`cleanTitle`:** remove a leading notification counter like `(9) `, then remove a trailing site name after the last ` | `, ` - ` or ` · ` when what follows is shorter than 30 characters. Trim the result and cut it at 60 characters with `…`. If cleaning would leave nothing, return the original title.

**Palettes:** use fixed lists of 6–8 pale tints (`#DCE7F7`, `#E7E3F5`, `#F3E9DD`, `#E3F0EA`, `#F6E3E3`, `#E6EEF0`) and, for videos, deep tints (`#2B1F4A`, `#123B5E`, `#3A1414`, `#1D3B66`). Pick with a simple string hash of `host` (`video` hashes on `item.id` so videos vary). `code` always uses `#0D1117`. All text drawn on a tint must pass 4.5:1: `--ink` on pale tints, white on deep tints.

**`<Preview>` component** (`Preview.tsx`, `aria-hidden="true"`, because the card's text already says everything):

- `video`: deep tint, a centred red play badge (54×38, radius 10, white triangle), and the overlay title bottom-left in white Space Grotesk 15/700.
- `code`: `#0D1117` background with three or four "diff lines" drawn as monospace text bars in `#9FB3C8` and green `+` marks. These are decorative, not real code: use fixed placeholder bars (rounded rects), never invented code text. Overlay title bottom-left in `#E6EDF3`.
- `doc`: pale tint with a white "page" inset (left 18, right 40, top 18, flush bottom, radius 8 at the top) showing the overlay title in Space Grotesk 14/700 and three grey 6px lines.
- `shop`: pale tint with a simple outlined bag or tag icon in the centre. **No price.**
- `social`: pale tint with a large monogram circle.
- `generic`: pale tint with the overlay title in Space Grotesk 17/700, bottom-left.

Sizes: card preview `aspect-ratio: 16/9`, list thumbnail 120×68, shelf tile `16/10`. The same component scales by a `size` prop: `'card' | 'thumb' | 'tile'`.

**Site icon (monogram):** an 18×18 square, radius 5, `monogramBg`, white 10px/700 letter. 16×16 in the list.

---

## 5. Library page

### 5.1 Page chrome (shared by A and B; replaces the current header)

- **App bar** (white, bottom border `--border`, height 68). Left: logo (28px rounded-square mark in `--accent` + "TopicTrail" Space Grotesk 19/700). Then nav: **Library** and **Topics** as buttons. The current view gets `aria-current="page"` and the `--accent-tint` background. Right: avatar button (40px circle, `--ink`, first letter of the email) that opens an **account menu** with the signed-in email (text), **Privacy** and **Sign out**. The `Topics` and `Privacy` buttons must keep those accessible names.
- **Title row:** `h1` "Your library" + a sub-line "`{n}` links saved". Right: the **view toggle**, two 40×36 icon buttons in a white bordered group, `aria-label="Grid view"` / `"List view"`, `aria-pressed`.
- **Search row:** keep `SearchForm`'s props and behaviour. Restyle it as one 52px-tall white field (radius 12, border `--border-strong`) with a search icon. Keep a visible submit button: a 40px icon button at the right end of the field, `aria-label="Search"`. Keep the visible label for screen readers only (`.visually-hidden`), not removed. Change **Mode** from a `<select>` to a segmented control built as a `fieldset` with a visually hidden `legend` "Search mode" and three radio inputs styled as segments (Semantic / Keyword / Hybrid). Changing the mode still doesn't search (BAC-65 Decision 2). **Clear** appears as a text button when a search is shown.
- **Filter chips** (hidden while a search is shown): All · Videos · Articles · Code · Shopping · Social · Other. They map to the `kind` values video, doc, code, shop, social and generic. The count goes on "All" only. Hide a chip that would match nothing. They filter the **loaded** items client-side and are buttons with `aria-pressed`. If a filter leaves nothing, show "No links of this kind in your latest 50."

### 5.2 Grouping

- **List view (no search):** group by the local calendar day of `capturedAt`, newest first. Day labels are "Today", "Yesterday", then `Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' })` (e.g. "Saturday, Nov 29"), shown as an `h2` with the day-label style. Item titles move to **`h3`** in this view (update `ItemTitle`), so the outline is h1 › day h2 › item h3.
- **Search results:** keep the current "Results for “…”" `h2`, **no day groups**, ranked order, item titles `h3` (as today), and show `matchedChunk.snippet` under the title (2-line clamp, `--ink-2`).

### 5.3 A: Card (`ItemCard.tsx`)

A white card with radius 14 and a 1px `--border`, `overflow: hidden`, laid out as a flex column.
1. `<Preview size="card">`.
2. Body with padding 14/16/16 and gap 8:
   - Meta line: monogram + host (12px `--muted`).
   - Title heading (level from props), 15/600, 2-line clamp, full title in `title` attribute.
   - Snippet in search view only.
   - Footer pushed to the bottom (`margin-top: auto`): spacer, then **Open** (an icon link, 44×36, `aria-label="Open source"`, only if `isWebUrl`), then **More** (an icon button "⋯", `aria-label="More actions for <title>"`, `aria-haspopup="menu"`, `aria-expanded`).
3. **More menu:** "Open in new tab", "Copy link" (`navigator.clipboard.writeText`, then a polite status "Link copied."), a divider, and **"Delete"** in `--danger` with `aria-label="Delete <title>"`, which calls the existing `onDelete(item)` and therefore the existing `ConfirmDialog`. The menu follows the menu-button pattern: arrow keys move, Escape closes and returns focus to the trigger, a click outside closes it.
4. The whole card is **not** one big link, so the buttons inside stay reachable.

Grid: `display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 20px;` gives 4 columns at 1200px, 1 column on phones.

### 5.4 B: List row (`ItemListRow.tsx`), used when the view is "list"

Inside the same page chrome. **Don't** build B's sidebar. Each day group is a plain list with a 1px `--border` divider under its heading.

Row: a flex row with gap 16, padding 10/8, radius 10. Hover and `:focus-within` set the background to `#F4F7F5`.
- `<Preview size="thumb">` (120×68, radius 8). Hide it below 520px.
- Text column (`min-width: 0`): title 15/600 on one line with an ellipsis. Meta line: monogram 16 · host · local time `HH:mm` (on day-grouped lists) or the date (in search). Snippet below in search view.
- Actions on the right: Open (link), Copy link, Delete (the `--danger` icon, `aria-label="Delete <title>"`). Each is 44×44. They sit at 35% opacity and go to 100% on row hover or `:focus-within`, so they are always reachable by keyboard and never `display: none`.
- Bulk-select checkboxes: **not in v1** (see §8, Option B).

### 5.5 Empty, loading and error states

Keep today's texts and roles. Restyle "Loading your items…" with **skeleton cards** in place of the grid (6 cards, grey shimmer). Skeletons are `aria-hidden`, and the status text stays for screen readers. Under `prefers-reduced-motion`, show no shimmer.

---

## 6. Topics page (C)

### 6.1 Topic list → shelves (`TopicsPage.tsx`, the not-selected branch)

- Same app bar as the library (Topics current).
- Heading block: `h1` "Your topics" (Space Grotesk 40/700, centred) + the sub-line "`{total}` links in `{topics.length}` topics, grouped automatically." `total` is the sum of `itemCount`.
- One `<section aria-labelledby>` per topic, in the server's order:
  - Header row: a 12×12 colour dot (from a hash of `topic.id`, picked from the accent list `#2563EB #17694F #EA7A1E #9333EA #0E7490 #B42318`). Then an `h2` with the topic name (or "Updating…"), a count pill (white, `--border-strong`, 13px), and the existing badges ("Being updated", "Summary available" / "No summary yet"). On the right: **Open topic →** as a button with accessible name **`Open topic <name>`** (keep the existing tests passing) that calls `openTopic(topic)`.
  - Row: the first **4** items from `loadTopicItems(token, topic.id, undefined, 4)`. Add an optional `limit` argument to `loadTopicItems` (default stays 25). Grid `repeat(auto-fill, minmax(240px, 1fr))`, gap 16.
  - **Tile** (`TopicTile.tsx`): the whole tile is one link to the source (`isWebUrl`; if it fails, use a plain `div`). It contains `<Preview size="tile">` (radius 12, 1px `--border`), the title (14/500, 2-line clamp) and `host · date` (12px `--muted`). The focus/hover ring is a 2px `--accent` outline with an offset of 2 on the preview. No delete.
- **Loading:** fetch shelves with at most **3 requests at a time**. Each shelf shows 4 skeleton tiles until its own answer arrives, so one slow topic doesn't block the page. Each shelf drops stale answers with the same request-counter pattern the file already uses (and all of them on unmount). If a shelf fails, it shows its error inline ("Couldn't load these items.") plus a **Try again** button. The page keeps working.
- Keep the existing list-level states: "Loading your topics…", the empty text and errors.

### 6.2 One topic (selected branch)

Keep the structure, `SummaryPanel` and texts. Restyle only: "Back to topics" becomes a text button with a ← icon, the `h2` topic name uses Space Grotesk 32/700, the summary is a white card. **Items in this topic** (`h3`) render as the **A card grid** with item titles `h4` and **no More menu** (Open link only), plus the existing Load more.

---

## 7. Responsive and accessibility checklist

- Works at 360px: the app bar wraps, the nav stays visible, the view toggle sits under the title, chips scroll horizontally (`overflow-x: auto`, no visible scrollbar on touch), the grid has 1 column, list thumbnails are hidden.
- Every icon-only control has an `aria-label`. Decorative SVGs get `aria-hidden="true"`.
- Focus ring: `outline: 2px solid var(--accent); outline-offset: 2px` on all interactive elements, via `:focus-visible`.
- Colours are never the only signal: the active chip and nav item also get `aria-pressed` / `aria-current`.
- `prefers-reduced-motion`: no hover lift and no shimmer.

---

## 8. Not in v1: needs a separate decision and spec

- **Option P: real thumbnails.** Generated previews are the v1 answer because the CSP blocks outside images and NFR-6 keeps captured content private. Real images would mean either (a) allowing `i.ytimg.com` in `img-src`, which tells Google which videos the dashboard shows, or (b) the extension sending the page's `og:image` URL, and the server fetching it, encrypting it per user and serving it from `/v1/items/{id}/thumbnail` (then `img-src 'self'` still holds). (b) fits the privacy design. It needs a proposal in `docs/proposals/` and the team's agreement first. **Don't build either without that.**
- **Option T: topic tag on cards/rows.** Needs `topicId` and `topicName` on items in `GET /v1/items` (a schema and class-diagram change per `AGENTS.md`).
- **Option B: bulk delete in list view.** `POST /v1/items/delete` already accepts `{ ids: [...] }` (1–500). Checkboxes plus a sticky "Delete n selected" bar would reuse `ConfirmDialog`. It needs its own requirements, because this is a destructive action.
- **The library list shows only the latest 50.** Paging the library ("Load more" or infinite scroll) is a separate spec.

---

## 9. Suggested files

New: `preview.ts`, `preview.test.ts`, `Preview.tsx`, `ItemCard.tsx`, `ItemListRow.tsx`, `ItemMenu.tsx`, `AppBar.tsx`, `ViewToggle.tsx`, `FilterChips.tsx`, `TopicShelf.tsx`, `TopicTile.tsx`, `Skeleton.tsx`, `icons.tsx`, `groupByDay.ts` (+ test).
Changed: `App.tsx` (markup only), `SearchForm.tsx` (segmented mode, icon submit), `TopicsPage.tsx`, `topics.ts` (`limit` argument), `index.css` (tokens and components), `main.tsx` (font imports), `package.json` (`@fontsource/inter`, `@fontsource/space-grotesk`).
`ItemRow.tsx`: keep `isWebUrl` there (or move it to `urls.ts` and re-export it), and replace the row with `ItemCard` / `ItemListRow`.

---

## 10. How to deliver (from `AGENTS.md`)

1. Pull `main`. Branch `habib/library-redesign` (or per PR, below).
2. Create `docs/specs/<BAC-issue>-library-redesign/` with `requirement.md` (numbered R-1…, taken from §§4–7 of this file), `plan.md`, `validation.md` and `CHANGELOG.md`. Ask Habib for the Linear issue number if none is given.
3. Ship it as **four small PRs**, each with a `dashboard/CHANGELOG.md` entry and a top-level `CHANGELOG.md` entry (Who/Why/What changed, absolute dates):
   1. Tokens, self-hosted fonts, app bar and account menu, restyled `SearchForm`.
   2. `preview.ts` + `Preview` + `ItemCard` + the grid, day grouping, filter chips and More menu (A).
   3. `ItemListRow` + view toggle with the saved choice (B).
   4. Topic shelves, tiles and the restyled topic page (C).
4. Each PR: `npm run lint && npm test && npm run build` pass, with new tests for `previewFor`, `cleanTitle`, `groupByDay`, filter chips, view toggle persistence, menu keyboard behaviour, shelf loading/error/stale-answer handling, and the heading levels. Add screenshots at 1280px and 390px to the PR description.
5. Never push to `main`. Open a PR with `gh pr create` for the other person to review.

## 11. Done when

- The library at 1280px matches image A (grid) and image B (list toggle), and the Topics page matches image C, within the §1 exceptions.
- There are no network requests to new hosts and `firebase.json`'s CSP is unchanged.
- All existing tests pass (with only the deliberate `h1` change), plus the new ones.
- Keyboard only: you can search, filter, switch views, open a link, copy it, delete it (with the confirm dialog), open a topic and go back, with visible focus at every step.
