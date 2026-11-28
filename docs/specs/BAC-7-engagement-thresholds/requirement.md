# BAC-7 – "Meaningful consumption" thresholds: requirements

Linear: BAC-7 (assignee Habib). Blocks BAC-8 (YouTube detection proof of concept), BAC-9 (webpage detection proof of concept) and BAC-11 (MVP scope).
Companion files: `plan.md`, `validation.md`, `CHANGELOG.md`.

## 1. Goal

Fix the rule that decides when a video or a web page counts as "consumed", with concrete values, so BAC-8 and BAC-9 can implement and test against it. The extension captures an item only when its rule is met (and the user has consented, tracking is on and the site is not excluded).

## 2. Evidence and what it does not give us

| Source | What we take from it | Gives a number? |
|---|---|---|
| Wu et al. 2018, Zhan et al. 2022, Li et al. 2024 | Raw watch time is confounded by video length, so use a duration-normalised measure (watched seconds ÷ length). | No, only the form of the rule. |
| Li et al. 2024 (ECR) | A 5-second continuation checkpoint shows whether the opening hooked the viewer. | **Yes: 5 s** (set as the default `continuationTimeSec` in BAC-39). |
| Biedermann et al. 2023 | Scroll-position patterns detect disengaged reading (up to about 70% accuracy) better than "page open for X seconds". | No. Needs training data we don't have. |
| Grusky et al. 2017 | Weighting attention by viewport position improves accuracy. | No. Future work (FR-E). |
| Serim and Jacucci 2019 | Framing: the system reacts to input the user did not deliberately give. | No. |

**Honest limit:** the literature does not give the 0.1 watch ratio or any web dwell or scroll value. Those are **proposed engineering defaults**, marked *proposed* below. BAC-8 and BAC-9 test them on real pages and may revise them; a revision bumps the `ruleVersion`, and old events keep the version they were made under.

## 3. Requirements

### Video (YouTube, `metric = WATCH_RATIO`, `ruleVersion = watch-ratio-v1`)

- **R-1** `watchedSeconds` counts only time when the video is playing, the tab is visible and no ad is playing. Seconds skipped by seeking do not count (the no-skip rule); a jump of more than 2 s between two time updates is a seek. The stretch that ends in a pause or the end of the video still counts (it was played), as long as the tab is visible and no ad shows.
- **R-2** `observedValue = min(1, watchedSeconds ÷ videoDurationSeconds)`. Replays add to `watchedSeconds` within one page visit, but the ratio is capped at 1 (the schema keeps the best ratio per item, so a replay never creates a second item).
- **R-3** The video qualifies when `observedValue ≥ engagementThreshold` (user setting, default **0.1** *proposed*, range 0 to 1) **and** `watchedSeconds ≥ min(continuationTimeSec, videoDurationSeconds)` (default **5 s**, from Li et al. 2024). For videos under about 50 s (Shorts) the 5-second checkpoint is the binding condition; for longer videos the ratio is.
- **R-4** One event is recorded when the video first qualifies; `thresholdValue` is the `engagementThreshold` in force at that moment.
- **R-5** Live streams and videos with no finite duration are never captured. A live stream can report a finite, fixed length (found in BAC-8 check M7), so it is recognised from the player, not from the length.

### Web page (`contentType = ARTICLE`, `ruleVersion = web-dwell-scroll-v1`)

- **R-6** `activeDwellSeconds` counts only time when the tab is visible, the window is focused and the user gave input (scroll, mouse move, key or touch) in the last **30 s** *proposed*. A tab left open in the background therefore accumulates nothing.
- **R-7** `scrollDepthRatio` is the deepest point reached divided by the page height (0 to 1). A page that fits in the window counts as 1. *Since BAC-78 (rule `web-dwell-scroll-v2`, 2026-11-25):* on a page with an `<article>` at the window centre, the depth is measured within that article as if it were the page, so each article of an infinite-scroll page has its own depth. Pages without one keep the whole-page depth. Events stored under `web-dwell-scroll-v1` keep the whole-page meaning. Thresholds unchanged.
- **R-8** A page qualifies when `activeDwellSeconds ≥ 30` *proposed* **and** `scrollDepthRatio ≥ 0.25` *proposed*. These values are fixed constants of the rule version, not user settings.
- **R-9** On qualifying, two events are recorded (`DWELL` and `SCROLL_DEPTH`), each with its observed value and threshold.
- **R-10** While active, BAC-9 samples the scroll position about once per second and keeps it only in memory, to test whether a scroll-pattern classifier (Biedermann 2023) can improve on R-8 later. Nothing from this sampling is stored or uploaded.
- **R-11** YouTube watch pages are handled by the video rule, never by the web rule.

### Not in the MVP

| Item | Why not | Where it goes |
|---|---|---|
| FR-A as a trained scroll-pattern classifier | Needs labelled data. R-8 is the simple stand-in; R-10 collects what BAC-9 needs to evaluate it. | Future work |
| FR-D per-category thresholds | Stretch goal. | Backlog |
| FR-E viewport-centre attention weighting | Future version of R-8. | Future work |
| FR-K, FR-M session-level scroll cadence and switching rate | Stretch goals; the literature itself has not solved how to measure compulsive use from passive signals (see BAC-11). | Backlog |
| FR-L behavioural proxy limitation | Documentation, not a build item. | Final report, Discussion chapter |

## 4. Decisions for review

1. **The 5-second checkpoint is a gate (R-3), not only a logged signal.** BAC-7's text calls it "secondary". Making it a gate is what gives it an effect for Shorts, since 10% of a 20 s video is only 2 s.
2. **Web values are proposed, not evidence-based.** 30 s, 25% and the 30 s idle cutoff need Samuel's review (he owns BAC-9) and testing on real pages.
3. **Replay cap and ad exclusion (R-1, R-2).** Confirmed by BAC-8: the player exposes the ad state, and a pre-roll ad does not count (check M6 passed in real Chrome).

## 5. Consistency

Fits the existing design without a schema change: `EngagementMetric` already has `WATCH_RATIO`, `DWELL` and `SCROLL_DEPTH`, and `EngagementEventFields` already has the matching fields and `ruleVersion`. If review changes a value, only this file, `validation.md` and the BAC-8/BAC-9 code change.
