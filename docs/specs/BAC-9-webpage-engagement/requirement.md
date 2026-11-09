# BAC-9 webpage engagement proof of concept

Status: isolated prototype implemented; real-article validation and threshold decisions remain open. This does not authorize collection of real user browsing data.

- R1: Measure elapsed dwell time only while a supported article page is visible and the user is active; stop or reset according to a documented, testable idle rule. A visible tab alone is not proof of reading.
- R2: Measure scroll progress without retaining page contents or a detailed browsing trace. Handle short, non-scrollable and dynamically changing pages explicitly.
- R3: Apply a versioned and configurable engagement rule; BAC-7 PR #12 proposes 30 seconds, 25% scroll and a 30-second idle cutoff. These are provisional engineering values, not established evidence or agreed final thresholds.
- R4: Keep the proof of concept isolated from production capture and uploads. Before any integration, enforce current consent, account, pause and site-exclusion checks.
- R5: Test 5–10 real articles of varying lengths, including a visible idle page and a background tab, with synthetic measurements and no collection of third-party participant data. Record limitations and false positives and negatives.
- R6: Document source and results, reproducibility and remaining concerns for the MVP scope decision.
