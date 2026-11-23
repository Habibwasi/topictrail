# BAC-72 validation

## 1. Commands

Run in `extension/`: `npm run lint`, `npm run compile`, `npm test`, `npm run build`.

## 2. Automated tests (`lib/youtube/page.test.ts`, jsdom fixtures)

| Test | Requirement |
|---|---|
| Direct load: `og:url` names the video → meta description, cut to 5000 (existing test) | R-1 |
| In-app navigation: `og:url` names another video, `ytd-watch-flexy[video-id]` and heading match → page box text | R-2 |
| Half-redrawn page: `video-id` is the new video, heading still the old title → `undefined` | R-2, R-3 |
| `video-id` names another video, heading matches → `undefined` | R-2, R-3 |
| No meta tags and no description box → `undefined` (existing test extended) | R-3 |
| Document title is the bare "YouTube" → page box not used | R-2 |
| Box text: views/date line and "…more" button left out, whitespace collapsed, cut to 5000 | R-4 |
| Shorts page with stale meta tags → `undefined` | R-3, scope |
| Existing rule: YouTube selectors appear only in `lib/youtube/page.ts` | R-5 |

## 3. Manual checks (real Chrome, `npm run dev`, `npm run mock-api`, signed in, tracking on)

In development builds the YouTube tab's console (filter `[TopicTrail]`) and the service worker's queued items show what was captured.

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Open a video by URL and watch past 10% | Item has the meta description (as before) | R-1 |
| M2 | From that video, click a recommended video and watch past 10% | Item has **the second video's** description, matching what the page shows; not the first video's | R-2, R-4 |
| M3 | From the home page (opened by URL), click a video and watch past 10% | Item has that video's description | R-2 |
| M4 | Click through three videos in a row via autoplay or recommendations, each past 10% | Each item has its own description, or none; never the previous video's | R-2, R-3 |
| M5 | Swipe to a second Short and watch it ≥ 5 s | Item has no description or its own; never another video's | R-3 |

Record the video IDs and results in this folder's `CHANGELOG.md`.

## 4. Traceability

| Requirement | Tests | Manual |
|---|---|---|
| R-1 | section 2 row 1 | M1 |
| R-2 | rows 2, 3, 4, 6 | M2, M3, M4 |
| R-3 | rows 3, 4, 5, 8 | M4, M5 |
| R-4 | row 7 | M2 |
| R-5 | row 9; review | |
| R-6 | review of BAC-8 spec diff | |
| R-7 | CI | |

## 5. Definition of done

- [x] Decisions 1–3 in `requirement.md` section 5 confirmed (built as proposed; Samuel approved PR #58 on 2026-11-23)
- [x] Selectors confirmed in real Chrome (plan step 1)
- [x] Tests in section 2 written and passing (269 extension tests)
- [x] M1–M5 run and recorded (passed; snippet length limitation noted in `CHANGELOG.md`)
- [x] BAC-8 spec updated (R-6); feature and top-level `CHANGELOG.md` entries written
- [x] CI green on PR #58 (all 5 jobs); BAC-72 linked, PR merged 2026-11-23 and issue moved to Done
