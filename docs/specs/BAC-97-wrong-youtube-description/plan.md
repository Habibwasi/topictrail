# BAC-97 plan

1. **Reproduce it in real Chrome.** Done 2026-12-18, see `CHANGELOG.md`. The cause differs from the first draft (leftover preview text on videos without a description, not leftover expanded text), so `requirement.md` was changed.
2. **Failing tests first** (`lib/youtube/page.test.ts`): the placeholder shown with an old preview in the box.
3. **`lib/youtube/page.ts`:** `pageDescription` returns nothing when the placeholder is shown (R-1), after the `video-id` and heading checks. `readDescription` keeps its signature, so the capture code doesn't change.
4. **Specs:** BAC-8 R-12 and BAC-72 R-2 refer to this rule (R-9).
5. **Manual checks** M1 to M4, then a new extension build.
5a. **R-10 (2026-12-31):** failing tests first (T14 to T17), then `readDescription` returns nothing when the page shows the video and its placeholder, before either source is read. Rebuild the extension and reload it in Chrome before the repair, then M6.
6. **Repair, in a separate pull request** (decision 2):
   - Habib confirms the list of items. It stays outside the repository.
   - `server/app/clear_descriptions.py` takes the owner and the confirmed item IDs from `TOPICTRAIL_REPAIR_ITEMS`. In one transaction, under the user's topic lock, it clears the descriptions, deletes those items' chunks, and marks their topics as after a delete (`derived.mark_stale`): stale, without a name and without a summary, because all of these may hold the wrong text.
   - It needs no key and no queue. The hourly sweep already embeds items without chunks, and each embedding queues the regroup. Until then the items are missing from semantic search, and their topics show "Updating…".
   - It changes nothing unless every ID is a YouTube item of that user, only counts without `--apply`, and prints counts only.
7. **Run the repair in production**, only after Habib's explicit yes, with the fixed extension installed and the pull request merged and deployed:
   1. Put `{"userId": "…", "itemIds": ["…"]}` in a temporary secret, readable by the API's service account. Not in the job's arguments: those stay in the audit log (R-8).
   2. Create a temporary Cloud Run job with the deployed image, the migrate job's settings, that secret as `TOPICTRAIL_REPAIR_ITEMS`, and `python -m app.clear_descriptions`.
   3. Run it without `--apply` and check the counts against the confirmed list.
   4. Take a database backup, then run it with `--apply`.
   5. Run the sweep's scheduler job once, instead of waiting for the hour. Check that the regroup finished.
   6. Do M5, then delete the job and the secret.

| Risk | Handling |
|---|---|
| YouTube renames or removes the placeholder | The bug would come back, because a missing placeholder reads as "has a description" (R-2). M2 is repeated before the hand-in. |
| The repair clears a correct description | Only confirmed items; the backup keeps the old values for 7 days. |
