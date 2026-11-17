# BAC-9 plan

1. Review BAC-7 thresholds and the existing BAC-8 privacy controls; identify unresolved decisions before integration. **Done:** BAC-7 merged in PR #12; the probe uses its rule version and values.
2. Implement a small, isolated page observer with a testable clock and scroll/visibility signals. Keep observations local and ephemeral. Attribute scrolls to recent direct input, re-measure the page every second and keep the R7 scroll trace in memory. **Done:** `extension/poc/webpage-engagement/`; not registered with WXT or production capture.
3. Test thresholds and edge cases with deterministic fixtures, then perform the 5–10 article checks required by Linear. Record article outcomes without storing browsing histories or page content. **Deterministic checks done (probe and browser adapter); article checks remain open.** The article checks should include scrollbar dragging, keyboard scrolling, touch momentum and a reload of a half-read page.
4. Review the findings and seek agreement on any threshold or production integration changes.
5. At integration: map a qualifying snapshot to the `DWELL` and `SCROLL_DEPTH` events of BAC-7 R-9 (R8), recorded once when the page first qualifies.
