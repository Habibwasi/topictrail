# BAC-78 – Scroll depth per article on infinite-scroll pages: plan

Requirements: `requirement.md` (R-1 … R-20). Proof: `validation.md`.
Estimate: 8 h. Spec branch `habib/bac-78-article-scroll-depth-spec`; code on `habib/bac-78-article-scroll-depth` from `main` once Samuel has confirmed the decisions.
Each step ends with `npm run lint && npm run compile && npm test` green in `extension/`. The probe's math (`EngagementProbe`) does not change; the change is in what geometry it is given and how many probes there are.

## 1. Target layout

```
extension/
  lib/
    webpage/
      page.ts                 + readingElement, elementGeometry, historyEntryKey         (R-1, R-6, R-10, R-17)
      browserAdapter.ts       geometry source passed in; pause/resume a probe            (R-6, R-7)
      engagementProbe.ts      PROVISIONAL_RULE.version → 'web-dwell-scroll-v2' only       (R-9)
    articleCapture.ts         several instances per page load, article mode from the first
                              rewrite, rewrite vs. navigation, first free URL per article (R-3 to R-5, R-8, R-10 to R-16)
  entrypoints/
    article.content.ts        passes the history entry key, history.length and the
                              reading-element finder in                                   (R-10, R-17)
```

## 2. Steps

### Step 1 – Check the two browser assumptions (0.5 h)
In the content script's isolated world on the test page (development build, temporary log, not committed): (a) `history.length` stays the same across the site's rewrites and grows on a `pushState` link on a documentation SPA; (b) `elementFromPoint` at the window centre returns an element inside the article being read, not the sidebar. If (a) fails, stop and come back to Decision 6 before writing code.

### Step 2 – Reading element and its geometry, test first (1 h)
`page.ts`:
- `readingElement(doc, win): Element | null`: `elementFromPoint(innerWidth / 2, innerHeight / 2)`, then walk `parentElement` and keep the last `ARTICLE` seen (R-1). jsdom has no layout, so tests stub `elementFromPoint` and use fixtures with nested and sibling articles.
- `elementGeometry(el): [position, viewportHeight, height]` from `getBoundingClientRect()`: `[max(0, −rect.top), innerHeight, rect.height]` (R-6).
- `isInDocument(el)`: `isConnected`, so an article the site removed is not adopted (R-4).
- `historyEntryKey(win)`: `navigation.currentEntry.key`, or null without the Navigation API (R-10).
Only `tagName`, `parentElement`, `getBoundingClientRect`, `isConnected` and `navigation.currentEntry.key` are touched; the BAC-49 static check still passes (R-17).

### Step 3 – Adapter: a geometry source per probe and pausing, test first (1.5 h)
`observeCurrentPage` gets an optional `geometry: () => [number, number, number]` (default: the page, as today) and returns `pause()` / `resume()` besides `stop()`. `pause` calls `probe.setVisible(false)`, then removes the probe's listeners and its 1 s timer; `resume` adds them again and restores the real visibility and focus. One probe stays one instance. `measure(geometry)` switches a running probe to an article: `EngagementProbe.resetScroll(true)` forgets the scroll measurement but reports the page-mode depth it had until a measurement shows the element's top above the window top with the window centre still inside it (R-4). The BAC-9 tests pass unchanged (default geometry, never paused) (R-6, R-7).

### Step 4 – Capture script: instances per reading element, test first (3 h)
`articleCapture.ts`:
1. `ArticlePage` gains `historyEntryKey(): string | null`, `historyLength(): number` and `readingElement(): object | null` (an opaque key, so the logic stays testable with fakes).
2. Instances (`Reader`) live in a list (`readers: Reader[]`) per navigation segment, plus a `current` pointer. Page mode: one reader whose element is null (R-3).
3. On tick and on user scroll (throttled 250 ms, R-2): look up the reading element. None → nothing changes. Page mode → only note the first article seen. Article mode and a different element → `pause()` the current one, then `resume()` the kept instance or start a new one (R-5). More than 20 → drop the paused instance that was current longest ago (R-16). Instances hold their element in a `WeakRef`.
4. URL check (`onUrlMaybeChanged`): `popstate`, a changed history entry key (or, without the Navigation API, a larger `history.length`) → navigation: stop every instance, clear the map, mark "after navigation", start in page mode (R-10, R-11). Otherwise a rewrite: in page mode with an article noted and still in the document (else the one at the centre now), the instance adopts that article and switches its probe's geometry to it, keeping the page-mode depth until the user has scrolled into it (R-4), then step 3 runs at once; in page mode without one, a new instance as today; in article mode only record it (R-12).
5. `noteUrl`: when a measurement starts or becomes current, on a rewrite while it is current, and on qualifying, it takes the normalized URL shown if it has none and no other measurement of the segment has it; while its URL is shown, it keeps `document.title` (R-13). After a stale answer the URL is checked first, so a navigation since the last tick starts its own segment (R-11); otherwise the new segment keeps article mode and each article's URL and title (R-13).
6. On qualifying: no URL yet → keep measuring; URL already in `done` → stop; otherwise build the item, with meta tags only when that URL is the load URL and no navigation happened (R-14, R-15). Development log lines per R-18.

### Step 5 – Rule version and documents (0.5 h)
`PROVISIONAL_RULE.version = 'web-dwell-scroll-v2'` (one constant; `WEB_DWELL_SCROLL_RULE` and the background follow it). Update the tests that name v1. R-19 documents: BAC-7 R-7 note, BAC-9 PoC README and `requirement.md` R3 note, `extension/README.md`, class diagram if `EngagementDetector` names v1 (check the drawio label), changelogs.

### Step 6 – Real-page harness and manual checks (1.5 h)
Before the manual checks: bundle the real `articleCapture.ts`, adapter and `page.ts` with esbuild, run them in a CDP isolated world on the test page with a fake background, and simulate reading (validation section 3, H1). Then run `validation.md` section 3 in Chrome with the extension; record results in this folder's `CHANGELOG.md`.

## 3. Risks

| Risk | Handling |
|---|---|
| `elementFromPoint` hits a fixed header, banner or video at the centre | R-5: no reading element keeps the current instance. Manual check M5. |
| A site wraps the whole page (all articles) in one outer `<article>` | Then that is one reading element: behaves like page mode with element depth. Noted if seen in manual checks; not fixable without reading text. |
| An article element is replaced while being read (re-rendered) | The new element becomes a new instance; the old one is paused. At worst a measurement restarts, never credits another article. |
| `history.length` doesn't grow on a `pushState` after going back, nor past 50 entries | The history entry key decides (R-10); `history.length` is only the fallback. Known limitation for browsers without the Navigation API. |
| Short `<article>` cards, comments or excerpts on a normal page | Article mode starts only at a URL rewrite (R-4, Decision 9). Harness H2 and manual checks M10, M11. |
| Several probes cost CPU on long sessions | Only the current one gets events; paused ones skip their work; the limit is 20 (R-16). Checked in M1 with the Performance panel. |
| Regressions on single-article pages and SPAs | Manual checks M6 and M7 repeat BAC-49 M1 and M12. |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, Samuel has confirmed the decisions, and both changelogs are written.
