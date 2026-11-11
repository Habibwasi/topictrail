# BAC-9 webpage engagement probe

This is an isolated TypeScript proof of concept. It is not registered as a WXT entrypoint and is not part of the extension build. `browserAdapter.ts` observes trusted input events, page visibility, window focus and scroll geometry for one page. It does not read the URL, title, text or other page content, and it has no storage or network calls. Results exist only in memory and are delivered to the caller.

The default rule is BAC-7's `web-dwell-scroll-v1` (`docs/specs/BAC-7-engagement-thresholds/`): 30 seconds of active dwell, 25% maximum downward scroll depth and a 30-second idle cutoff. BAC-7 marks these values as proposed.

**Dwell** starts only after user input. It accrues while the page is visible *and* focused until the idle cutoff, excludes hidden or unfocused time, and resumes when the page is visible and focused again if the last input is still within the idle cutoff. Activity means trusted `pointerdown`, `keydown`, `wheel`, `touchmove`, a 1-second-throttled `pointermove`, and scrolls the user made (BAC-7 R-6).

**Which scrolls count.** Browsers mark every `scroll` event as trusted, including scroll restoration on reload and page scripts calling `scrollTo`, so `isTrusted` does not show that the user scrolled. A scroll counts as the user's only if it starts within 2 s after direct input (`pointerdown`, `keydown`, `wheel`, `touchmove`, or the release of a pointer or touch) or while a pointer is held (scrollbar drag, middle-click autoscroll). Other scrolls, and the position the page had when observation started, update the page geometry but do not count as activity or raise the depth.

**Scroll depth** is the deepest user-scrolled position divided by the largest scrollable range seen, so a later document shrink cannot increase it. The page is re-measured every second, because pages grow after load (images, lazy content) without firing scroll events. A page that fits in the window counts as fully scrolled (BAC-7 R-7), and depth is unknown (`null`) only before the first measurement.

**Scroll trace (BAC-7 R-10).** `observeCurrentPage` returns `{ stop, scrollTrace }`. `scrollTrace()` gives about one position sample per second, at most 600 (about ten minutes), kept only in memory for evaluating a scroll-pattern classifier later.

The deterministic tests use synthetic time and geometry:

```sh
cd extension
npx vitest run poc/webpage-engagement
```

No real-article validation has been performed. The required 5–10 article checks remain open before any threshold decision or production integration. Besides visible-idle and background-tab cases, they should check that scrollbar dragging, keyboard scrolling and touch momentum are credited, and that reloading a half-read page is not.
