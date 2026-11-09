# BAC-7 – validation

This issue produces a spec, so it is validated in two steps: review of the spec now, and the tests and calibration in BAC-8 and BAC-9.

## Review checks (this PR)

| Check | Proves |
|---|---|
| Every requirement has a value and a source, or is marked *proposed* | Section 2 and R-1 to R-11 |
| Values match the schema: `ruleVersion` strings fit 50 characters, `scrollDepthRatio` is 0 to 1, `continuationTimeSec` default is 5 | Consistency with `openapi.yaml` |
| Samuel has confirmed the web values and the gate decision | Section 4 |

## Tests to write in BAC-8 and BAC-9 (pure rule functions)

| Case | Requirement |
|---|---|
| 60 s video, 5 s watched: ratio 0.083, not qualified; 6 s watched: qualified | R-3 |
| 20 s Short, 3 s watched (ratio 0.15 but under 5 s): not qualified; 5 s: qualified | R-3 |
| 3 s video watched fully: qualified (checkpoint is min(5, duration)) | R-3 |
| Seek from 0:10 to 0:50: the 40 s jump adds nothing | R-1 |
| Tab hidden or ad playing: time does not count | R-1 |
| Paused 0.2 s after the last time update: that 0.2 s counts; time while paused does not | R-1 |
| Watched 150 s of a 100 s video: `observedValue` is 1 | R-2 |
| Threshold set to 0.5 in settings: event `thresholdValue` is 0.5 | R-4 |
| Live stream, including one that reports a finite length: never qualifies | R-5 |
| Page open 10 minutes in a background tab: `activeDwellSeconds` is 0 | R-6 |
| No input for 31 s: dwell stops counting until the next input | R-6 |
| Page shorter than the window: depth 1 | R-7 |
| 29 s dwell with depth 0.9: not qualified; 30 s with depth 0.24: not qualified; 30 s with depth 0.25: qualified | R-8 |
| Qualifying page produces one `DWELL` and one `SCROLL_DEPTH` event | R-9 |
| Scroll samples are not written to storage or sent | R-10 |
| YouTube watch URL is handled only as video | R-11 |

## Manual calibration (BAC-8 and BAC-9)

| Step | Pass if |
|---|---|
| Read 10 real articles of different lengths and skim 10 others | Most reads qualify and most skims do not; list the misses |
| Leave 5 articles open in background tabs for 10 minutes | None qualify |
| Watch 10 Shorts and 10 longer videos, open 10 more and leave after 2 s | Watched ones qualify; quick leaves do not |

Record the miss rates in the BAC-8/BAC-9 changelog. A miss rate the team considers too high triggers a value change and a new `ruleVersion`.
