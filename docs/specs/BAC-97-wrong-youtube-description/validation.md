# BAC-97 validation

## 1. Commands

In `extension/`: `npm run lint`, `npm run compile`, `npm test`, `npm run build`. In `server/` for the repair: `ruff check .`, `pytest`.

## 2. Automated tests

| # | Test | Requirement |
|---|---|---|
| T1 | Expanded text from an earlier video, new preview → the preview | R-1 |
| T2 | Expanded text that begins with the preview → the full expanded text | R-1 |
| T3 | Same as T2, with a preview ending in "…" and different spacing → the full expanded text | R-1 |
| T4 | The box still shows the previous video's text → none | R-2 |
| T5 | The box shows the previous text first and the new text later → the new text | R-2 |
| T6 | Back to the earlier video, whose text was remembered → its own text | R-2 |
| T7 | Empty preview, filled expanded text → none | R-3 |
| T8 | The existing BAC-72 tests pass, except where a fixture has expanded text that doesn't begin with its preview | R-5 |
| T9 | Repair: only the given items of the given owner lose their description; title, URL, times and events stay | R-6 |
| T10 | Repair: embedding is queued for each item and the affected topics' summaries are gone | R-7 |
| T11 | Repair: the logs hold counts only | R-8 |

## 3. Manual checks (real Chrome)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Click "…more" on a video, click through to another and watch past the threshold | The second item has its own description | R-1 |
| M2 | The same, to a video without a description | The second item has no description | R-2, R-3 |
| M3 | Click through five videos in a row, two of them after "…more" | Each item has its own description or none | R-1, R-2 |
| M4 | Open a video by URL | The meta description, as before | R-5 |
| M5 | After the repair, open the confirmed items and the Topics page | No wrong description; topics rebuilt | R-6, R-7 |

R-4 and R-9 are checked in review.

## 4. Definition of done

- [ ] Decisions 1 and 2 confirmed
- [ ] Cause reproduced and recorded (plan step 1)
- [ ] T1 to T8 pass; M1 to M4 recorded
- [ ] Repair run and M5 recorded, or decision 2's alternative carried out
- [ ] BAC-8 and BAC-72 specs refer to the new rule
- [ ] `CHANGELOG.md` entries written; CI green
