# BAC-49 – Article capture with the BAC-9 rule: change log

## 2026-11-24 — Manual checks M1–M15 passed; development progress log

**Who:** Habib ran the checks in Chrome; Habib reviewed.

**Why:** `validation.md` section 3 and the issue's "Done when" (5–10 real articles, including ones that must not count).

**Setup:** `npm run dev` from this branch; Docker Compose stack (fresh local database, `FIREBASE_PROJECT_ID=topictrail` with Application Default Credentials so real Google sign-in works locally); dashboard on `localhost:5174`; real Google test account; public Wikipedia, Wikibooks and Vite documentation pages only.

**Results:**
- **M1 passed.** Article captured at 30.0 s active and 87 % depth: one `WEB`/`ARTICLE` item with `DWELL` (threshold 30) and `SCROLL_DEPTH` (threshold 0.25), rule `web-dwell-scroll-v1`, `engagementScore` = depth; shown in the dashboard with a URL without query or fragment.
- **M2 passed.** 10 s of reading, 2 min in another tab, 30 s idle, then reading again: qualified at 31 s active, so hidden and idle time added nothing.
- **M3 passed.** After a reload the measurement restarted at `0 s active, 0 % scrolled — paused (no input in the last 30 s)`; the restored scroll position was not credited and nothing was saved without input.
- **M4 passed.** The same article read again after a reload: still one item, a second pair of events, `last_captured_at` moved.
- **M5 passed** (`NO_CONSENT` with consent for videos only). **M6 passed** (`TRACKING_PAUSED` from the start; tracking turned back on was picked up within seconds without a reload, R-4). **M7 passed** (`EXCLUDED` after `en.wikibooks.org` was added to `excludedSites` on the server and synced). **M8 passed** (`SIGNED_OUT`).
- **M9 passed** (twice): tracking paused mid-read → `{"saved":false,"stale":true}` → measurement dropped → `TRACKING_PAUSED`; after resuming a new measurement started at 0 s and saved exactly one new pair of events.
- **M10 passed.** No `[TopicTrail]` line and nothing stored on: DuckDuckGo and Google result pages, a YouTube channel page, the local dashboard, `topictrail.firebaseapp.com`. **Login page** `github.com/login`: no line, nothing stored. **Quick bounce** (5 s): observed, not captured.
- **M11 passed.** No "Allow in Incognito" switch in `chrome://extensions`.
- **M12 passed.** Vite docs `/guide/` → in-page link to `/guide/features`: a new measurement from 0 s, two items with their own URLs and titles, the second without a description.
- **M13 passed.** No request from the page to the API in the Network tab; capture goes through extension messaging only.
- **M14 passed.** The API log (58 lines) holds only method, path, status and job outcomes; no title, URL or description.
- **M15 passed.** Production build: permissions `storage`, `identity`, `alarms` only; Site access "On all sites" (the warning Decision 8 accepts; BAC-30 explains it). The "Read your browsing history" line came from the development build's `tabs` permission (WXT hot reload) and was gone after a clean install of the production build.
- **Real articles:** 8 captured (Wikipedia, Wikibooks, Vite docs), each with the expected events; pages that must not count (background tab, quick bounce, reload, login, search, YouTube, own dashboard and sign-in domain, excluded site, paused, no consent, signed out) stored nothing.

**Code change during the checks:** `lib/articleCapture.ts` writes a development-only progress line (`progress: 12 s of 30 s active, 40 % of 25 % scrolled — counting`) every 5 s and at once when counting stops or starts, so a tester can see what is measured. Numbers and state only, never title, description or URL (R-23); production builds log nothing. Test in `articleCapture.test.ts`.

**Findings outside this issue (follow-ups):**
- Local token verification failed with 401 right after sign-in: Firebase Admin's default clock tolerance is 0 s and the Docker clock was ~2.5 s behind Google. Fix (`clock_skew_seconds=10` in `server/app/auth.py`) goes in its own pull request.
- `compose.yaml` keeps the local key-encryption key inside the container (`.keys`), so rebuilding the API container makes existing local accounts undecryptable (`UnknownKeyError`, sync 500). Needs a volume; the local test user was reset.
- `compose.yaml` has no `FIREBASE_PROJECT_ID` or credentials, so real sign-in against the local API needs a local override (documented setup above).
- Active time only counts while the page has focus: scrolling with DevTools (or another window) focused adds depth but no time. Conservative, as BAC-7 R-6 defines; noted as a known limitation.

**Backup:** Git history.

## 2026-11-24 — Class diagram, CRC card and explainer: the article rule (R-24)

**Who:** Habib.

**Why:** BAC-49 R-24: `EngagementDetector` in the class diagram only showed the video watch-ratio rule; the dwell-and-scroll rule for articles belongs there too.

**What changed:**
- `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`: `EngagementDetector` gets `-minimumDwellSeconds: int = 30`, `-minimumScrollDepth: float = 0.25` and `+isArticleEngaged(activeDwellSeconds, scrollDepthRatio): boolean`; its note explains the article rule (`web-dwell-scroll-v1`). The "checks excluded sites & pause" label moved so it doesn't overlap the taller class.
- `docs/design/diagrams/TopicTrail_CRC_Cards_WebApp.drawio`: the `EngagementDetector` card lists both rules.
- `docs/design/TopicTrail Class Diagram explainer.html`: the story step and the class list mention the article rule.
- `docs/report/Images/class-diagram-v3.pdf` and `crc-cards.pdf` re-exported.

**Backup:** Git history.

## 2026-11-24 — Code: the Firebase auth domain is an own origin

**Who:** Habib.

**Why:** Decision 10 as confirmed in #59: `topictrail.firebaseapp.com` (Firebase's second Hosting domain, which also serves the sign-in pages) must never be captured.

**What changed:** `extension/lib/config.ts`: new `authDomainUrl()`; `ownOrigins()` also returns `https://` + `WXT_FIREBASE_AUTH_DOMAIN`. Tests in `config.test.ts` and `urlRules.test.ts`; `extension/README.md` and `.env.example` mention it.

**Backup:** Git history.

## 2026-11-24 — Review: decisions confirmed, references and BAC-41 status fixed

**Who:** Habib.

**Why:** Spec review in pull request #59, so the code (PR #67) can follow.

**What changed:**
- `requirement.md`: the ten decisions are confirmed (section 6 heading). The three open questions are answered: `WXT_DASHBOARD_URL` yes; search pages in the contract's never-captured list stay a follow-up; the 5 s re-check stays. Decision 10: the own origins now also include `https://` + `WXT_FIREBASE_AUTH_DOMAIN`, so `topictrail.firebaseapp.com` (Firebase's second Hosting domain and the sign-in pages) is never captured, next to `topictrail.web.app` (dashboard and API). New *Known limitation*: search terms can still reach a title on search pages outside the R-3 list. R-2 now cites Decision 6 (YouTube) and Decision 7 (search pages) instead of 5 and 6. Out of scope: BAC-41 is merged.
- `plan.md`: decisions marked confirmed; `ownOrigins()` also reads `WXT_FIREBASE_AUTH_DOMAIN`; the BAC-41 risk row now uses `GET /v1/items` and the dashboard list.
- `validation.md`: manual checks use `GET /v1/items` and the dashboard list (BAC-41 merged); M1 also expects the article in the dashboard list; a test for the auth-domain origin and an auth-domain page in M10; the "decisions confirmed" item is ticked.

**Backup:** Git history.

## 2026-11-23 — Code: article capture

**Who:** Samuel.

**Why:** BAC-49: capture web pages the user actually read, with the BAC-9 probe and rule `web-dwell-scroll-v1`, as the spec in #59 describes.

**What changed:**
- `extension/entrypoints/article.content.ts` (new): content script on http(s) pages except `*.youtube.com`, top frame only.
- `extension/lib/articleCapture.ts` (new): asks the background first, measures each page instance with the probe, follows in-page navigation, sends one `capture-article` per normalized URL per page load; stale answers drop the measurement.
- `extension/lib/webpage/` : the BAC-9 probe and adapter moved from `poc/` (adapter gained an `onTick` callback); new `page.ts` reads only the title, `og:`/meta description and canonical link.
- `extension/lib/urlRules.ts`: `articleSourceUrl`, `isYouTubeHost`, `isSearchResultPage`, `isArticleUrlAllowed`.
- `extension/lib/engagement.ts`: `WEB_DWELL_SCROLL_RULE`, `isArticleEngaged`, `buildArticleItem`.
- `extension/lib/captureHandler.ts`, `entrypoints/background.ts`: article `capture-check`, `capture-article`, `isArticleSender` (no incognito), shape and rule re-check, save through `savePendingIf`.
- `extension/lib/config.ts`: `ownOrigins()`; `WXT_DASHBOARD_URL` in `env.d.ts`, `.env.example`, README.
- `wxt.config.ts`: `incognito: 'not_allowed'`; `eslint.config.js`: the content-script import rule covers the new files.
- Tests for all of the above (vitest); `manifest.test.ts` checks both content scripts and incognito.

**Backup:** Git history.

## 2026-11-23 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** Linear BAC-49 (articles captured in the extension using the BAC-9 rule). Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-25, ten proposed decisions: any qualifying page is an `ARTICLE`; canonical URL only same-origin and before in-page navigation; once per URL per page load; a stale answer discards the measurement; no incognito; all of `*.youtube.com` excluded; search-result pages never captured; the "all websites" install warning accepted with a BAC-30 follow-up; BAC-7 values as they are and no title means no capture; the extension's own dashboard and API never captured), `plan.md` (7 steps, 8 h) and `validation.md` (vitest unit tests, `captureHandler` tests extended to `ARTICLE`, manual checks M1 to M15 against the Docker stack). No contract change: `WEB`, `ARTICLE`, `DWELL` and `SCROLL_DEPTH` already exist in `openapi.yaml`.

**Backup:** Git history.
