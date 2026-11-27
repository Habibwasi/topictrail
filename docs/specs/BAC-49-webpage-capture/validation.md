# BAC-49 – Article capture with the BAC-9 rule: validation

How to prove each requirement in `requirement.md`. Unit tests cover the URL rules, the metadata readers, the background gates and the content-script logic; manual checks in real Chrome against the Docker stack cover what jsdom can't (real sites, tab switching, incognito, the queue reaching the server).

## 1. Commands (in `extension/`, same as CI)

```sh
npm run lint
npm run compile
npm test
npm run build
```

All four must pass (R-25).

## 2. Automated tests (vitest, synthetic data only)

### `lib/urlRules.test.ts`

| Test | Requirement |
|---|---|
| `articleSourceUrl('https://ex.com/a/b?utm=1#top', null)` → `https://ex.com/a/b` | R-13 |
| Same-origin canonical `https://ex.com/a` is used; a cross-origin canonical, a relative one and a `javascript:` one are ignored | R-13, Decision 2 |
| `ftp:`, `file:`, `chrome:` URLs and a URL over 2048 characters after normalization → `null` | R-13 |
| `isYouTubeHost`: `youtube.com`, `www.`, `m.`, `music.youtube.com` → true; `notyoutube.com` → false | R-2, Decision 6 |
| `isSearchResultPage`: each R-3 entry (including `www.google.de/search` and `duckduckgo.com/?q=x`) → true; `www.google.com/maps`, `duckduckgo.com/about` → false | R-3, Decision 7 |
| `isArticleUrlAllowed` is false for an excluded host and its subdomain, `/login/…`, a YouTube host, a search page, the dashboard origin, the API origin and the Firebase auth-domain origin; true for an ordinary article | R-2, Decision 10 |
| `ownOrigins` (`config.test.ts`): API URL, dashboard URL and auth domain `topictrail.firebaseapp.com` → `https://…` origins; unset or invalid values are skipped | Decision 10 |

### `lib/webpage/page.test.ts` (jsdom fixtures)

| Test | Requirement |
|---|---|
| Title: `og:title` wins over `document.title`; whitespace collapsed, trimmed, cut to 1000 | R-14 |
| Title after navigation: `document.title` only, even when `og:title` is present | R-14, Decision 2 |
| No `og:title` and empty `document.title` → `null` | R-14, Decision 9 |
| Description: `og:description`, else `meta[name=description]`, cut to 5000; empty → omitted; after navigation → omitted | R-15 |
| A fixture whose body contains a marker sentence: no reader result contains it | R-16 |
| Static check: the source of `page.ts`, `articleCapture.ts` and `article.content.ts` contains none of `textContent`, `innerText`, `innerHTML`, `outerHTML`, `getSelection`, `toDataURL`, `captureVisibleTab`, `.value` | R-16 |

### `lib/webpage/engagementProbe.test.ts`, `browserAdapter.test.ts` (moved from BAC-9)

| Test | Requirement |
|---|---|
| All existing BAC-9 tests pass unchanged after the move (hidden and idle time add no dwell; browser-made scrolls give no depth; trace ≤ 1 sample/s, in memory only) | R-6, R-8, R-20 |
| `onTick` is called once per 1 s timer tick and removed by `stop` | R-9 |

### `lib/captureHandler.test.ts` (extended to `ARTICLE`)

| Test | Requirement |
|---|---|
| Gate order for `capture-check` with `ARTICLE`: signed out → `SIGNED_OUT`; consent without `ARTICLE` (only `VIDEO`) → `NO_CONSENT`; paused → `TRACKING_PAUSED`; excluded host → `EXCLUDED`; all fine → `{ allowed: true, uid, epoch }` | R-1, R-4 |
| `capture-check` for a YouTube URL, a search page or the dashboard with `ARTICLE` → not allowed; existing `VIDEO` checks unchanged | R-2, R-3 |
| Valid `capture-article` → saved once, with `platform: 'WEB'`, `contentType: 'ARTICLE'`, no `platformItemId`, two events with thresholds `30` and `0.25` and `web-dwell-scroll-v1` (`web-dwell-scroll-v2` since BAC-78, 2026-11-25), even when the sender sent other thresholds or rule version | R-12, R-18 |
| Refused shapes: one event only; two `DWELL`; `scrollDepthRatio` 1.2 or `NaN`; title empty or 1001 characters; description 5001; a `platformItemId`; a URL with a query; `platform: 'YOUTUBE'` | R-18 |
| Below the rule: dwell 29 s or depth 0.24 → `{ saved: false }`, nothing stored | R-7, R-18 |
| Item URL on another origin than the sender tab → refused | R-18 |
| Epoch discard: check → pause tracking (or revoke consent, or add the site to `excludedSites`) → `capture-article` → `{ saved: false, stale: true }`, queue unchanged | R-11, R-19 |
| Account switched between check and save → `stale`, nothing in either account's queue | R-19 |
| Signed out between check and save → `stale`, nothing stored | R-1, R-19 |

### Sender checks (`captureHandler.test.ts`)

| Test | Requirement |
|---|---|
| `isArticleSender`: own ID + http(s) non-YouTube tab → true; other extension ID, no tab, `chrome://` URL, `www.youtube.com` URL, `incognito: true` tab → false | R-5, R-17 |
| `isYouTubeSender` refuses an incognito tab; otherwise unchanged | R-5, R-17 |
| Background routing: an article message from a YouTube sender and a video message from an article sender are both ignored | R-17 |

### `lib/articleCapture.test.ts` (fake page, fake probe, fake clock)

| Test | Requirement |
|---|---|
| Not allowed → no probe started; allowed after a later check (≥ 5 s, on input while visible) → probe starts | R-4 |
| Snapshot not qualified → nothing sent; first qualified snapshot → exactly one `capture-article`; later qualified snapshots → nothing more | R-7, R-10 |
| No title → nothing sent | R-14, Decision 9 |
| The message contains no scroll samples (checked on the serialized message) and the probe is stopped after a final answer | R-8 |
| In-page navigation to a new path → old probe stopped, measurement dropped, new probe; fragment-only or query-only change → same probe | R-9 |
| A → B → A in one page load, each qualifying → A and B sent once each | R-10 |
| A new page load (new instance) for the same URL sends again | R-10, Decision 3 |
| Answer `stale` → measurement dropped, a new check, a new probe from zero | R-11, Decision 4 |
| Answer `{ saved: false }` → URL done for this load; rejected send → one retry no sooner than 5 s later with the same values | R-11 |
| Canonical used before navigation, ignored after; title and description follow R-14/R-15 after navigation | R-13 to R-15 |
| Development logger receives no title, description or URL | R-23 |

### `manifest.test.ts`

| Test | Requirement |
|---|---|
| Content scripts are exactly `youtube.content.ts` and `article.content.ts`; the YouTube one matches only `https://www.youtube.com/*` | R-21 |
| Article script: `matches` `['http://*/*', 'https://*/*']`, `excludeMatches` `['*://*.youtube.com/*']`, not all frames | R-21, Decision 6 |
| `incognito` is `not_allowed`; permissions are still exactly `storage`, `identity`, `alarms` | R-5, R-21 |

### Lint

| Check | Requirement |
|---|---|
| `npm run lint` with the extended rule; a temporary import of `extensionStorage` in `articleCapture.ts` makes it fail (tried once, not committed) | R-22 |

## 3. Manual checks (Chrome, Docker Compose stack, dev token or test Google account)

Use only test pages or public articles the tester chose; no other person's browsing. Run the extension from this branch (`npm run dev`, `WXT_API_BASE_URL=http://127.0.0.1:8000`, `WXT_DASHBOARD_URL=http://localhost:5173`). "Listed" means the article appears in `GET /v1/items` (BAC-41, merged) and in the dashboard list; the counts come from `SELECT count(*) FROM content_items WHERE platform = 'WEB'` (and the same for `engagement_events` by metric) in the Compose database.

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Signed in, consent with `ARTICLE`, tracking on. Read a long article: scroll past a quarter, stay active ≥ 30 s. Sync. | One new `WEB`/`ARTICLE` row, one `DWELL` and one `SCROLL_DEPTH` event with thresholds 30 and 0.25; the stored URL has no query or fragment; the article appears in the dashboard list | R-1, R-7, R-12, R-13 |
| M2 | Open an article, scroll to 50 %, then switch tabs for 2 min and come back without input | Not captured until 30 s of active time are reached after returning | R-6 |
| M3 | Reload a half-read article without touching it (scroll restoration) and wait 60 s | Not captured | R-6, R-7 |
| M4 | Capture the same article again after a reload | Still one row; a second pair of events; `last_captured_at` moved | R-10 |
| M5 | Consent with `VIDEO` only; read an article fully | Row count unchanged; queue in the service worker's storage unchanged | R-1 |
| M6 | Pause tracking; read an article fully | Nothing stored or queued | R-1 |
| M7 | Add the article's host to `excludedSites` (via `PATCH /v1/settings`, then let the extension sync); read an article there | Nothing stored or queued | R-1, R-2 |
| M8 | Signed out; read an article | Nothing stored or queued | R-1 |
| M9 | Start reading (allowed), pause tracking after 20 s, keep reading past the rule, resume | Nothing stored for that measurement; after resuming, a new measurement starts from zero | R-11, R-19 |
| M10 | A Google search result page, a DuckDuckGo results page, a `www.youtube.com` channel page, the local dashboard, a page on the Firebase auth domain: read each ≥ 60 s with scrolling | Nothing captured; the article script doesn't run on YouTube (no `[TopicTrail]` article log) | R-2, R-3, R-21 |
| M11 | `chrome://extensions`: the incognito toggle | Not offered ("not allowed") | R-5 |
| M12 | A single-page site with in-page links (e.g. documentation): read page A, follow an in-page link to B, read B | Two items with their own URLs and titles; B has no description | R-9, R-14, R-15 |
| M13 | DevTools on the article tab, Network panel, during M1 | No request from the content script; only `chrome-extension://` messaging | R-22 |
| M14 | `docker compose logs api` after M1 to M12 | No titles, descriptions or article URLs | R-23 |
| M15 | Install the built extension | Chrome shows the "all websites" warning; noted for BAC-30 | Decision 8 |

## 4. Definition of done

- [x] Decisions in `requirement.md` confirmed by Habib (2026-11-24, PR #59)
- [x] All automated tests in section 2 written and passing
- [x] Manual checks run and recorded in `CHANGELOG.md` (2026-11-24, all passed)
- [x] `extension/README.md` describes the article script and `WXT_DASHBOARD_URL`
- [x] Feature and top-level `CHANGELOG.md` entries written
- [x] CI green
