# BAC-72 plan

1. **Confirm the cause and the selectors in real Chrome (M1, M2 in `validation.md`).** Open a video by URL and check that `og:url` matches it; click through to another video and check that `og:url` still names the first one. On the second video, in the tab's console, read `document.querySelector('ytd-watch-flexy')?.getAttribute('video-id')`, the `ytd-watch-metadata h1` text and the description box element (expected `ytd-watch-metadata #description-inline-expander`, text in `yt-attributed-string` / `#attributed-snippet-text`). Record the selectors that work. If they differ from the expected ones, update R-2 and R-4 before coding. **Done 2026-11-18** (Habib): after clicking a recommended video, `og:url` still named the first video (`pgv4zlWtagg`), `ytd-watch-flexy[video-id]` named the current one (`696XsU9m628`), the heading equalled the cleaned title, `#expanded yt-attributed-string` was empty and the text was in `#attributed-snippet-text`. On a Short there is no `ytd-watch-flexy` video ID and no heading.
2. **`page.ts`:** keep `readDescription(videoId, doc)` as the only entry point and keep its signature, so `ContentCaptureScript` and the content script stay unchanged.
   - `metaDescription(videoId, doc)`: today's code (R-1).
   - `pageDescription(videoId, doc)`: returns the box text only when `ytd-watch-flexy[video-id]` equals `videoId` and the `ytd-watch-metadata h1` text equals the cleaned `document.title` (not the bare "YouTube"); otherwise `undefined` (R-2). Reads only the description text node, collapses whitespace, cuts to 5000 (R-4).
   - `readDescription` returns `metaDescription(...) ?? pageDescription(...)` (R-3).
3. **Tests (`page.test.ts`):** fixtures for direct load, in-app navigation, a half-redrawn page (new `video-id`, old heading and box), a mismatched `video-id`, Shorts, the "…more" button and views line left out, and the 5000 cut. See `validation.md` section 2.
4. **Spec updates:** BAC-8 R-12, plan step for `readDescription`, validation row for R-12 and decision 3 (R-6). BAC-8 `CHANGELOG.md` and this folder's `CHANGELOG.md`, top-level `CHANGELOG.md`.
5. **Manual checks M1–M5** in real Chrome with `npm run dev` and `npm run mock-api`; record results in this folder's `CHANGELOG.md`.
6. Lint, compile, test, build; PR into `main` linked to BAC-72.

| Risk | Handling |
|---|---|
| YouTube renames the description box | Selectors only in `page.ts`; a miss gives no description (safe), and M2 shows it quickly. |
| The page is half redrawn | If `video-id` updates first, the heading still shows the old title and the check fails; if the heading updates first, `video-id` still names the old video. The box is used only when both name the current video. |
| The heading and box redraw at different times | Both are part of `ytd-watch-metadata` and are drawn from the same data; M4 checks several in-app navigations in a row. |
| The box holds only a collapsed snippet | Read the full text node, not the visible lines; checked in M2 with a long description. |
