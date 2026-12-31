# BAC-97 validation

## 1. Commands

In `extension/`: `npm run lint`, `npm run compile`, `npm test`, `npm run build`. In `server/` for the repair: `ruff check .`, `pytest`.

## 2. Automated tests

| # | Test | Requirement |
|---|---|---|
| T1 | Placeholder shown, the previous video's preview still in the box → none | R-1 |
| T2 | Placeholder shown, the previous video's expanded text still in the box → none | R-1 |
| T3 | Placeholder shown with text in another language → none | R-1 |
| T4 | Placeholder with the `hidden` attribute → the box's text | R-2 |
| T5 | Placeholder missing, or empty → the box's text | R-2 |
| T6 | Video without a description, then one with → the second video's text | R-2, R-3 |
| T7 | The YouTube selectors appear only in `lib/youtube/page.ts` (existing rule) | R-4 |
| T8 | The existing BAC-72 tests pass unchanged | R-5 |
| T9 | Repair: only the given items of the given owner lose their description; title, URL, times and events stay | R-6 |
| T10 | Repair: the sweep finds exactly the repaired items, they are embedded from the title only, and a regroup is queued; only the affected topics lose their name and summary | R-7 |
| T11 | Repair: the output and the error messages hold counts only, never an ID or the given value | R-8 |
| T12 | Repair: an unknown item, another user's item or a web page among the IDs → nothing changes | R-6 |
| T13 | Repair: without `--apply` nothing changes; a second run changes nothing | R-6 |
| T14 | `og:url` names the video but the meta description is the previous video's, placeholder shown → none | R-10 |
| T15 | Direct load, YouTube's site text in the meta description, placeholder shown → none | R-10 |
| T16 | Placeholder hidden → the meta description, as before | R-10, R-5 |
| T17 | Placeholder shown on a page whose `video-id` names another video → the meta description is not hidden | R-10 |

## 3. Manual checks (real Chrome)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Click through from a video with a description to another and watch past the threshold | The second item has its own description | R-2 |
| M2 | Click through to a video without a description | The item has no description | R-1 |
| M3 | Click through five videos in a row, two of them without a description, one after the other | Each item has its own description or none | R-1, R-2 |
| M4 | Open a video by URL | The meta description, as before | R-5 |
| M5 | After the repair, open the confirmed items and the Topics page | No wrong description; topics rebuilt | R-6, R-7 |
| M6 | With the R-10 build: open a video with a description, click through to one without, watch past the threshold; and open a video without a description by URL | Neither item has a description | R-10 |

R-3 and R-9 are checked in review.

## 4. Definition of done

- [x] Decisions 1 and 2 confirmed (2026-12-18)
- [x] Cause reproduced and recorded (plan step 1, 2026-12-18)
- [x] T1 to T8 pass (2026-12-18)
- [x] M1 to M4 recorded (M2 passed 2026-12-18; M1, M3 and M4 passed 2026-12-31)
- [x] T9 to T13 pass (2026-12-18)
- [x] Repair run and M5 recorded (2026-12-31)
- [x] T14 to T17 pass (2026-12-31, locally); M6 passed (2026-12-31)
- [x] BAC-8 and BAC-72 specs refer to the new rule
- [x] `CHANGELOG.md` entries written; CI green
