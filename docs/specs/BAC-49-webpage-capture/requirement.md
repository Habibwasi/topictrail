# BAC-49 – Article capture with the BAC-9 rule: requirements

Linear: BAC-49 "Articles captured in the extension using the BAC-9 rule" (8 h, assignee Samuel). Habib reviews this spec in the pull request before any code is written.
Builds on: BAC-8 (YouTube capture pipeline: content script → `lib/contentCaptureScript` → runtime message → `captureHandler` → `decideCapture` → `ExtensionStorage.savePendingIf` → sync queue), BAC-9 (isolated engagement probe in `extension/poc/webpage-engagement/`), BAC-7 (rule `web-dwell-scroll-v1`), BAC-32 (per-account queue and sync), BAC-33 (server merges repeat captures of the same URL), BAC-39 (what may be captured), all merged.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

When the user reads a web page long enough and far enough (BAC-7 R-8: 30 s of active dwell and 25 % scroll depth), the extension puts it in the upload queue without the user doing anything: its normalized URL, title, optional description and the two engagement events `DWELL` and `SCROLL_DEPTH`. It reuses the BAC-8 pipeline and the BAC-9 probe; nothing is rebuilt.

Must never happen: anything saved without a signed-in account, active consent for `ARTICLE`, tracking on and an allowed URL; page body text, a screenshot or the scroll trace leaving the page; a page saved before it qualified; capture in an incognito window; a YouTube page or a search-result page captured as an article.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-49 | Articles captured in the extension using the BAC-9 rule. |
| BAC-7 `requirement.md` R-6 to R-11 | Active dwell counts only visible, focused time with input in the last 30 s; scroll depth = deepest point ÷ page height, a page that fits counts as 1; qualifies at `activeDwellSeconds ≥ 30` **and** `scrollDepthRatio ≥ 0.25`, fixed constants of `web-dwell-scroll-v1`, not user settings; two events on qualifying; the ~1 Hz scroll trace stays in memory; YouTube watch pages use the video rule only. |
| BAC-9 probe (`engagementProbe.ts`, `browserAdapter.ts`) | `observeCurrentPage(...)` → `{ stop, scrollTrace }` and a snapshot `{ activeDwellSeconds, scrollDepthRatio, qualified, ruleVersion }`. Only trusted user input counts; browser-made scrolls (restoration, `scrollTo`) don't; geometry re-measured every second. BAC-9 R4: before integration, enforce consent, account, pause and site exclusion; R8: a qualifying page becomes `DWELL` and `SCROLL_DEPTH`, each with observed value and threshold. |
| BAC-8 `requirement.md` | The privacy model reused here: R-1 (background decides, at save time), R-2 (`isUrlAllowed`: excluded hosts and subdomains, never-captured first path segments), R-14 (background re-checks the item and stores values it computed itself; only its own content scripts may send capture messages), R-18 (content script stores nothing, sends only to the background, ESLint keeps storage/consent/sync/auth out of its imports). |
| BAC-8 code | `decideCapture(url, type)` returns `{ uid, epoch }`; `savePendingIf(epoch, ...)` refuses when consent, pause or exclusions changed since the check (epoch) or the account changed (uid); `isYouTubeSender` accepts only `https://www.youtube.com` tabs today. |
| `openapi.yaml` (BAC-16, BAC-39) | `Platform` already has `WEB`, `ContentType` has `ARTICLE`, `EngagementMetric` has `DWELL` and `SCROLL_DEPTH`; `EngagementEventFields` has `activeDwellSeconds` and `scrollDepthRatio`. `platformItemId` is only required for `YOUTUBE`. URL normalization: strip query and fragment before upload. `description`: the page's meta description, if any; never page text. Same normalized URL captured again → server adds the events to the existing item and updates `lastCapturedAt` (BAC-33 R-17). **No contract change is needed.** |
| `lib/types.ts` | Mirrors the contract: `Platform = 'YOUTUBE' \| 'WEB'`, `ContentType` includes `ARTICLE`, metrics include `DWELL` and `SCROLL_DEPTH`. |

### What the request missed

1. **The probe sits in `poc/` and knows nothing about pages, consent or navigation.** It needs a content script around it that asks the background first, follows in-page navigation, reads metadata and sends one item.
2. **Chrome's `sender.url` doesn't follow in-page navigation** (BAC-8 R-3), but it can't leave the origin either: `history.pushState` is same-origin only. So the background can check that the item's URL has the sender tab's origin, which BAC-8 couldn't use for YouTube.
3. **Meta tags on single-page sites go stale.** After an in-page navigation, `og:*`, `meta[name=description]` and `link[rel=canonical]` can still describe the first page (BAC-8 R-12 found the same on YouTube).
4. **Search-result pages leak search terms through the title.** Stripping the query (URL normalization) is not enough when the title reads "climate grief therapy - Google Search".
5. **The extension's own dashboard, API and Firebase sign-in pages would be captured** as articles if the user reads them long enough.
6. **Incognito.** The manifest has no `incognito` key today; Chrome's default (`spanning`) still lets the user enable the extension in incognito, where it would then run.
7. **Install warning.** A content script on every http/https page makes Chrome show "Read and change all your data on all websites", which the privacy notice must explain.

## 3. In scope

- A content script `entrypoints/article.content.ts` on all http/https pages except YouTube, top frame only.
- A small page module `lib/webpage/page.ts`: the only code that reads a web page's metadata (title, canonical URL, description).
- Moving the BAC-9 probe from `poc/` into `lib/webpage/` so production code imports it, unchanged in behaviour.
- The background: `capture-check` and a new `capture-article` message for `ARTICLE`, the sender check widened to the article script, the shape and rule re-check, and the save through `savePendingIf`.
- URL rules for articles: normalization, YouTube hosts, search-result pages, the extension's own origins.
- Manifest changes (content script, `incognito: "not_allowed"`) and their tests.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Classifying pages (article vs. shop vs. forum) | Later; Decision 1 treats any qualifying page as `ARTICLE` |
| Page body text, readability extraction, screenshots | Never (BAC-39: only title and description) |
| A scroll-pattern classifier on the trace | BAC-7 R-10 future work; the trace stays in memory |
| The real-article checks of the probe itself (BAC-9 R5, R6) | BAC-9; this spec's manual checks are about capture, not threshold tuning |
| Iframes, PDFs opened in the browser viewer, `file://` pages | Later, if needed |
| Editing `excludedSites` in the popup | Privacy settings issue (later) |
| Privacy notice wording for the install warning | BAC-30 (follow-up, Decision 8) |
| Browse endpoints to list captured articles | BAC-41 (merged); the manual check uses its `GET /v1/items` and the dashboard list |
| Uploading | Already done by BAC-32's sync |

## 5. Requirements

### When to capture

- **R-1** An article is saved only when all of these hold at the moment it is saved: a user is signed in, consent is active and its `allowedTypes` include `ARTICLE`, tracking is not paused, and the URL is allowed (R-2). The background checks this with `decideCapture(url, 'ARTICLE')` before the page is observed and again inside `savePendingIf` when saving. The background's answer is authoritative; the content script's own URL checks only save work.
- **R-2** A URL is allowed for an article when it passes `isUrlAllowed` (BAC-8 R-2: `excludedSites` hosts and subdomains, never-captured first path segments) **and** its host is not `youtube.com` or a subdomain (Decision 6) **and** it is not a search-result page (R-3, Decision 7) **and** its origin is not one of the extension's own origins: the dashboard, the API or the Firebase Authentication domain (Decision 10).
- **R-3** Search-result pages are never captured: `google.<tld>/search`, `www.bing.com/search`, `duckduckgo.com/` with a query, `search.yahoo.com/search`, `www.ecosia.org/search`, `www.startpage.com/sp/search` and `www.startpage.com/do/search`, `search.brave.com/search`. The list lives in one constant in `lib/urlRules.ts` and is checked on the URL before its query is stripped.
- **R-4** Before observing a page, the content script asks the background (`capture-check` with `contentType: 'ARTICLE'`) and gets `{ allowed, uid, epoch }`. If not allowed, it observes nothing; while the page stays visible and the user gives input, it asks again at most every 5 s, so consenting or resuming tracking takes effect without a reload.
- **R-5** No capture in incognito: the manifest declares `incognito: "not_allowed"`, and the background also refuses any capture message whose `sender.tab.incognito` is true (Decision 5).

### Measuring (BAC-7 R-6 to R-10, BAC-9 R1, R2, R7)

- **R-6** The page is measured with the BAC-9 probe and rule `web-dwell-scroll-v1` as they are (Decision 9): active dwell only while visible, focused and with trusted input in the last 30 s; scroll depth only from scrolls the user made; a hidden or idle tab adds nothing. *Changed by BAC-78 (2026-11-25):* events are now made with rule `web-dwell-scroll-v2` (same thresholds; on infinite-scroll pages depth is measured within the article being read); events already stored keep v1.
- **R-7** The page qualifies the first time the probe's snapshot reports `qualified: true` (`activeDwellSeconds ≥ 30` and `scrollDepthRatio ≥ 0.25`). Nothing is sent before that.
- **R-8** The probe's ~1 Hz scroll samples stay in the content script's memory and are discarded with the probe. They are never put in a message, stored or uploaded.

### Navigation and repeats

- **R-9** Each page instance is measured separately. A page instance starts on load and on every in-page navigation to a different normalized URL (R-13); the content script then stops the old probe, drops its measurement and starts a new one. A change of only the fragment or query keeps the measurement (same normalized URL). In-page navigation is detected without touching the page's own scripts: `popstate`, `hashchange` and a check of `location.href` on the probe's 1 s tick. *Changed by BAC-78 (2026-11-25):* when the site rewrites its URL with `replaceState` while an `<article>` is at the window centre, the measurement no longer ends; from then on each article is measured on its own. Back, forward and `pushState` are told from a rewrite by the history entry key; see `docs/specs/BAC-78-article-scroll-depth/`.
- **R-10** Each normalized URL is sent at most once per page load (Decision 3): the content script remembers the URLs it sent until the page is unloaded, so going back and forth between two in-page URLs doesn't send them twice. A reload or a later visit is a new page load and sends again with a new `clientItemId`; the server merges it into the existing item and updates `lastCapturedAt` (BAC-33). Each save gets its own `clientItemId` from `savePendingIf`.
- **R-11** If the background answers `stale` (consent, pause, exclusions or the account changed since the check), the measurement is discarded and nothing is stored (Decision 4). The content script asks again (R-4) and, if allowed, starts a new measurement from zero. If it answers `{ saved: false }` without `stale`, that URL is done for this page load. If the send fails or gets no usable answer, it is tried again no sooner than 5 s later, with the same measured values.

### What is captured

- **R-12** The item is: `platform = WEB`, no `platformItemId`, `sourceUrl` (R-13), `title` (R-14), optional `description` (R-15), `contentType = ARTICLE`, `capturedAt` (when it qualified), and exactly two events, both with `occurredAt` = qualification time and `ruleVersion = web-dwell-scroll-v1` (*changed by BAC-78, 2026-11-25:* `web-dwell-scroll-v2` from that version on):
  - `metric = DWELL`, `observedValue = activeDwellSeconds`, `thresholdValue = 30`, `activeDwellSeconds`;
  - `metric = SCROLL_DEPTH`, `observedValue = scrollDepthRatio`, `thresholdValue = 0.25`, `scrollDepthRatio`.
- **R-13** `sourceUrl` is the page's URL normalized as the contract says: `http(s)` only, query and fragment removed. The `link[rel=canonical]` URL is used instead only when it is an absolute http(s) URL with the same origin as the page, and only before any in-page navigation has happened (Decision 2). The result must be at most 2048 characters, otherwise nothing is captured.
- **R-14** `title` is `og:title`, else `document.title`, with whitespace collapsed, trimmed and cut to 1000 characters. After an in-page navigation only `document.title` is used (meta tags may describe the first page). If no title can be read, nothing is captured (Decision 9).
- **R-15** `description` is `og:description`, else `meta[name="description"]`, trimmed and cut to 5000 characters; omitted when empty, and omitted after an in-page navigation.
- **R-16** The content script reads nothing else from the page: only `document.title`, `location`, `meta[property="og:title"]`, `meta[property="og:description"]`, `meta[name="description"]`, `link[rel="canonical"]`, plus the visibility, focus, input, scroll position and geometry the probe already uses. No body text (`textContent`, `innerText`, `innerHTML`, selection), no form values, no screenshots or canvas reads.

### Background checks

- **R-17** The background accepts `capture-check` (article) and `capture-article` only from this extension's own article content script: `sender.id` is the extension, `sender.tab` is set and not incognito, `sender.url` is http(s) and not on a YouTube host. YouTube messages keep the BAC-8 check (`www.youtube.com` only). A tab may still only send capture messages.
- **R-18** Before saving, the background checks the item's shape: R-12's fields and types, `platform`/`contentType` as given, no `platformItemId`, a normalized `sourceUrl` with the same origin as `sender.url` (see section 2, point 2) that passes R-2, title 1–1000 and description ≤ 5000 characters, exactly one `DWELL` and one `SCROLL_DEPTH` event with finite values, `scrollDepthRatio` in `[0, 1]`, valid dates. It then checks the rule itself (`activeDwellSeconds ≥ 30` and `scrollDepthRatio ≥ 0.25`) and stores the events with thresholds and rule version it set itself, not the sender's. A message that fails any check is refused.
- **R-19** The save goes through `ExtensionStorage.forAccount(uid).savePendingIf(epoch, ...)`, which re-checks consent for `ARTICLE`, pause and R-2 inside the same locked step that writes. A changed epoch or account gives `{ saved: false, stale: true }` and nothing is stored.

### Code, permissions and privacy

- **R-20** All code that reads a web page's metadata lives in `lib/webpage/page.ts`. The probe and adapter move to `lib/webpage/` without behaviour changes; the BAC-9 tests move with them and still pass.
- **R-21** The article content script matches `http://*/*` and `https://*/*`, excludes `*://*.youtube.com/*`, runs in the top frame only, at `document_idle`. Browser-internal pages (`chrome://`, `chrome-extension://`, the Web Store, `file://`) are not matched. No new `permissions` (still `storage`, `identity`, `alarms`); the YouTube script is unchanged.
- **R-22** The article content script and its modules store nothing and send nothing except to the extension's background. The BAC-8 ESLint rule is extended to the new files so they can't import storage, consent, capture rules, sync or auth.
- **R-23** Development builds may log decisions to the tab's console (`[TopicTrail]`), never the title, description or URL. Production builds log nothing.
- **R-24** Names follow the class diagram: the article script is a `ContentCaptureScript`, the rule check is `EngagementDetector`. `ARTICLE` and `WEB` already exist in the class diagram and schema, so no diagram change is expected; if the diagram lacks the dwell/scroll rule on `EngagementDetector`, it is added in the same pull request with a changelog entry.
- **R-25** `npm run lint`, `compile`, `test` and `build` pass (CI).

## 6. Decisions (confirmed by Habib on 2026-11-24 in pull request #59)

1. **Any qualifying page is an `ARTICLE`.** The rule measures reading, not page kind; classifying pages would need page text or a site list. Rejected: only pages with `og:type=article` (many blogs and docs don't set it).
2. **Canonical URL only same-origin, and only before any in-page navigation** (R-13). A cross-origin canonical could make one site's page claim another site's URL and pass a different exclusion check; after an in-page navigation the tag may still name the first page. The same staleness rule drops `og:title` and the description after an in-page navigation (R-14, R-15). Rejected: always use the canonical; never use it.
3. **Send once per URL per page load** (R-10). A reload or a later visit sends again and the server merges it, updating `lastCapturedAt`. Rejected: remember sent URLs across page loads in extension storage (that would be a local browsing history).
4. **A stale answer discards the measurement** (R-11). The permission state the page was measured under is gone; a new measurement starts from zero if capture is allowed again. Rejected: re-send the old measurement after a fresh check.
5. **Incognito: manifest `incognito: "not_allowed"` plus a background `sender.tab.incognito` check** (R-5, R-17). The manifest key stops the user from enabling it there; the background check covers a manifest mistake.
6. **All of `*.youtube.com` is excluded** from the article script (R-2, R-21), not only `www`: YouTube Music, mobile web and channel pages are not articles and BAC-7 R-11 gives YouTube to the video rule.
7. **Search-result pages are never captured** (R-3), because their titles contain the search terms. Checked in the extension only; adding them to the contract's *Pages never captured* list so the server also rejects them is a possible follow-up, not part of this issue.
8. **Accept the "all websites" install warning.** Capturing articles needs a content script everywhere; no `tabs` or `scripting` permission is added. Follow-up for BAC-30: the privacy notice explains the warning and what is (and isn't) read.
9. **BAC-7 values as they are**: 30 s, 25 %, 30 s idle, `web-dwell-scroll-v1`. If they change after BAC-9's real-article checks, that is a new rule version, not an edit of this one. *BAC-78 (2026-11-25) did this for the depth definition: rule `web-dwell-scroll-v2`.* **No title means no capture** (R-14), as for videos (BAC-8 R-11).
10. **The extension's own origins are never captured** (R-2): the API (`WXT_API_BASE_URL`), the dashboard (a new `WXT_DASHBOARD_URL`) and `https://` + the Firebase Authentication domain (`WXT_FIREBASE_AUTH_DOMAIN`, already a build variable). All three come from the build's environment, so a local or staging dashboard is excluded too. In production this gives `https://topictrail.web.app` (dashboard and API share it) and `https://topictrail.firebaseapp.com` (Firebase's second default Hosting domain, which also serves the sign-in pages). Unset or invalid values add nothing. Rejected: rely on the user adding them to `excludedSites`; hardcode the production domains (a staging project would not be covered).

### Open questions, answered (2026-11-24)

- **New `WXT_DASHBOARD_URL` build variable:** yes, as in Decision 10. `topictrail.firebaseapp.com` is excluded too, via `WXT_FIREBASE_AUTH_DOMAIN`.
- **Search-result pages in the contract's *Pages never captured* list:** not in this issue; a follow-up (Decision 7).
- **5 s re-check after a not-allowed answer:** kept (R-4). It only runs on user input while the page is visible.

### Known limitation

The search-page list (R-3) covers the named engines only. Other hosts of the same engines (for example `bing.com` without `www`, `html.duckduckgo.com`) and a site's own search pages (shops, wikis) can still put search terms in a captured title. Accepted for the MVP and noted for the report's limitations; the list is one constant and `excludedSites` covers anything the user names.
