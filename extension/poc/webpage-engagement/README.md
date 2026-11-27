# BAC-9 webpage engagement probe

The probe itself (`engagementProbe.ts`, `browserAdapter.ts` and their tests) moved to `extension/lib/webpage/` for BAC-49, where the article content script uses it. This folder keeps only the manual harness (`harness.ts`) and this description. The harness is not registered as a WXT entrypoint and is not part of the extension build. `browserAdapter.ts` observes trusted input events, page visibility, window focus and scroll geometry for one page. It does not read the URL, title, text or other page content, and it has no storage or network calls. Results exist only in memory and are delivered to the caller.

The default rule is BAC-7's `web-dwell-scroll-v1` (`docs/specs/BAC-7-engagement-thresholds/`): 30 seconds of active dwell, 25% maximum downward scroll depth and a 30-second idle cutoff. BAC-7 marks these values as proposed. Since BAC-78 the production rule is `web-dwell-scroll-v2`: the same values, with depth measured within the `<article>` being read on pages that have one.

**Dwell** starts only after user input. It accrues while the page is visible *and* focused until the idle cutoff, excludes hidden or unfocused time, and resumes when the page is visible and focused again if the last input is still within the idle cutoff. Activity means trusted `pointerdown`, `keydown`, `wheel`, `touchmove`, a 1-second-throttled `pointermove`, and scrolls the user made (BAC-7 R-6).

**Which scrolls count.** Browsers mark every `scroll` event as trusted, including scroll restoration on reload and page scripts calling `scrollTo`, so `isTrusted` does not show that the user scrolled. A scroll counts as the user's only if it starts within 2 s after direct input (`pointerdown`, `keydown`, `wheel`, `touchmove`, or the release of a pointer or touch) or while a pointer is held (scrollbar drag, middle-click autoscroll). Other scrolls, and the position the page had when observation started, update the page geometry but do not count as activity or raise the depth.

**Scroll depth** is the deepest user-scrolled position divided by the largest scrollable range seen, so a later document shrink cannot increase it. The page is re-measured every second, because pages grow after load (images, lazy content) without firing scroll events. A page that fits in the window counts as fully scrolled (BAC-7 R-7), and depth is unknown (`null`) only before the first measurement.

**Scroll trace (BAC-7 R-10).** `observeCurrentPage` returns `{ stop, scrollTrace }`. `scrollTrace()` gives about one position sample per second, at most 600 (about ten minutes), kept only in memory for evaluating a scroll-pattern classifier later.

The deterministic tests use synthetic time and geometry:

```sh
cd extension
npx vitest run lib/webpage
```

No real-article validation has been performed. The required 5–10 article checks remain open before any threshold decision. Besides visible-idle and background-tab cases, they should check that scrollbar dragging, keyboard scrolling and touch momentum are credited, and that reloading a half-read page is not.

## Manual checks on real articles

`harness.ts` runs the adapter on any open page and shows the live snapshot (active dwell, scroll depth, focus, idle, qualified) in an overlay. It is not part of the extension build. Bundle it into one script:

```sh
cd extension
npx --yes esbuild poc/webpage-engagement/harness.ts --bundle --format=iife --target=chrome120 --charset=utf8 --outfile=.output/bac9-probe.js
```

`.output/` is ignored by Git and ESLint. Open an article in Chrome, open DevTools (F12) → Console, paste the contents of `.output/bac9-probe.js` and press Enter (the first time, Chrome asks you to type `allow pasting`). Then click once on the page: while DevTools has focus the page is unfocused and no dwell accrues. Pasting again restarts the run. In the console, `__bac9.stop()` ends it and prints the event log, `__bac9.log` shows the events so far and `__bac9.trace()` the R-10 scroll samples.

| Check | Expected |
|---|---|
| Read normally (wheel, mouse movement) | Qualifies after about 30 s once depth reaches 25 % |
| No input for more than 30 s | `idle` becomes YES and dwell stops |
| Switch tab or application, then return | No dwell while away |
| Scroll halfway, reload, paste again, touch nothing | Depth 0 %, dwell 0, never qualifies |
| Drag the scrollbar | Depth rises (if not, Chrome does not report the scrollbar click as `pointerdown`) |
| Space, Page Down or arrow keys | Depth rises |
| Short page that fits in the window | Depth 100 %; qualifies after 30 s of activity |
| Page that loads more content (images, infinite scroll) | Depth does not jump to 100 % by itself |

Record each article's outcome (article type and length, result, false positive or negative) without its URL or content.
