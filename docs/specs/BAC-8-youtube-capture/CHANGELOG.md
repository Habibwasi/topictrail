# BAC-8 – YouTube capture and engagement detection: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-18 — BAC-97: no description when YouTube shows its placeholder

**Who:** Habib.

**Why:** On a video without a description, YouTube keeps the previous video's text in the hidden description box, and that text was saved.

**What changed:** R-12 says the box is not read while `#description-placeholder` is shown. Code and tests: see `docs/specs/BAC-97-wrong-youtube-description/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-18 — BAC-72: description after in-app navigation

**Who:** Habib (with Claude Code).

**Why:** Videos reached by clicking inside YouTube were uploaded without a description, because R-12 only trusted the meta tags when `og:url` named the same video, and YouTube keeps the first page's meta tags.

**What changed:** R-12, decision 3, the `readDescription` plan line and the R-12 validation row now say that the watch page's description box is the fallback, used only when `video-id` and the heading both match the video. Code and tests: see `docs/specs/BAC-72-youtube-description/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-09 — PR #20 review: final playback step, refused and failed saves

**Who:** Habib (with Claude Code).

**Why:** PR #20 review: a pause or the end of the video threw away the last playback step (up to about 0.25 s per pause), which could keep a short video under the 5 s minimum; and a `{ saved: false }` answer left the visit done silently.

**What changed:**
- `WatchTracker` (R-5): the step that ends in a pause or `ended` counts when the tab is visible and no ad shows. Seeks, hidden tabs and ads still add nothing.
- `ContentCaptureScript` (R-10): `{ saved: false }` is logged and not sent again on that visit; a failed send or an answer without `saved` is retried no sooner than `RECHECK_MS` (5 s) later, instead of at every `timeupdate`.
- `requirement.md` R-5 and R-10, `plan.md` and `validation.md` updated, with new tests for each case. Branch also brought up to date with the BAC-32 branch (which now includes main).
- Not yet re-checked in real Chrome.

**Backup:** Git history.

---

## 2026-11-04 — Manual checks M1–M10; live-stream fix

**Who:** Checks run by Habib in real Chrome (`npm run dev`, `npm run mock-api`); fix written by Claude Code at Habib's request.

**Why:** Validation section 3. M7 showed that a live stream reports a finite, growing length (`KXAkTf-sPuA`: 14770 s) and the player had no `ytp-live` class, so it was not recognised as live. It was not captured only because 10 % of 4 h was out of reach; a stream with a short rewind window could have been.

**What changed:**
- Results: M1 passed (`_6IoO8YeYEQ` saved at 77.1 s of 769 s). M2/M8 passed (`nCOF0GPup2A` left at 60 s of the 78.5 s needed: not saved). M3/M4 passed (nothing counted). M5 passed earlier (Shorts saved with `watch?v=` URLs). M6 (pre-roll ad) passed per Habib. M7 **failed** at first (see above); after the fix below it **passed** (Habib, 2026-11-04: the live stream logged as live, nothing saved). M9 passed (`TRACKING_PAUSED`, nothing tracked). M10 passed (`EXCLUDED`, nothing tracked; tracking resumed after the exclusion was removed).
- First fix tried (commits bc15c35, fa9d3ef): treat a growing length as live. The M7 re-check (`m4UaAGFTPVs`) showed the length stays fixed (19311.5 s), so this was removed. Habib compared a live stream and a normal video in the console: only the live one has `ytp-live` on the player's time display (`.ytp-time-display`); the "Live" badge button is in both.
- `youtube/page.ts`: `isLive` also checks `.ytp-time-display.ytp-live` inside the player. Test with the values seen on YouTube. 224 tests pass. The 5 s minimum is unchanged.
- `requirement.md` R-8, `plan.md` step 5, `validation.md` updated.

**Backup:** Git history.

---

## 2026-11-04 — Fix: videos not tracked in Chrome

**Who:** Written by Claude Code at Habib's request, after Habib reported that nothing was tracked.

**Why:** First run in real Chrome captured nothing. Three likely causes found in the code: (1) the content script asked "allowed?" only when the page opened, so turning tracking on afterwards had no effect until the next video; (2) `mainVideo` used a selector list, which returns the first match in page order, so a hover-preview `#movie_player` could be picked instead of the watch player; (3) the background compared the video with the tab's URL as Chrome reports it, which doesn't follow in-page navigation.

**What changed:**
- `contentCaptureScript.ts`: while not allowed, a playing video asks again at most every 5 s (`RECHECK_MS`); optional log callback. `youtube.content.ts` logs to the tab console in development builds only (`[TopicTrail] …`).
- `youtube/page.ts`: `mainVideo` tries selectors in order (watch player in `ytd-watch-flexy` first; active Short first).
- `captureHandler.ts`: no longer compares the video with Chrome's `sender.url`. Habib's test showed `WRONG_TAB` for every video: `sender.url` keeps the address the tab loaded with (e.g. the home page) and doesn't follow YouTube's in-page navigation. The host check (`isYouTubeSender`) stays; `capture-check` only requires a video URL (`NOT_A_VIDEO` otherwise), and the save no longer requires the item to match the sender URL (R-13 is enforced in the content script).
- `captureRules.ts`: `decideCapture` returns why capture is blocked (`SIGNED_OUT`, `NO_CONSENT`, `TRACKING_PAUSED`, `EXCLUDED`); the `capture-check` answer carries it (or `NOT_A_VIDEO`) so the development log names the cause. `isCaptureAllowed` is unchanged for callers.
- `contentCaptureScript.ts`: a rewritten URL of the same video (YouTube drops `&pp=` after opening it) no longer restarts the measurement; development logs show progress every 10 s of counted watching.
- `youtube/page.ts`: `isLive` no longer treats `NaN` (length not loaded yet) as live; only an infinite length or the `ytp-live` class.
- **Manual test (Habib, real Chrome, `npm run dev` with `npm run mock-api`):** videos tracked after the fixes; three videos qualified and were saved (`0EJD5LXYlzI` 6.4 s of 64 s, `HFinV9fwyc8` 5.1 s of 25 s, `G8Z00G-jrn4` 5.9 s of 57 s: the 10 % / 5 s rule, Shorts included). With the mock API offline the popup showed the items waiting and the queue held them with the right title, `watch?v=` URL and ratio 0.10 (`R8qIQbbL_3g`, `lwfFgo2auF8`); back online it was uploaded and the queue emptied. A Shorts preview on the home page was correctly ignored. The full M1–M10 list is still to do.
- Spec: R-3 updated; plan step 5 and validation rows added. Tests: 223 pass; lint, compile, build pass; the production content script has no log calls.

**Backup:** Git history.

---

## 2026-11-03 — Code written (steps 1–6); decisions confirmed

**Who:** Written by Claude Code at Habib's request; Habib confirmed decisions 1–5.

**Why:** Implement the plan.

**What changed:**
- `extension/lib/`: `engagement.ts` (WatchTracker, `isEngaged`, `buildVideoItem`), `urlRules.ts`, `captureRules.ts` (`isCaptureAllowed`), `captureHandler.ts` (background checks and save), `contentCaptureScript.ts`, `youtube/page.ts`. `entrypoints/youtube.content.ts`; `background.ts` routes tab messages to the capture handler only.
- Tests: `engagement`, `captureRules`, `captureHandler`, `contentCaptureScript`, `youtube/page` and the manifest test (219 tests in total pass); lint, compile and build pass. The built manifest keeps `storage`, `identity`, `alarms` and adds one content script for `https://www.youtube.com/*`.
- Found while coding, now in the spec: YouTube keeps the first page's meta tags across in-page navigation, so the description is only used when `og:url` names the same video (R-12). The URL helpers moved to a storage-free `urlRules.ts` after the first build bundled storage code into the content script (unused, but against R-18); an ESLint rule now prevents it. The background stores the ratio it computed, not the sender's (R-14), and tabs can no longer send sign-in or sync messages.
- Class diagram v3: `EngagementDetector` gains `-continuationTimeSec: int`; its note mentions the 5 s gate. BAC-32 `requirement.md` R-21 points to R-17.
- Not yet verified on real YouTube: the Shorts player selector and the `ytp-live` class (M5, M7). Still open: manual checks M1–M10, the PR.

**Backup:** Git history.

---

## 2026-11-03 — Spec first written

**Who:** Written by Claude Code at Habib's request.

**Why:** Spec-driven development: requirements, plan and validation before any code (BAC-8, sprint task 4).

**What changed:** New `requirement.md` (R-1 to R-20, five decisions to confirm), `plan.md` (7 steps) and `validation.md` (automated tests and manual checks M1–M10 on real videos). Builds on BAC-32 (PR #16) and the rules in BAC-7 (PR #12) and BAC-39 (PR #11).

**Backup:** Git history.
