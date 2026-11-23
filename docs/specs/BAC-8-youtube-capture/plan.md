# BAC-8 – YouTube capture and engagement detection: plan

Requirements: `requirement.md` (R-1 … R-20). Proof: `validation.md`.
Estimate: 10 h. Branch `habib/bac-8-youtube-capture`, started from `habib/bac-32-code` because it uses BAC-32's queue, consent and settings. The pull request targets `habib/bac-32-code` until PR #16 is merged, then `main`.
Each step ends with `npm run lint && npm run compile && npm test` green in `extension/`.

## 1. Target layout

```
extension/
  lib/
    engagement.ts             # EngagementDetector: WatchTracker (R-5, R-6), isEngaged (R-7), buildVideoItem (R-10)
    urlRules.ts               # pure: isUrlAllowed (R-2), youtubeVideoId, youtubeWatchUrl (R-4, R-10)
    captureRules.ts           # isCaptureAllowed (R-1); uses storage, so background only
    captureHandler.ts         # background side: answers 'capture-check', validates and saves 'capture-video' (R-3, R-14)
    contentCaptureScript.ts   # ContentCaptureScript logic, with the page passed in so it is unit-tested
    youtube/
      page.ts                 # the only code that knows YouTube's page (R-15)
  entrypoints/
    youtube.content.ts        # ContentCaptureScript: wires page.ts to WatchTracker, sends messages
    background.ts             # registers captureHandler
  lib/messages.ts             # new message types
  wxt.config.ts               # content script entry is picked up by WXT; manifest test updated
```

## 2. Steps

### Step 1 – Rule, test first (2 h)
`engagement.ts`:
- `WatchTracker` takes readings `{ position, playing, visible, adShowing }` and keeps `watchedSeconds`. A reading only adds `position - lastPosition` when the previous reading was playing, visible and ad-free, the current one is visible and ad-free (playing, or just paused or ended), and the step is between 0 and 2 s (R-5). When an ad ends, the next reading only sets `lastPosition` (the jump from the ad's clock is not counted).
- `ratio(watched, duration)` = min(1, watched ÷ duration) (R-6).
- `isEngaged(watched, duration, { threshold, continuationTimeSec })` (R-7); false for non-finite or non-positive duration (R-8).
- `buildVideoItem(...)`: the `CaptureFields` from R-10.

### Step 2 – URL rules, test first (1 h)
`urlRules.ts` (no storage, so the content script can import it without pulling storage into its bundle): `isUrlAllowed(url, excludedSites)` (R-2, case-insensitive host, subdomains, the fixed path list); `youtubeVideoId(url)` for `/watch?v=` and `/shorts/<id>` (11-character IDs); `youtubeWatchUrl(id)`. `captureRules.ts`: `isCaptureAllowed(url)` combines the active account, `ConsentManager.isAllowed('VIDEO')`, `trackingPaused` and `isUrlAllowed` (R-1).

### Step 3 – Background handler, test first (1.5 h)
`captureHandler.ts`:
- `capture-check { url }` → `{ allowed: false }` or `{ allowed: true, threshold, continuationTimeSec }` (R-3).
- `capture-video { item }` → re-runs `isCaptureAllowed(item.sourceUrl)`, checks the shape (one `WATCH_RATIO` event, numbers in range, `platformItemId` matches the URL, title 1–1000 characters) and `isEngaged` with the **current** settings, then `ExtensionStorage.savePending` (R-14). Returns `{ saved: boolean }`.
- `background.ts`: the existing `onMessage` listener already rejects other senders (`sender.id`); content-script messages also need `sender.tab` and a `https://www.youtube.com/` sender URL.

### Step 4 – YouTube page module (2 h)
`youtube/page.ts` (R-15), tested in jsdom with small HTML fixtures:
- `currentVideoId()` from `location` (watch and Shorts).
- `mainVideo()`: the `<video>` inside `#movie_player` (watch) or the active Shorts player.
- `isAdShowing()`: `#movie_player` has class `ad-showing`.
- `isLive()`: duration infinite, or the player's time display is marked `ytp-live` (R-8; the live stream's length is finite).
- `readTitle()`: `document.title` cleaned (R-11), falling back to the watch page's heading.
- `readDescription(videoId)`: `meta[name="description"]`, only when `og:url` names the same video (R-12). *Since BAC-72:* otherwise the watch page's description box, when `video-id` and the heading both match (see `docs/specs/BAC-72-youtube-description/`).
- `onNavigate(cb)`: YouTube's `yt-navigate-finish` event plus a `popstate` fallback.

### Step 5 – Content script (1.5 h)
`entrypoints/youtube.content.ts` (`matches: ['https://www.youtube.com/*']`, `runAt: 'document_idle'`):
1. On start and on each navigation: stop the old tracker (R-9); if the URL is a watch or Shorts page, send `capture-check`; if allowed, start a new `WatchTracker` for that video ID. If not allowed, ask again on player events while the video plays, at most every 5 s (R-3). Development builds log each decision to the tab's console (`[TopicTrail]`).
2. Feed the tracker a reading on each `timeupdate`, `play`, `pause`, `seeking`, `visibilitychange` and ad-state change.
3. When `isEngaged` first turns true: check the video ID is unchanged (R-13), build the item and send `capture-video` once (R-10). After that, stop observing this video. Answers: `saved` → done; `stale` → drop the session and ask again (count from zero); `{ saved: false }` → refused, done for this visit; a rejected send or no usable answer → try again at a player event at least `RECHECK_MS` (5 s) later.
4. No `fetch`, no storage (R-18). The logic lives in `lib/contentCaptureScript.ts` with the page passed in; an ESLint rule keeps storage, consent, sync and auth modules out of the content script's imports.

### Step 6 – Manifest, diagram, docs (1 h)
- `manifest.test.ts`: exactly one content script, matches only `https://www.youtube.com/*`; permissions unchanged (R-17).
- Class diagram v3: add `-continuationTimeSec: int` to `EngagementDetector` (R-19); changelog entries.
- `extension/README.md`: what is captured from YouTube and how to try it.

### Step 7 – Manual checks in Chrome (1 h)
Run `validation.md` section 3 (M1–M10) on real videos; record the results in the feature `CHANGELOG.md`. If YouTube's page doesn't behave as `page.ts` assumes, fix it there only.

## 3. Risks

| Risk | Handling |
|---|---|
| YouTube changes its page | Everything YouTube-specific is in `page.ts` (R-15); M-checks show breakage quickly. |
| Ads change `video.duration` and `currentTime` | Readings during ads add nothing and the first reading after an ad only resets the position (Step 1). |
| `timeupdate` stops firing in background tabs | Background time doesn't count anyway (R-5); a `visibilitychange` reading closes the interval. |
| The content script outlives a signed-out or paused state | The background re-checks at save time (R-1, R-14). |
| Host permission warning on install ("read and change your data on www.youtube.com") | Expected for capture; the privacy notice (BAC-30) must mention it. |
| PR #16 changes during review | Rebase this branch onto it; the overlap is `background.ts`, `messages.ts` and `manifest.test.ts`. |

## 4. Done means

All requirements in `requirement.md` pass the checks in `validation.md`, CI is green on the PR, and the documents are consistent.
