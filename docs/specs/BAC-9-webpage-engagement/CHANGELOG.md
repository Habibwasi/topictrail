# BAC-9 changelog

Newest entries at the top.

## 2026-11-11 — Manual test harness for the real-article checks

**Who:** Habib (with Claude Code), on Samuel's PR #31.

**Why:** R5 needs 5–10 checks on real articles, and the probe is not part of the extension build, so there was no way to watch it on a live page.

**What changed:** `extension/poc/webpage-engagement/harness.ts` runs `observeCurrentPage` on the open page and shows the live snapshot in an overlay; it is bundled with esbuild into `.output/` (ignored by Git and ESLint) and pasted into the DevTools console. The PoC README has the steps and a table of checks with expected results; `validation.md` R5 points to it.

**Backup:** Git history.

## 2026-11-11 — Scroll attribution, re-measurement, R-10 trace, BAC-7 rule version

**Who:** Habib (with Claude Code), on Samuel's PR #31.

**Why:** PR #31 review. Browsers mark every `scroll` event as trusted, including scroll restoration on reload and page scripts calling `scrollTo`, so a reload with no input gave 0.45 depth and 30 s of dwell and the page qualified. The page height was measured only at start and on scroll, so a long page measured before it finished loading stayed at depth 1 (R-7) and qualified after 30 s of mouse movement without scrolling. BAC-7 (#12, merged 2026-11-10) names the rule `web-dwell-scroll-v1` and asks BAC-9 for ~1/s in-memory scroll sampling (R-10).

**What changed:**
- `browserAdapter.ts`: a scroll is the user's only within 2 s after direct input (`pointerdown`, `keydown`, `wheel`, `touchmove`) or while a pointer is held; only then does it count as activity and raise depth. Other scrolls and the starting position are recorded as geometry only. Geometry is re-measured every second. Returns `{ stop, scrollTrace }`.
- `engagementProbe.ts`: new `recordGeometry` (updates height and position, never depth) and `scrollTrace()` (one sample per ~second, at most 600, in memory only); depth is `0` rather than `null` once a scrollable page has been measured; rule version `web-dwell-scroll-v1`.
- New `browserAdapter.test.ts` (9 tests; the restoration, starting-position, attribution, late-growth and R-10 tests fail on the previous adapter) and one more probe test.
- `requirement.md`: BAC-7 referenced as merged; R7 added for the R-10 trace and R8 for the R-9 event mapping. `plan.md` and `validation.md` updated to match.

**Backup:** Git history.

## 2026-11-11 — Review fixes: activity signals, focus gating, R-7 scroll depth

**Who:** Samuel (with T3/Devin).

**Why:** PR #31 review against BAC-7: R-6 counts scroll, mouse move, key and touch as activity and requires the window to be focused; R-7 counts a window-fitting page as scrolled. The shrink-then-scroll edge could also inflate depth to 1.

**What changed:** `browserAdapter.ts` counts trusted scroll and a throttled pointermove (1 s) as activity and gates dwell on `visibilityState === 'visible'` *and* `hasFocus()`. `engagementProbe.ts` measures depth against the largest scrollable range seen, reports `1` for a page that fits in the window and keeps `null` only when no scroll measurement has run. Tests updated.

**Backup:** Git history.

## 2026-11-09 — Isolated engagement probe

**Who:** Samuel.

**Why:** Provide a testable implementation for the provisional webpage engagement rule without enabling real capture.

**What changed:** Added a standalone in-memory observer and deterministic tests for visible-active dwell, idle cutoff, Page Visibility, bounded downward scroll depth and configurable provisional thresholds. The observer is not connected to production capture, persistence or upload. Real-article validation remains open.

**Backup:** Git history.

## 2026-11-09 — Proof-of-concept proposal

**Who:** Samuel.

**Why:** Prepare the webpage proof of concept while its engagement thresholds were under review.

**What changed:** Drafted a scoped, privacy-preserving proof-of-concept proposal (`requirement.md`, `plan.md`, `validation.md`) and identified BAC-7 as a threshold dependency.

**Backup:** Git history.
