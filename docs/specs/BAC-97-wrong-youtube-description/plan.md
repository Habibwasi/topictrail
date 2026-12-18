# BAC-97 plan

1. **Reproduce it in real Chrome.** Done 2026-12-18, see `CHANGELOG.md`. The cause differs from the first draft (leftover preview text on videos without a description, not leftover expanded text), so `requirement.md` was changed.
2. **Failing tests first** (`lib/youtube/page.test.ts`): the placeholder shown with an old preview in the box.
3. **`lib/youtube/page.ts`:** `pageDescription` returns nothing when the placeholder is shown (R-1), after the `video-id` and heading checks. `readDescription` keeps its signature, so the capture code doesn't change.
4. **Specs:** BAC-8 R-12 and BAC-72 R-2 refer to this rule (R-9).
5. **Manual checks** M1 to M4, then a new extension build.
6. **Repair, in a separate pull request** (decision 2):
   - Habib confirms the list of items. It stays outside the repository.
   - A one-off job takes the owner and the confirmed item IDs. In one transaction it clears the descriptions and deletes the affected topics' summaries, then queues the embedding job for each item. The embedding job queues the regroup. It logs counts only.
   - It runs in production only after Habib's explicit yes, after the new extension build is installed and a fresh database backup exists.

| Risk | Handling |
|---|---|
| YouTube renames or removes the placeholder | The bug would come back, because a missing placeholder reads as "has a description" (R-2). M2 is repeated before the hand-in. |
| The repair clears a correct description | Only confirmed items; the backup keeps the old values for 7 days. |
