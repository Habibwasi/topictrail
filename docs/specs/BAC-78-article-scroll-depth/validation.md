# BAC-78 – Scroll depth per article on infinite-scroll pages: validation

How to prove each requirement in `requirement.md`. Unit tests cover the reading element, the geometry, pausing and the instance logic with fakes; manual checks in real Chrome cover real layouts and the site's own URL rewrites.

## 1. Commands (in `extension/`, same as CI)

```sh
npm run lint
npm run compile
npm test
npm run build
```

All four must pass (R-20).

## 2. Automated tests (vitest, synthetic data only)

### `lib/webpage/page.test.ts`

| Test | Requirement |
|---|---|
| `elementFromPoint` stubbed to return a `<p>` inside `article > div > article` → the outer `article` | R-1 |
| Stub returns an element with no `article` ancestor, or `null` → `null` | R-1 |
| Two sibling articles; stub returns a node in the second → the second | R-1 |
| `elementFromPoint` is called with `innerWidth / 2`, `innerHeight / 2` | R-1 |
| `elementGeometry`: `rect.top = 300` → position 0; `rect.top = −1200`, height 4000, window 800 → `[1200, 800, 4000]`; an element no longer in the document → null | R-6 |
| `isInDocument`: true for an element in the document, false once it is removed | R-4 |
| `historyEntryKey`: the current entry's key; null without the Navigation API or a current entry | R-10 |
| The BAC-49 static check (no `textContent`, `innerText`, `innerHTML`, …) still passes on `page.ts`, `articleCapture.ts`, `article.content.ts` | R-17 |

### `lib/webpage/browserAdapter.test.ts`, `engagementProbe.test.ts`

| Test | Requirement |
|---|---|
| All existing BAC-9 tests pass unchanged (default page geometry) | R-6 |
| With an element geometry source: a user scroll to position 1600 of a 4000 px element in an 800 px window → depth 0.5; a page `scrollHeight` change alone changes nothing | R-6 |
| An element no taller than the window → depth 1 | R-6 |
| A restored or script-made scroll into the element adds no depth | R-6 |
| `measure()` to a 300 px element (window 800) after 10 % page depth → depth stays 0.1 through user scrolls and the 1 s re-measure | R-4 |
| `measure()` to an element whose top is above the window top but whose bottom is above the centre (scrolled past) → depth stays the page-mode depth | R-4 |
| `measure()` to a 718 px element whose top is 200 px above the window top (centre inside) → element depth (1) at once | R-4, R-6 |
| `measure()` to a 4000 px element below the window top → page-mode depth until a user scroll brings its top above the window top, then element depth | R-4, R-6 |
| Paused probe: input and 60 s pass → dwell and depth unchanged; resumed → counts again | R-7 |
| Snapshots report `ruleVersion: 'web-dwell-scroll-v2'` | R-9 |

### `lib/articleCapture.test.ts` (fake page, fake probes, fake clock)

| Test | Requirement |
|---|---|
| No reading element ever → behaves exactly as BAC-49 (existing tests pass unchanged) | R-3, R-12 |
| Short `<article>` cards at the centre, no rewrite → one page-mode probe, whole-page depth, saved under the page URL | R-3, R-4 |
| Rewrite with article 1 noted → same probe, dwell kept, geometry switched to article 1, URL kept, no new check | R-4, R-12 |
| Rewrite in page mode with no article noted → new instance, as BAC-49 | R-12 |
| First article noted, then removed from the document before the rewrite → the article at the centre now is adopted | R-4 |
| A `pushState` after the last tick, then a stale answer → handled as a navigation: new segment in page mode, no article mode or URL claims carried over | R-10, R-11, R-13 |
| Article 2 already at the centre at the first rewrite → article 1 keeps the load URL, article 2 takes the new one | R-4, R-13 |
| A → B: A's probe paused, a new probe for B; B → A: A resumed with its values, B paused | R-5, R-7 |
| Reading element `null` for a while → current instance unchanged | R-5 |
| `history.length` grows (no Navigation API), `popstate`, or a new entry key with `history.length` unchanged (back, then `pushState`) → all instances stopped, page mode again, meta tags off | R-10, R-11 |
| Fragment-only change → nothing | R-10 |
| Article 1 (load URL) read partly under the next URL → sent under the load URL with canonical, `og:title` and description | R-13, R-14 |
| A later article → its own URL and `document.title`, no description, not the canonical link; the development log holds neither | R-13, R-14, R-18 |
| Two articles saved → each message carries only its own URL and title, no scroll samples | R-16 |
| **Real order 1:** rewrite to B while article 1 is current and all its dwell comes after → article 1 under A, article 2 under B with "Title B" | R-13 |
| **Real order 2:** article 3 current while the URL is still B (article 2's) → not sent when it qualifies, keeps measuring; after the rewrite to C → sent under C | R-13, R-15 |
| Stale answer, then article 3 reached before the URL switch → article 3 doesn't take article 2's URL; after the switch it takes its own; article 2 gets its URL back | R-13 |
| Scrolling back to article 1 under article 2's URL → article 1 keeps A | R-13 |
| A finished (sent) article still lets the next one start on scroll | R-5 |
| 21 elements in turn → the oldest paused instance is stopped; at most 20 probes alive | R-16 |
| Development logger gets mode and switch lines, never a URL or title | R-18 |

### `lib/captureHandler.test.ts`, `engagement.test.ts`

| Test | Requirement |
|---|---|
| Saved article events carry `web-dwell-scroll-v2` even when the sender sends `v1` | R-9 |

## 3. Real-page harness and manual checks

### Harness (before the manual checks)

The real modules (`articleCapture.ts`, `browserAdapter.ts`, `engagementProbe.ts`, `page.ts`) are bundled with esbuild and run in a CDP isolated world (the same kind of world a content script runs in) on the test page in Chrome. A fake background allows capture and records the items. The reading is simulated with mouse movement and the wheel.

| # | Do this | Expected | Requirement |
|---|---|---|---|
| H0 | From the isolated world: scroll through the page; `pushState`, then back | `history.length` unchanged by the site's rewrites and +1 on `pushState`; `popstate` received; the centre lookup returns each real article in turn, not sidebar or nested cards | R-1, R-10 (plan step 1) |
| H0b | From the isolated world: `navigation.currentEntry.key` through the site's rewrites, a `replaceState`, a `pushState`, back, and a `pushState` after going back | Same key on rewrites; a new key on each of the others, also where `history.length` doesn't change | R-10 |
| H1 | Read article 1 for 35 s parked just past the site's URL switch, scroll through article 2 for 36 s, then go to article 3 before its URL switch and read it for 36 s | Three items, each with its own URL and title, rule v2, depth within its own article; article mode starts at the first rewrite | R-1 to R-9, R-13, R-14 |
| H2 | A blog index with short `<article>` cards (Smashing Magazine's article list): one wheel turn puts a card at the centre, then 35 s of reading | Page mode only, whole-page depth, nothing saved | R-3, R-4 |
| H3 | Same index: a card at the centre for 32 s, then the page rewrites its URL to `/articles/page/2/` (`replaceState`, as an infinite-scroll listing does); 20 s more, then on to the next card for 34 s. Again with the first card scrolled past before the rewrite | The adopted measurement keeps its page-mode depth and is not saved on depth 1. The next card is saved with depth 1 after 30 s (known limitation, `requirement.md` section 7) | R-4, R-6 |

### Manual checks (Chrome, development build, Docker Compose stack as in BAC-49)

Public pages chosen by the tester only. "Saved" means the row in `content_items` and its two events in `engagement_events`.

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Open `https://www.iranintl.com/fa/202611232692`. Read the first article ≥ 30 s, then scroll into the next and read it ≥ 30 s, scrolling through at least a quarter of it. Sync. | Two items: the first under `/fa/202611232692` with its own title, the second under its own URL and title; both `web-dwell-scroll-v2`; each depth is plausible for its own article (log lines show the switch) | R-1, R-4 to R-6, R-13 |
| M2 | Same page: scroll quickly through four articles in 20 s, then stop | Nothing saved (no article got 30 s) | R-7, R-8 |
| M3 | Same page: read article 2 for 20 s, scroll back to article 1 for 15 s, return to 2 for 15 s | Article 2 saved once its own active time reaches 30 s; article 1's 15 s did not count toward it | R-5, R-7 |
| M4 | Same page: after M1, click a link to another article on the site (real navigation) | Previous instances dropped (log), new measurement from zero; the new page's article saved under its URL after it qualifies | R-10, R-11 |
| M5 | A page with a cookie banner or sticky video over the centre, inside an article | Measurement continues for the article under it | R-5 |
| M6 | Regression: a long Wikipedia article (single `<article>` or none) | One item, as in BAC-49 M1, with `web-dwell-scroll-v2` | R-3, R-9 |
| M7 | Regression: Vite docs, in-page link from `/guide/` to `/guide/features` | Two items with their own URLs and titles, the second without a description (BAC-49 M12) | R-11, R-14 |
| M8 | DevTools Performance during M1, 2 min of scrolling | No long tasks from the content script | R-2, R-16 |
| M9 | `docker compose logs api` and the tab's console after M1–M7 | No titles or URLs in logs | R-16, R-18 |
| M10 | A blog index with short `<article>` cards: read for 40 s with little scrolling. Then an infinite-scroll listing that rewrites its URL to a next page (`/page/2/`): scroll until it does, read 40 s | Index: nothing saved, or saved only once a quarter of the page is scrolled; the console never says "article mode". Listing: article mode may start; the measurement adopted at the rewrite is not saved with depth 1 before a quarter of the page is scrolled. A card read 30 s after the rewrite may be saved with depth 1 (known limitation) | R-3, R-4 |
| M11 | A page with comments as `<article>` elements: read the comments for 40 s | Same as M10 | R-3, R-4 |
| M12 | On a documentation SPA: open page A, go to B by a link, go back, then follow a link to C | C starts a new measurement (log); nothing read on A or B is credited to C | R-10, R-11 |

## 4. Definition of done

- [ ] Decisions in `requirement.md` confirmed by Samuel (Decisions 6 and 9 changed after his review on 2026-11-25)
- [x] Step 1 browser assumptions checked and recorded in `CHANGELOG.md` (H0, H0b, 2026-11-25)
- [x] All automated tests in section 2 written and passing
- [x] Harness H1 and H2 run on real pages and recorded in `CHANGELOG.md`; H1, H2 and H3 rerun after the second review (2026-11-27)
- [x] Manual checks: M1, M3, M4, M6 and M7 passed on 2026-11-25 (before the review changes). M2, M5, M8, M10, M11 and M12 passed on 2026-11-27 with code `c355cf4`. Both runs were done by Habib in Chrome with the production build of this branch against production (`topictrail.web.app`), not the Docker stack, and were judged from the dashboard, since production builds have no console log. M9 was not run against the Docker stack; the server is unchanged, so BAC-49 M14 stands
- [x] R-19 documents updated
- [x] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
