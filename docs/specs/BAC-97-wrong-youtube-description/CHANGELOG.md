# BAC-97 – YouTube videos saved with another video's description: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-31 — Manual check M6 passed

**Who:** Habib.

**Why:** Validation M6, for R-10.

**What changed:** Nothing in the code. The extension was built from this branch into `extension/.output/chrome-mv3` and reloaded in Chrome, then three public videos new to the archive were watched past the threshold with the production API:
- A video with a description, opened by URL: stored with its own description.
- From it, an in-app navigation to a video without a description. While it played, the page showed the placeholder and still held the first video's text in the description box, and `og:url` and the meta description still named the first video. Stored without a description.
- A video without a description, opened by URL. Its `og:url` named it and its meta description was YouTube's site text ("Enjoy the videos and music that you love…"), the case R-10 adds. Stored without a description.

Checked in a dashboard export, deleted right after.

**Backup:** Git history.

---

## 2026-12-31 — The meta path also checks the placeholder (R-10)

**Who:** Habib.

**Why:** A recheck of Habib's archive found 29 videos stored with another video's description, 19 of them captured with the 2026-12-18 build installed (`extension/.output/chrome-mv3`, which contains the R-1 check). The description is read after the watch threshold, when the placeholder is shown, so the text must have come from the meta path, which R-1 left unchecked.

**What changed:**
- `extension/lib/youtube/page.ts`: `readDescription` returns nothing when the page shows the video and its placeholder, before the meta or box path (R-10). `showsVideo` shared with `pageDescription`.
- `page.test.ts`: T14 to T17; T14 and T15 failed before the change. 585 extension tests pass; lint and compile pass.
- Requirement R-10, plan step 5a, validation T14 to T17 and M6. Not reproduced live: a bulk lookup of the 262 stored descriptions triggered YouTube's bot check.

**Backup:** Git history.

---

## 2026-12-18 — Repair job written, not run

**Who:** Habib.

**Why:** Plan step 6.

**What changed:**
- `server/app/clear_descriptions.py` and `server/tests/test_clear_descriptions_pg.py` (T9 to T13). Nothing has run in production.
- The plan first said the job would queue the embedding jobs. Instead it deletes the items' chunks, and the existing sweep embeds them again, so the job needs neither keys nor the queue. The affected topics also lose their name, which can hold words from the wrong description.
- The item IDs come from a temporary secret, because job arguments stay in the cloud's audit log (R-8).
- Plan step 7 lists the production run. T12 and T13 added.

**Backup:** Git history.

---

## 2026-12-18 — Manual check M2 passed

**Who:** Habib.

**Why:** Validation section 3.

**What changed:** M2 run with the installed production build and the production API. From a video with a description, in-app navigation to a video without one, played past the threshold (90 of 805 s). While it played, the page showed the placeholder and still held the first video's text. The item was saved. A keyword search for the first video's text doesn't find it, but does find the first video and an item saved wrongly before the fix. M1, M3 and M4 are still open.

**Backup:** Git history.

---

## 2026-12-18 — Extension fix

**Who:** Habib.

**Why:** Plan steps 2 to 4.

**What changed:**
- `extension/lib/youtube/page.ts`: `pageDescription` returns nothing while `#description-placeholder` is shown (R-1). Same signatures, so the capture code is unchanged.
- `page.test.ts`: 6 new tests (T1 to T6); 4 of them failed before the fix. 581 extension tests pass, and lint, compile and build pass.
- BAC-8 R-12 and BAC-72 R-2 refer to the rule (R-9).
- The reading functions, old and new, were run in Chrome over five public videos in a row, three of them without a description. Old code: the previous video's text on all three. New code: no description on those three, and the same text as before on the other two.
- Still to do: M1 to M4 with the extension itself, and the repair (plan step 6).

**Backup:** Git history.

---

## 2026-12-18 — Cause reproduced, requirements changed

**Who:** Habib.

**Why:** Plan step 1.

**What changed:**
- Both decisions confirmed.
- Reproduced in Chrome with in-app navigation between public videos. From a video with a description to one without: the heading and `video-id` change, `#description-placeholder` becomes visible, and `#attributed-snippet-text` keeps the old text (612 characters, still there after 5 s and after a second video without a description). `#expanded` was empty each time. On the next video with a description, the box was updated and the placeholder hidden again.
- Checked all 74 stored video descriptions against YouTube: 8 belong to another video, and all 8 videos have no description. Two of the 10 first suspected are right.
- Not explained: some of the wrong copies are the long, expanded version, while in the test only the preview was left over. The placeholder check comes before either is read, so it covers both.
- R-1 to R-4, decision 1, plan steps 1 to 3, the risks, T1 to T8 and M1 to M3 rewritten: the placeholder check replaces comparing the expanded text with the preview and remembering the previous video's text.

**Backup:** Git history.

---

## 2026-12-18 — Spec drafted

**Who:** Habib.

**Why:** A check of the topics in Habib's archive found videos stored with the description of a video watched earlier.

**What changed:** `requirement.md`, `plan.md` and `validation.md` drafted. Two decisions to confirm. The cause is likely but not reproduced; that is plan step 1.

**Backup:** Git history.
