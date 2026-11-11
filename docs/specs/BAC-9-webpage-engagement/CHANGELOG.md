# BAC-9 changelog

## 2026-11-09 — Isolated engagement probe

**Who:** Samuel.

**Why:** Provide a testable implementation for the provisional webpage engagement rule without enabling real capture.

**What changed:** Added a standalone in-memory observer and deterministic tests for visible-active dwell, idle cutoff, Page Visibility, bounded downward scroll depth and configurable provisional thresholds. The observer is not connected to production capture, persistence or upload. Real-article validation remains open.

**Backup:** Git history.

## 2026-11-11 — Review fixes: activity signals, focus gating, R-7 scroll depth

**Who:** Samuel (with T3/Devin).

**Why:** PR #31 review against BAC-7: R-6 counts scroll, mouse move, key and touch as activity and requires the window to be focused; R-7 counts a window-fitting page as scrolled. The shrink-then-scroll edge could also inflate depth to 1.

**What changed:** `browserAdapter.ts` counts trusted scroll and a throttled pointermove (1 s) as activity and gates dwell on `visibilityState === 'visible'` *and* `hasFocus()`. `engagementProbe.ts` measures depth against the largest scrollable range seen, reports `1` for a page that fits in the window and keeps `null` only when no scroll measurement has run. Tests updated.

**Backup:** Git history.

## 2026-11-09 — Proof-of-concept proposal

Samuel: drafted a scoped, privacy-preserving proof-of-concept proposal and identified BAC-7 as a threshold dependency. Previous versions are in Git history.
