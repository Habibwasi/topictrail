# BAC-49 – Article capture with the BAC-9 rule: plan

Requirements: `requirement.md` (R-1 … R-25). Proof: `validation.md`.
Estimate: 8 h. Branch `samuel/bac-49-webpage-capture`, from `main`. Spec pull request first; the code follows once Habib has confirmed the decisions (confirmed 2026-11-24).
Each step ends with `npm run lint && npm run compile && npm test` green in `extension/`. Reuse the BAC-8 pipeline and the BAC-9 probe; don't rebuild them.

## 1. Target layout

```
extension/
  lib/
    webpage/
      engagementProbe.ts      moved from poc/webpage-engagement/, unchanged (R-6, R-20)
      browserAdapter.ts       moved, unchanged; exposes the 1 s tick for the URL check (R-9)
      page.ts                 new: readTitle, readDescription, readCanonical (R-13 to R-16, R-20)
    articleCapture.ts         new: ArticleCaptureScript logic, page and messaging passed in (R-4, R-7 to R-11)
    urlRules.ts               + articleSourceUrl, isYouTubeHost, isSearchResultPage, isArticleUrlAllowed (R-2, R-3, R-13)
    engagement.ts             + WEB_DWELL_SCROLL_RULE constants, isArticleEngaged (R-7, R-18)
    captureHandler.ts         + contentType on capture-check, capture-article, isArticleSender, saveArticle (R-1, R-17 to R-19)
    config.ts                 + ownOrigins() from WXT_API_BASE_URL, WXT_DASHBOARD_URL and WXT_FIREBASE_AUTH_DOMAIN (Decision 10)
  entrypoints/
    article.content.ts        new: wires page.ts and the probe to ArticleCaptureScript (R-21)
    background.ts             sender check per message kind (R-17)
  poc/webpage-engagement/     harness.ts and README point to lib/webpage/
  wxt.config.ts               incognito: 'not_allowed' (R-5)
  manifest.test.ts            two content scripts, matches, exclude_matches, incognito (R-5, R-21)
  eslint.config.js            R-22 rule covers the new files
  env.d.ts, .env.example      WXT_DASHBOARD_URL
```

## 2. Steps

### Step 1 – Move the probe (0.5 h)
`git mv` `engagementProbe.ts`, `browserAdapter.ts` and their tests to `lib/webpage/`. Update the harness import and the PoC README. Let `observeCurrentPage` take an optional `onTick` callback (called on its existing 1 s timer) so the content script can check `location.href` without a second timer. No other change; the moved tests pass unchanged (R-20).

### Step 2 – URL rules, test first (1 h)
In `urlRules.ts` (pure, so the content script may import it):
- `articleSourceUrl(pageUrl, canonical | null)`: R-13 (http(s), strip query and fragment, same-origin canonical, ≤ 2048), else `null`.
- `isYouTubeHost(host)`: `youtube.com` and subdomains.
- `isSearchResultPage(url)`: the R-3 list, as one exported constant.
- `isArticleUrlAllowed(url, excludedSites, ownOrigins)`: `isUrlAllowed` + not YouTube + not search + not own origin (R-2).
In `engagement.ts`: `WEB_DWELL_SCROLL_RULE = { version: 'web-dwell-scroll-v1', minimumDwellSeconds: 30, minimumScrollDepth: 0.25 }` taken from the probe's `PROVISIONAL_RULE` (one source), and `isArticleEngaged(dwell, depth)`.

### Step 3 – Page metadata module, test first (1 h)
`lib/webpage/page.ts`, tested in jsdom with small HTML fixtures: `readTitle({ afterNavigation })`, `readDescription({ afterNavigation })`, `readCanonical()` (R-14 to R-16). Reads only the elements listed in R-16, via `querySelector` on `head` and `document.title`.

### Step 4 – Background, test first (1.5 h)
`captureHandler.ts`:
- `capture-check { url, contentType? }`: `VIDEO` (default) is unchanged; `ARTICLE` checks `isArticleUrlAllowed` shape first, then `decideCapture(url, 'ARTICLE')`, and answers `{ allowed: true, uid, epoch }` (the rule is fixed, no settings to return).
- `capture-article { item, uid, epoch }`: `isValidArticleItem(item, senderOrigin)` (R-18), account check, then `savePendingIf(epoch, ...)` re-checking consent for `ARTICLE`, pause, `isArticleUrlAllowed` and `isArticleEngaged`, and building the two events with the background's own thresholds and rule version (R-12, R-19). Same `stale` / `refused` answers as `saveVideo`.
- `isArticleSender(sender, ownId)`: R-17. `isYouTubeSender` stays. Both refuse `sender.tab.incognito`.
- `background.ts`: pick the sender check by message (`capture-article` or `capture-check` with `ARTICLE` → `isArticleSender`; video messages → `isYouTubeSender`), and pass the sender's origin to `handleCapture`.
- `config.ts`: `ownOrigins()` from `WXT_API_BASE_URL`, the new `WXT_DASHBOARD_URL` and `https://` + `WXT_FIREBASE_AUTH_DOMAIN` (a bare host, e.g. `topictrail.firebaseapp.com`).

### Step 5 – Content script, test first (2 h)
`lib/articleCapture.ts` (`ArticleCaptureScript`), with the page, the probe factory, the clock and `send` passed in so it runs in unit tests:
1. On start: work out the normalized URL; if the content-side URL check fails, stop. Send `capture-check`; if allowed, start a probe for this page instance. If not, ask again on input while visible, at most every 5 s (R-4).
2. On each 1 s tick, `popstate` and `hashchange`: compare the normalized URL; if it changed, stop the probe, drop the measurement, mark "after navigation" and start over for the new URL (R-9).
3. When the snapshot first says `qualified`: if this URL is in the sent set, stop; otherwise read title, description, canonical (canonical only before navigation), build the item and send `capture-article` (R-10, R-12 to R-15). Answers as in R-11. Stop the probe after a final answer so its samples are released (R-8).
`entrypoints/article.content.ts`: `matches: ['http://*/*', 'https://*/*']`, `excludeMatches: ['*://*.youtube.com/*']`, `allFrames: false`, `runAt: 'document_idle'`; `ctx.onInvalidated` stops everything.

### Step 6 – Manifest, ESLint, docs (0.5 h)
`wxt.config.ts`: `incognito: 'not_allowed'`, update the permissions comment. `manifest.test.ts`: two content scripts, their matches and exclusions, `incognito`, permissions unchanged. `eslint.config.js`: R-22 file list. `extension/README.md`: what the article script does and `WXT_DASHBOARD_URL`. Class diagram: check `EngagementDetector` (R-24). Changelogs (this folder, top level).

### Step 7 – Manual checks (1.5 h)
Run `validation.md` section 3 in Chrome against the Docker stack; record results in this folder's `CHANGELOG.md`.

## 3. Risks

| Risk | Handling |
|---|---|
| Heavy pages slow down: a content script now runs on every site | The probe already throttles to 1 s and pointermove to 1/s; nothing runs before the background allows capture (R-4). Check DevTools performance on one long article in M-checks. |
| In-page navigation missed on sites that use `pushState` without `popstate` | The 1 s `location.href` check catches it within a second; at worst one second of dwell is attributed to the old URL, which is then dropped. |
| `og:title` stale on single-page sites | Only used before the first in-page navigation (R-14). |
| The install warning alarms users | Decision 8; BAC-30 wording follow-up. |
| BAC-9 real-article checks change the thresholds | New rule version (Decision 9); `WEB_DWELL_SCROLL_RULE` is the one place to change. |
| Search-engine list incomplete | One constant, easy to extend; `excludedSites` covers anything else the user names. |
| The manual check needs the article to show up somewhere | BAC-41 is merged: M1 checks `GET /v1/items` and the dashboard list, plus the `content_items` row in PostgreSQL. |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, the decisions are confirmed by Habib, and both changelogs are written.
