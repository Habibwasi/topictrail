# BAC-97 – YouTube videos saved with another video's description

Status: extension fix written (2026-12-18), found incomplete and extended with R-10 (2026-12-31). M6 passed and the stored items were repaired (2026-12-31). Open: manual checks M1, M3 and M4.

## 1. Problem

Some captured videos have the right title and URL, but the description of a video watched earlier. That breaks BAC-8 R-12 and BAC-72 R-3 ("never another video's description"). The wrong text is embedded with the item, so it misleads search, topics and summaries.

Found on 2026-12-18 in Habib's archive (189 items, 74 videos with a stored description): each stored description was compared with the one on the video's YouTube page. **8 videos have another video's text, and all 8 have no description on YouTube.** Six others differ only because YouTube served a translated, edited or differently formatted version of the video's own text.

In an earlier local test, removing 10 suspected descriptions (these 8 and 2 that turned out to be right) raised the topic score (BCubed F, mean over 41 archive sizes) from 0.57 to 0.62.

**Cause (reproduced in Chrome, 2026-12-18).** When the user clicks through to a video without a description, YouTube shows the placeholder `#description-placeholder` ("No description has been added to this video.") and hides the description box, but leaves the previous video's text in `#attributed-snippet-text`. By then `video-id` and the heading name the new video, so both BAC-72 checks pass and `pageDescription` (`extension/lib/youtube/page.ts`) reads the hidden old text. The text stays through several such videos in a row. On a video with a description the placeholder has the `hidden` attribute and the box is updated.

## 2. Context

| Source | What it fixes for this issue |
|---|---|
| BAC-8 R-12 | The description is optional, and never another video's. |
| BAC-8 R-15, R-17, R-18 | YouTube page knowledge stays in `lib/youtube/page.ts`; no new permissions, network or storage. |
| BAC-72 R-2 | The two checks made today: `video-id` and heading. They stay. |
| BAC-75 | Descriptions cut short, in the same function. Separate issue. |

## 3. Scope

In: recognising a video without a description, and repairing the items already stored.

Out: fuller descriptions (BAC-75), Shorts, the grouping algorithm, any change to how the server handles repeated captures.

## 4. Requirements

- **R-1** When `ytd-watch-metadata #description-placeholder` is shown (present, without the `hidden` attribute, and not empty), the video has no description and none is sent. The placeholder's wording is not compared, because it depends on the user's language.
- **R-2** When the placeholder is hidden, empty or missing, the description box is read as today.
- **R-3** The check reads the page only: nothing is remembered between videos, stored or logged.
- **R-4** The new selector lives in `lib/youtube/page.ts` (BAC-8 R-15).
- **R-5** The BAC-72 checks and the direct-load rule (BAC-72 R-1) don't change.
- **R-6** The wrong descriptions already stored are removed, only for items Habib has confirmed from a list. Their title, URL, capture times and engagement events stay.
- **R-7** After the repair those items are embedded again, the topics are rebuilt, and summaries made from the wrong text are deleted.
- **R-8** No title, description or item ID from the archive goes into the repository, the logs or Linear.
- **R-9** BAC-8 R-12 and BAC-72 R-2 refer to the new rule.
- **R-10** (2026-12-31) When the watch page shows `videoId` (`ytd-watch-flexy[video-id]`) and the placeholder of R-1 is shown, no description is sent, whichever source would give one: the description box (R-1) or the meta description (BAC-72 R-1). Found on 2026-12-31: of 29 videos in Habib's archive stored with another video's description, 19 were captured with the R-1 build installed. The description is read after the watch threshold, so the placeholder was shown; the text came from the meta path, which R-1 didn't check. One more video, opened by URL without a description, stored YouTube's site text from the meta tag. Not reproduced live yet (M6).

## 5. Decisions (confirmed 2026-12-18)

1. **No description rather than a doubtful one.** Confirmed. The placeholder check doesn't need the trade-off first proposed: a video whose text is identical to the previous video's keeps its description.
2. **Repair with a one-off job (R-6).** The server never overwrites a stored description, so watching the video again doesn't help. A job clears the description of the confirmed items. Rejected: deleting those items in the dashboard, which needs no code but loses them from the library.
