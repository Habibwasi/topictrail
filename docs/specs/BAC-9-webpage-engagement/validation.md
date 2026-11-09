# BAC-9 validation

- **Passed in deterministic unit tests:** active visible dwell starts only after direct activity; hidden and idle intervals do not accrue; recent activity resumes after a hidden tab; configurable dwell/scroll boundaries and rule version are applied.
- **Passed in deterministic unit tests:** non-scrollable range stays unknown; depth is bounded; a document shrink by itself cannot increase depth; invalid rule values are rejected.
- **Privacy by construction:** the isolated probe reads only visibility, trusted input, scroll position and viewport/document dimensions. It has no persistence, upload or production-capture integration. No test used personal browsing data.
- **Still required:** manually validate 5–10 varied real articles, including visible-idle and background-tab cases; document outcomes, false positives/negatives and limitations before deciding thresholds.
- **Status:** synthetic behavior verified; real-article validation incomplete. No production integration or capture is authorized by this prototype.
