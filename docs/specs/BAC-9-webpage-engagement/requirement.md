# BAC-9 webpage engagement proof of concept

Status: isolated prototype implemented; real-article validation and threshold decisions remain open. This does not authorize collection of real user browsing data.

- R1: Measure elapsed dwell time only while a supported article page is visible, the window is focused and the user is active; stop according to a documented, testable idle rule. A visible tab alone is not proof of reading. Only input the user gave counts as activity: scroll events the browser or page fires by itself (scroll restoration on reload, `scrollTo`) do not.
- R2: Measure scroll progress without retaining page contents or a detailed browsing trace. Handle short, non-scrollable and dynamically changing pages explicitly: the page is re-measured while observed, a page that grows after load is not treated as fully scrolled, and depth only rises through scrolls the user made.
- R3: Apply a versioned and configurable engagement rule. The defaults are those of BAC-7 (`docs/specs/BAC-7-engagement-thresholds/`, merged in PR #12): rule version `web-dwell-scroll-v1`, 30 seconds of active dwell, 25% scroll depth and a 30-second idle cutoff. BAC-7 marks these values as proposed, not evidence-based; this proof of concept tests them.
- R4: Keep the proof of concept isolated from production capture and uploads. Before any integration, enforce current consent, account, pause and site-exclusion checks.
- R5: Test 5–10 real articles of varying lengths, including a visible idle page and a background tab, with synthetic measurements and no collection of third-party participant data. Record limitations and false positives and negatives.
- R6: Document source and results, reproducibility and remaining concerns for the MVP scope decision.
- R7: Sample the scroll position about once per second while the page is observed and keep the samples only in memory (BAC-7 R-10), so a scroll-pattern classifier can be evaluated later. Nothing from this sampling is stored or uploaded.
- R8: The probe reports one snapshot with `activeDwellSeconds`, `scrollDepthRatio` and `qualified`. At integration, a qualifying page becomes the two events BAC-7 R-9 requires (`DWELL` and `SCROLL_DEPTH`), each with its observed value and the rule's threshold.
