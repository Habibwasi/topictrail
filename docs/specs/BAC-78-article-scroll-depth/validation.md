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
| `elementGeometry`: `rect.top = 300` → position 0; `rect.top = −1200`, height 4000, window 800 → `[1200, 800, 4000]` | R-6 |
| The BAC-49 static check (no `textContent`, `innerText`, `innerHTML`, …) still passes on `page.ts`, `articleCapture.ts`, `article.content.ts` | R-17 |

### `lib/webpage/browserAdapter.test.ts`, `engagementProbe.test.ts`

| Test | Requirement |
|---|---|
| All existing BAC-9 tests pass unchanged (default page geometry) | R-6 |
| With an element geometry source: a user scroll to position 1600 of a 4000 px element in an 800 px window → depth 0.5; a page `scrollHeight` change alone changes nothing | R-6 |
| An element no taller than the window → depth 1 | R-6 |
| A restored or script-made scroll into the element adds no depth | R-6 |
| Paused probe: input and 60 s pass → dwell and depth unchanged; resumed → counts again | R-7 |
| Snapshots report `ruleVersion: 'web-dwell-scroll-v2'` | R-9 |

### `lib/articleCapture.test.ts` (fake page, fake probes, fake clock)

| Test | Requirement |
|---|---|
| No reading element ever → behaves exactly as BAC-49 (existing tests pass unchanged) | R-3, R-12 |
| Element A appears after 10 s → same probe, dwell kept, geometry switched to A | R-4 |
| A → B: A's probe paused, a new probe for B; B → A: A resumed with its values, B paused | R-5, R-7 |
| Reading element `null` for a while → current instance unchanged | R-5 |
| Rewrite (same `history.length`) in article mode → no instance ended; in page mode → new instance | R-10, R-12 |
| `history.length` grows, or `popstate` → all instances stopped, map cleared, page mode, meta tags off | R-10, R-11 |
| Fragment-only change → nothing | R-10 |
| Article 1 (load URL) read partly under the next URL → sent under the load URL with canonical, `og:title` and description | R-13, R-14 |
| A later article → its own URL and `document.title`, no description, no canonical; the development log holds neither | R-13, R-14, R-18 |
| **Real order 1:** rewrite to B while article 1 is current and all its dwell comes after → article 1 under A, article 2 under B with "Title B" | R-13 |
| **Real order 2:** article 2 current while the URL is still A (article 1's) → not sent when it qualifies, keeps measuring; after the rewrite to B → sent under B | R-13, R-15 |
| Scrolling back to article 1 under article 2's URL → article 1 keeps A | R-13 |
| A finished (sent) article still lets the next one start on scroll | R-5 |
| 21 elements in turn → the oldest paused instance is stopped; at most 20 probes alive | R-16 |
| Serialized message contains no scroll samples and no URL or title besides the item's own | R-16 |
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
| H1 | Read article 1 for 35 s parked just past the site's URL switch, scroll through article 2 for 36 s, then go to article 3 before its URL switch and read it for 36 s | Three items, each with its own URL and title, rule v2, depth within its own article | R-1 to R-9, R-13, R-14 |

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

## 4. Definition of done

- [ ] Decisions in `requirement.md` confirmed by Samuel
- [x] Step 1 browser assumptions checked and recorded in `CHANGELOG.md` (H0, 2026-11-25)
- [x] All automated tests in section 2 written and passing
- [x] Harness H1 run on the test page and recorded in `CHANGELOG.md`
- [x] Manual checks run and recorded in `CHANGELOG.md` (2026-11-25, against production; M1, M3, M4, M6, M7 passed; M5, M8 not run; M9 see changelog)
- [x] R-19 documents updated
- [ ] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
