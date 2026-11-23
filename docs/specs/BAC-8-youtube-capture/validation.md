# BAC-8 – YouTube capture and engagement detection: validation

How to prove each requirement in `requirement.md`. Unit tests cover the rule, the URL checks, the background handler and the page module; manual checks in real Chrome cover what jsdom can't (YouTube itself, ads, tab switching).

## 1. Commands (in `extension/`, same as CI)

```sh
npm run lint
npm run compile
npm test
npm run build
```

All four must pass (R-20).

## 2. Automated tests

### `lib/engagement.test.ts`

| Test | Requirement |
|---|---|
| Continuous play from 0 to 30 s in 0.25 s steps gives 30 watched seconds | R-5 |
| A jump of +60 s (seek forward) adds nothing; steps after it count again | R-5 |
| A jump backwards (seek back) adds nothing; replaying adds again | R-5, R-6 |
| Readings while paused, while hidden, or while an ad shows add nothing | R-5 |
| The step that ends in a pause or the end of the video counts; not after a seek, a hidden tab or an ad | R-5 |
| The first reading after an ad ends adds nothing even if the position jumped | R-5 |
| `ratio` is capped at 1 after watching a 20 s video three times | R-6 |
| 600 s video: 59 s watched → not engaged; 60 s → engaged (threshold 0.1) | R-7 |
| 20 s Short: 2 s watched (ratio 0.1) → not engaged; 5 s → engaged | R-7 |
| 3 s video: 3 s watched → engaged (gate is min(5, duration)) | R-7 |
| Threshold 0 still needs the 5 s gate; `continuationTimeSec` 0 leaves only the ratio | R-7 |
| Duration `Infinity`, `NaN`, 0 or negative → never engaged | R-8 |
| `buildVideoItem` gives the fields of R-10 and passes the `UploadItem` schema check from BAC-32's tests | R-10 |

### `lib/captureRules.test.ts` (also covers `urlRules.ts`)

| Test | Requirement |
|---|---|
| `youtube.com` excluded → `www.youtube.com/watch?v=…` not allowed; `notyoutube.com` still allowed | R-2 |
| Host match ignores case | R-2 |
| `/account/billing` not allowed; `/accounting-basics` allowed; each fixed path segment checked | R-2 |
| Video ID read from `/watch?v=<id>&t=30s`, `/shorts/<id>`; `null` for `/`, `/results`, `/@channel`, bad IDs | R-4 |
| `youtubeWatchUrl(id)` is `https://www.youtube.com/watch?v=<id>` | R-10 |
| `isCaptureAllowed`: false when signed out, no consent, consent without `VIDEO`, paused or excluded; true otherwise | R-1 |

### `lib/captureHandler.test.ts`

| Test | Requirement |
|---|---|
| `capture-check` returns the current threshold and continuation time when allowed, `{ allowed: false }` otherwise; a URL that isn't a video → `NOT_A_VIDEO`; the not-allowed answer names the reason | R-3 |
| A valid `capture-video` is saved once to the active account's queue | R-10, R-14 |
| Not saved when paused, consent withdrawn, signed out or excluded at save time | R-1, R-14 |
| Not saved when the event doesn't meet the rule under the current settings | R-14 |
| Not saved when `platformItemId` doesn't match `sourceUrl`, the title is empty, the event metric is wrong or values are out of range | R-13, R-14 |
| Messages from another extension, or from a tab that isn't `https://www.youtube.com/`, are ignored; a YouTube tab still reporting the home page URL is accepted | R-14 |

### `lib/youtube/page.test.ts` (jsdom fixtures)

| Test | Requirement |
|---|---|
| Title from `(3) My video - YouTube` is `My video`; long titles cut to 1000; empty → `null` | R-11 |
| Description from `meta[name=description]`, cut to 5000; missing, or `og:url` naming another video → `undefined` unless the BAC-72 description-box rule applies (tests listed in BAC-72 `validation.md`) | R-12 |
| `isAdShowing` follows the `ad-showing` class | R-5 |
| `isLive` true for duration `Infinity` or a time display marked `ytp-live` (finite length 19311.5 s, as on YouTube); false for a normal video although every player has the "Live" badge button | R-8 |
| `currentVideoId` for watch and Shorts locations | R-4 |
| `mainVideo` prefers the watch page's player over a hover-preview `#movie_player`, and the active Short over a stale `#shorts-player` | R-4 |

### `lib/contentCaptureScript.test.ts` (fake page)

| Test | Requirement |
|---|---|
| Sends one `capture-video` when the video first qualifies, with the measured watched seconds | R-10 |
| Not allowed → observes nothing; no video on the page → asks nothing | R-3, R-4 |
| Allowed later (tracking switched on after the page opened) → a playing video asks again after 5 s, not sooner, not while paused, and is then captured | R-3 |
| Moving to another video drops the unfinished one; the new one is measured from scratch | R-9 |
| A different video ID seen before the navigation callback ends the session | R-13 |
| Live stream or hidden tab → nothing sent; no title → nothing sent | R-5, R-8, R-11 |
| A 25 s Short qualifies after 5 s | R-7 |
| A 6 s video paused at 5 s, 0.25 s after the last `timeupdate`, qualifies | R-5, R-7 |
| A refused save (`{ saved: false }`) is not sent again on that visit | R-10 |
| A failed send, or no usable answer, is retried only after `RECHECK_MS`, and not again once saved | R-10 |
| Background gone (extension reloaded) → no error | R-18 |

### `manifest.test.ts`

| Test | Requirement |
|---|---|
| Permissions are still exactly `storage`, `identity`, `alarms`; one content script, matching only `https://www.youtube.com/*` | R-17 |

### Review check

| Check | Requirement |
|---|---|
| `git grep` in `entrypoints/youtube.content.ts`: no `fetch`, `storage` or `XMLHttpRequest`; ESLint forbids storage, consent, sync and auth imports in the content script's modules; the built `content-scripts/youtube.js` contains no storage code | R-18 |
| YouTube selectors and class names appear only in `lib/youtube/page.ts` | R-15 |

## 3. Manual checks (real Chrome, `npm run dev`, signed in, consent given for videos, tracking on)

Open the service worker's console to see queued items (or the popup's pending count). In development builds the YouTube tab's console (filter `[TopicTrail]`) shows whether a video is tracked, when it qualifies and the background's answer. Note that a queued item is uploaded about 10 s later when the API is reachable, so the pending count can drop back.

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Watch a 3–10 min video past 10% | One item queued with the right title, `watch?v=` URL and ratio ≈ 0.1 | R-7, R-10, R-11 |
| M2 | Open a video and leave after 5 s | Nothing queued | R-7 |
| M3 | Start a video, switch to another tab for longer than 10% of it, come back briefly | Nothing queued (hidden time doesn't count) | R-5 |
| M4 | Seek straight to 80% and watch 5 s | Nothing queued | R-5 |
| M5 | Watch a Short through once (≥ 5 s) | One item with a `watch?v=` URL | R-4, R-7, R-10 |
| M6 | A video with a pre-roll ad: watch the ad, then the video past 10% | One item; ratio reflects only the video | R-5 |
| M7 | Open a live stream for a minute | Nothing queued | R-8 |
| M8 | Click from one video to another before 10%, then watch the second past 10% | Only the second video queued | R-9 |
| M9 | Pause tracking in the popup, watch a video past 10% | Nothing queued | R-1 |
| M10 | Add `youtube.com` to `excludedSites` (service-worker console) and watch past 10% | Nothing queued | R-1, R-2 |

At least 5–10 real videos in total, as the Linear issue asks; record which videos and the results.

## 4. Definition of done

- [x] Decisions 1–5 in `requirement.md` section 6 confirmed (Habib, 2026-11-03)
- [x] All automated tests in section 2 written and passing
- [x] Manual checks M1–M10 run and recorded in `CHANGELOG.md` (M7 found the live-stream gap; fixed and passed on re-check)
- [x] Class diagram updated (R-19); README updated
- [x] Feature and top-level `CHANGELOG.md` entries written
- [x] CI green on the PR (#20); BAC-8 linked and moved to In Review
