# BAC-9 plan

1. Review BAC-7 thresholds and the existing BAC-8 privacy controls; identify unresolved decisions before integration.
2. Implement a small, isolated page observer with a testable clock and scroll/visibility signals. Keep observations local and ephemeral. **Done:** `extension/poc/webpage-engagement/`; not registered with WXT or production capture.
3. Test thresholds and edge cases with deterministic fixtures, then perform the 5–10 article checks required by Linear. Record article outcomes without storing browsing histories or page content. **Deterministic checks done; article checks remain open.**
4. Review the findings and seek agreement on any threshold or production integration changes.
