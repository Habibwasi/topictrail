# BAC-72 – YouTube captures often have no description

Status: implemented; manual checks M1–M5 passed (2026-11-18). Known limitation: after in-app navigation the description can be only the start of the full text (see `CHANGELOG.md`).

## 1. Problem

During the BAC-45 manual checks on 2026-11-16, a watched video was uploaded with a title but no description, so the server made only a title chunk for it. Search, topics and summaries then have much less text to work with.

`readDescription` in `extension/lib/youtube/page.ts` reads `meta[name="description"]` only when `og:url` names the same video (BAC-8 R-12). YouTube moves between videos without reloading and keeps the first page's meta tags. So a video reached by clicking inside YouTube (home, recommendations, search, autoplay) gets no description. The guard is right, since it stops the wrong video's description from being sent, but it leaves most videos without one.

## 2. Context

| Source | What it fixes for this issue |
|---|---|
| BAC-8 R-12 | Description is optional, cut to 5000 characters, never another video's. No transcript, comments or other page text. |
| BAC-8 R-15 | All YouTube page knowledge stays in `lib/youtube/page.ts`. |
| BAC-8 R-18 | The content script only messages the background; no network, no storage. |
| BAC-39 / `openapi.yaml` | `UploadItem.description` is optional, max 5000. |

## 3. Scope

In: where the description of a watch-page video comes from, and the guard that keeps it to the right video.

Out: Shorts reached by in-app navigation (the Shorts player shows no description; they keep the meta-tag rule and may have none). Transcripts, comments, chapters and the views/date line. Server changes.

## 4. Requirements

- **R-1** On direct load (the page was opened by URL or reloaded), the description is read as today: the meta description, when `og:url` names the current video.
- **R-2** When the meta tags belong to another video and the page is a `/watch` page, the description is read from the watch page's own description box (`ytd-watch-metadata #description-inline-expander`: the text of `#expanded yt-attributed-string` once "…more" was clicked, otherwise `#attributed-snippet-text`; seen on YouTube 2026-11-18), but only when the page shows that it belongs to the current video: the watch page's `video-id` names the current video **and** the heading in `ytd-watch-metadata` equals the cleaned page title (BAC-8 R-11). Both are needed because YouTube can update the `video-id` before it redraws the description box. *Since BAC-97:* the box is not read when YouTube shows `#description-placeholder` (the video has no description), because the hidden box then keeps the previous video's text.
- **R-3** If neither R-1 nor R-2 applies, no description is sent (as today). Another video's description is never sent (BAC-8 R-12 unchanged in intent).
- **R-4** The description box text is trimmed, whitespace runs inside lines collapsed, and cut to 5000 characters. Only the description text is read: not the views/date line, the "…more"/"Show less" buttons, comments or transcript.
- **R-5** All new selectors and attribute names live in `lib/youtube/page.ts` (BAC-8 R-15). No new permissions, no network, no storage (BAC-8 R-17, R-18).
- **R-6** BAC-8 `requirement.md` R-12, `plan.md` and `validation.md` are updated to state the new rule.
- **R-7** `npm run lint`, `compile`, `test` and `build` pass in `extension/` (CI).

## 5. Decisions to confirm

1. **Meta description first, page box second.** The meta tag is YouTube's shortened description (about 160 characters); the page box has the full text. Keeping the meta tag first means direct loads behave as today. Alternative: prefer the page box always, which gives longer text for every video but changes the direct-load behaviour too.
2. **Two-signal guard (R-2).** `video-id` alone could pair the new video with the old description during the redraw. Requiring the heading to match the title closes that gap. The cost: a video whose heading and tab title differ (rare) gets no description.
3. **The description is read when the video qualifies,** as today (BAC-8 R-10). By then (5 s or more of watching) the page has normally finished redrawing.
