# BAC-97 – YouTube videos saved with another video's description

Status: draft, not agreed yet. No code written.

## 1. Problem

Some captured videos have the right title and URL, but the description of a video watched earlier. That breaks BAC-8 R-12 and BAC-72 R-3 ("never another video's description"). The wrong text is embedded with the item, so it misleads search, topics and summaries.

Found on 2026-12-18 in Habib's archive (189 items):

- 10 videos share the opening of their description with an earlier video that has a different title. At least 6 are clearly wrong. Some of the other 4 may be legitimate (a channel can use the same text under several videos).
- Removing all 10 descriptions in a local test raised the topic score (BCubed F, mean over 41 archive sizes) from 0.57 to 0.62.

**Likely cause (not reproduced yet).** After a click inside YouTube, `pageDescription` (`extension/lib/youtube/page.ts`) reads the description box. It checks the page's video ID and heading, but not whether the box's text belongs to that video. It also prefers the expanded "…more" text (`#expanded`), which can be left over from an earlier video. In three pairs the wrong copy is longer than the description stored with the original item (233 → 1549, 612 → 1444, 328 → 3239 characters), which fits leftover expanded text. The box may also keep its old text when the new video has no description.

## 2. Context

| Source | What it fixes for this issue |
|---|---|
| BAC-8 R-12 | The description is optional, and never another video's. |
| BAC-8 R-15, R-17, R-18 | YouTube page knowledge stays in `lib/youtube/page.ts`; no new permissions, network or storage. |
| BAC-72 R-2 | The two checks made today: `video-id` and heading. They stay. |
| BAC-75 | Descriptions cut short, in the same function. Separate issue. |

## 3. Scope

In: the check that the description box belongs to the current video, and repairing the items already stored.

Out: fuller descriptions (BAC-75), Shorts, the grouping algorithm, any change to how the server handles repeated captures.

## 4. Requirements

- **R-1** The expanded text is used only when it begins with the text of the current preview (`#attributed-snippet-text`), compared without spacing and the preview's closing "…". Otherwise the preview is used.
- **R-2** When the page leaves a video, the extension remembers that video's box text. While the box still shows the same text for a different video, no description is sent.
- **R-3** An empty preview gives no description, even if the expanded text is filled.
- **R-4** The remembered text stays in the content script's memory, holds one video at a time, and is never stored, sent or logged.
- **R-5** The BAC-72 checks and the direct-load rule (BAC-72 R-1) don't change.
- **R-6** The wrong descriptions already stored are removed, only for items Habib has confirmed from a list. Their title, URL, capture times and engagement events stay.
- **R-7** After the repair those items are embedded again, the topics are rebuilt, and summaries made from the wrong text are deleted.
- **R-8** No title, description or item ID from the archive goes into the repository, the logs or Linear.
- **R-9** BAC-8 R-12 and BAC-72 R-2 refer to the new rule.

## 5. Decisions to confirm

1. **No description rather than a doubtful one.** With R-2, a video whose text really is identical to the previous video's is saved without it. Proposed: accept this.
2. **Repair with a one-off job (R-6).** The server never overwrites a stored description, so watching the video again doesn't help. Proposed: a job that clears the description of the confirmed items. Alternative: delete those items in the dashboard, which needs no code but loses them from the library.
