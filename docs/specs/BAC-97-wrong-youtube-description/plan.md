# BAC-97 plan

1. **Reproduce it in real Chrome** with a development build. On one video, click "…more", then click through to (a) a video with a description and (b) a video without one. For each, read `#expanded yt-attributed-string`, `#attributed-snippet-text`, `video-id` and the heading, right after the click and again after 30 s. Also check that the box still shows the old video's text when `yt-navigate-start` fires, because step 3 depends on it. Record the result in `CHANGELOG.md`. **If it contradicts the likely cause, update `requirement.md` before coding.**
2. **Failing tests first** (`lib/youtube/page.test.ts`): leftover expanded text, and a box left over on a video without a description.
3. **`lib/youtube/page.ts`:**
   - `pageDescription` uses the preview, and the expanded text only when it begins with the preview (R-1, R-3).
   - On `yt-navigate-start`, remember the current video's ID and box text. `pageDescription` returns nothing when the box still shows that text for another video ID (R-2, R-4).
   - `readDescription` keeps its signature, so the capture code doesn't change.
4. **Specs:** BAC-8 R-12 and BAC-72 R-2 refer to this rule (R-9).
5. **Manual checks** M1 to M4, then a new extension build.
6. **Repair, in a separate pull request** (if decision 2 is confirmed):
   - Habib confirms the list of items. It stays outside the repository.
   - A one-off job takes the owner and the confirmed item IDs. In one transaction it clears the descriptions and deletes the affected topics' summaries, then queues the embedding job for each item. The embedding job queues the regroup. It logs counts only.
   - It runs in production only after Habib's explicit yes, after the new extension build is installed and a fresh database backup exists.

| Risk | Handling |
|---|---|
| The real cause is different | Step 1 comes before any code. |
| `yt-navigate-start` fires after the box was redrawn, so the new video's own text is remembered | Checked in step 1. The remembered text is tied to the old video's ID only if the page still names that video. |
| YouTube renames the elements | No description is sent, which is safe. |
| The repair clears a correct description | Only confirmed items; the backup keeps the old values for 7 days. |
