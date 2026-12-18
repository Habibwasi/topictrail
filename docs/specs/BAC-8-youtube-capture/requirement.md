# BAC-8 – YouTube capture and engagement detection: requirements

Linear: BAC-8 (sprint task 4, 10 h, assignee Habib). Blocks BAC-34 (end-of-sprint demo).
Builds on: BAC-32 (sign-in, per-account queue, sync; branch `habib/bac-32-code`, PR #16) and the rules in BAC-7 (PR #12) and BAC-39 (PR #11).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

When the user watches a YouTube video long enough, the extension puts it in the upload queue without the user doing anything: its title, URL, video ID and one `WATCH_RATIO` engagement event. Nothing is captured without consent, while tracking is paused, on an excluded site, or before the video meets the BAC-7 rule.

The Linear issue started as a throwaway proof of concept. The sprint plan made it the real capture code; the proof-of-concept question (can MV3 observe this reliably without depending on YouTube's internal player API?) is answered by the manual checks in `validation.md`.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-8 | Title, URL and playback time from the page; keep the item when the watch ratio is at least 0.1; respect excluded sites and pause; unit tests for the ratio; YouTube page reading in one small module; test 5–10 real videos, including ones that must **not** count. |
| BAC-7 `requirement.md` R-1 to R-5 (PR #12) | `watchedSeconds` counts only playing, visible, ad-free time; a jump over 2 s is a seek and doesn't count; ratio = min(1, watched ÷ duration); qualifies when ratio ≥ `engagementThreshold` **and** watched ≥ min(`continuationTimeSec`, duration); one event at first qualification; live streams never captured. `ruleVersion = watch-ratio-v1`. |
| BAC-39 / `openapi.yaml` | `UploadItem` fields; YouTube URLs sent as `https://www.youtube.com/watch?v=<id>`; `platformItemId` required for `YOUTUBE`; `description` is optional (max 5000); `excludedSites` matches a host and its subdomains; paths starting `admin`, `login`, `account`, … are never captured. |
| Class diagram v3 / CRC cards | `ContentCaptureScript` (`isCaptureAllowed(url)`, `observePlayback()`, `extractContent()`, `sendSignal(...)`) and `EngagementDetector` (`threshold`, `onSignal(...)`, `isEngaged(secondsWatched, length)`). |
| BAC-32 code | `ExtensionStorage.savePending` (per signed-in account), `ConsentManager.isAllowed`, settings with `engagementThreshold`, `continuationTimeSec`, `excludedSites`, `trackingPaused`. Storage writes from a content script must go through the background (`extensionStorage.ts`). |

## 3. In scope

- A content script on `https://www.youtube.com/*` that follows YouTube's in-page navigation and observes the main video.
- One small module that reads YouTube's page (video element, video ID, title, description, ad and live state).
- The watch-ratio rule as plain, unit-tested TypeScript.
- A background handler that re-checks everything and saves the item to the signed-in account's queue.
- Manifest change for the content script; class-diagram update.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Web pages (dwell and scroll) | BAC-9 |
| YouTube on `m.youtube.com`, `music.youtube.com`, or videos embedded on other sites | Later, if needed |
| Capturing transcripts or page text | Never (BAC-39: only title and description) |
| Editing `excludedSites` in the popup | Privacy settings issue (later) |
| Uploading | Already done by BAC-32's sync |

## 5. Requirements

### When to capture

- **R-1** Capture only happens when all of these hold at the moment the item is saved: a user is signed in, consent is active and allows `VIDEO`, tracking is not paused, and the URL is allowed (R-2). This check (`isCaptureAllowed`) runs in the background, not only in the content script.
- **R-2** A URL is not allowed when its host equals an entry of `excludedSites` or is a subdomain of one, or when its first path segment is `admin`, `wp-admin`, `login`, `signin`, `account`, `checkout` or `settings`.
- **R-3** Before observing a video, the content script asks the background whether capture is allowed and gets `engagementThreshold` and `continuationTimeSec`. If it is not allowed, it observes nothing for that video; while that video plays it asks again at most every 5 s, so turning tracking on or consenting after the page opened takes effect without a reload. The background does not compare the asked-about URL with Chrome's `sender.url`: that stays at the address the tab loaded with and doesn't follow YouTube's in-page navigation (home page → video).
- **R-4** Watch pages (`/watch?v=<id>`) and Shorts (`/shorts/<id>`) are observed. Other YouTube pages (home, search, channel, embedded previews on hover) are not.

### Measuring (BAC-7 R-1 to R-5)

- **R-5** `watchedSeconds` grows only while the video plays, the tab is visible (`document.visibilityState === 'visible'`) and no ad is showing. Each step is the difference between two readings of the playback position; a step below 0 or above 2 s is a seek and adds nothing. The step that ends in a pause or the end of the video counts too, as long as the tab is still visible and no ad shows, so the last moments before a pause are not lost.
- **R-6** `observedValue = min(1, watchedSeconds ÷ durationSeconds)`. Replays within one visit keep adding to `watchedSeconds`; the ratio stays capped at 1.
- **R-7** The video qualifies when `observedValue ≥ engagementThreshold` **and** `watchedSeconds ≥ min(continuationTimeSec, durationSeconds)`.
- **R-8** Live streams, and videos whose duration is not a finite number above 0, are never captured. YouTube gives a live stream a finite, fixed length (the part that can be rewound), so the length can't tell; a video counts as live when its length is infinite or the player's time display is marked `ytp-live` (the "Live" badge button is in every player, so it is not used). Found in manual check M7.
- **R-9** When the user moves to another video (YouTube changes the page without reloading), the measurement starts again for the new video; an earlier video that had not qualified is dropped.

### What is captured

- **R-10** Each video is captured at most once per visit, when it first qualifies. The item has `platform = YOUTUBE`, `platformItemId = <video id>`, `sourceUrl = https://www.youtube.com/watch?v=<id>` (Shorts too), `contentType = VIDEO`, `title`, optional `description`, `capturedAt`, and one event: `metric = WATCH_RATIO`, `observedValue`, `thresholdValue = engagementThreshold`, `ruleVersion = watch-ratio-v1`, `watchedSeconds`, `videoDurationSeconds`, `occurredAt`. If the background refuses the item (`{ saved: false }`), it is not sent again on that visit. If the send fails or gets no usable answer, it is tried again no sooner than 5 s later.
- **R-11** `title` is the video title without YouTube's suffix (" - YouTube") or notification count ("(3) "), trimmed and cut to 1000 characters. If no title can be read, nothing is captured.
- **R-12** `description` is the page's meta description, if any, cut to 5000 characters, and only when the page's `og:url` names the same video (YouTube keeps the first page's meta tags when it moves to another video without reloading). *Since BAC-72:* when the meta tags belong to another video, the watch page's own description box is used instead, but only when `ytd-watch-flexy[video-id]` names the video and the heading equals the page title; otherwise no description. *Since BAC-97:* also no description when YouTube shows its "no description" placeholder, because the hidden box then keeps the previous video's text. Another video's description is never sent. No transcript, comments or other page text is read.
- **R-13** The video ID in the item is the ID of the video that was measured; if the page shows a different video by the time the item is built, nothing is captured.
- **R-14** The background re-checks R-1, R-6 to R-8 and the item's shape before saving, and stores the ratio and threshold it computed itself; a message that fails any check is ignored. Only messages from this extension's own content script in a `https://www.youtube.com/` tab are accepted (the tab's reported URL is used only for that host check, see R-3), and tabs may only send capture messages (sign-in, sign-out and sync stay popup-only).

### Code and permissions

- **R-15** All code that knows YouTube's page structure (element selectors, class names, events, URL patterns) lives in one module, `lib/youtube/page.ts`.
- **R-16** The rule (R-5 to R-7) is plain TypeScript with no DOM or browser API, so it is unit-tested with recorded playback readings.
- **R-17** The manifest gains one content script matching only `https://www.youtube.com/*`. No `tabs`, `activeTab`, `scripting` or other new permissions. This replaces BAC-32 R-21's "no content scripts".
- **R-18** The content script sends nothing anywhere except to the extension's own background, and stores nothing. Its code does not include the storage, consent, sync or auth modules (ESLint rule).
- **R-19** Names follow the class diagram: `ContentCaptureScript` (content script) and `EngagementDetector` (rule and background check). The diagram gains `EngagementDetector.continuationTimeSec` (R-7), in the same pull request as the code, with a changelog entry.
- **R-20** `npm run lint`, `compile`, `test` and `build` pass (CI).

## 6. Decisions to confirm

1. **Only `www.youtube.com`.** Mobile web, YouTube Music and embeds on other sites are left out (section 4).
2. **Shorts are captured** like other videos, with their `watch?v=` URL. A Short loops, so replays reach the ratio quickly, but the 5-second gate still applies (BAC-7 decision 1).
3. **Meta description is captured** (R-12). It is YouTube's shortened video description. Alternative: no description for videos. *Since BAC-72, the watch page's description box is the fallback after in-app navigation.*
4. **Signed out means no capture.** Items belong to an account's queue (BAC-32), so while no one is signed in nothing is captured or kept.
5. **The background decides.** The content script measures; the background re-checks consent, pause, exclusion and the rule before saving (R-14), so a tampered or stale content script can't add items on its own.
