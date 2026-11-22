# BAC-9 validation

Run in `extension/`: `npx vitest run poc/webpage-engagement`.

| Requirement | How it is proven | Status |
|---|---|---|
| R1 dwell | Probe tests: dwell starts only after activity, hidden and idle intervals do not accrue, recent activity resumes after a hidden tab. Adapter tests: no dwell while unfocused or hidden; untrusted events ignored; `pointermove` throttled to one activity per second; a browser-made scroll (scroll restoration) gives no dwell. | Passed (synthetic) |
| R2 scroll depth | Probe tests: depth is bounded, a document shrink cannot raise it, geometry-only measurements never raise it. Adapter tests: the starting position and scrolls without recent input give depth 0; scrolls within 2 s of direct input or while a pointer is held count; a page that grows after load is re-measured and no longer counts as fully scrolled; a page that still fits in the window counts as 1 (BAC-7 R-7). | Passed (synthetic) |
| R3 rule | Probe tests: configurable dwell/scroll boundaries and rule version are applied; invalid values are rejected; the default rule version is `web-dwell-scroll-v1`. | Passed (synthetic) |
| R4 isolation | Review: the probe reads only visibility, focus, trusted input, scroll position and viewport/document height. No URL, text, storage, network or WXT entrypoint. Adapter test: `stop` removes every listener and the timer. | Passed (review + test) |
| R5 real articles | Manual check of 5–10 varied articles with the overlay harness (`extension/poc/webpage-engagement/harness.ts`; steps and expected results in that folder's README), including visible-idle, background-tab, reload of a half-read page, scrollbar drag, keyboard scrolling and touch momentum. Record false positives and negatives. | **Open** |
| R6 report | Results, limitations and threshold recommendation written up after R5. | **Open** |
| R7 scroll trace | Probe and adapter tests: at most one sample per ~second, positions between 0 and 1, kept in memory only. | Passed (synthetic) |
| R8 event mapping | Checked at integration. | **Open** (integration) |

No test used personal browsing data. Synthetic behaviour is verified; real-article validation is incomplete, and no production integration or capture is authorized by this prototype.
