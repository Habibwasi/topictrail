# Extension

The Chrome extension that captures YouTube videos and web pages the user engaged with and uploads them to the server.

**Stack:** WXT + React + TypeScript, Firebase Authentication (`firebase/auth/web-extension`).

Design: `SyncClient` and the capture classes in `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`. So far: the privacy shell (BAC-26), sign-in and upload (BAC-32), YouTube capture (BAC-8) and article capture with the BAC-9 dwell/scroll rule (BAC-49). The user signs in first, then consents, then turns tracking on; each account's queue is uploaded only to that account.

## Commands

Needs Node.js 24.5 or newer in the 24 LTS line (tests use its native LockManager).

```sh
npm install        # once, and after pulling dependency changes
npm run dev        # opens Chrome with the extension loaded; reloads on save
npm run lint       # ESLint
npm run compile    # TypeScript type check
npm test           # Vitest
npm run build      # production build in .output/chrome-mv3/, then checks it has no dev-only test-token code
```

CI runs lint, compile, test and build on every pull request.

## Configuration

Copy `.env.example` to `.env.local` (git-ignored) and fill in what you have. Without values the extension still builds, but sign-in and upload stay off and the popup says so.

- `WXT_API_BASE_URL`: the API. `https` only; `http://localhost` / `127.0.0.1` work in `npm run dev`.
- `WXT_FIREBASE_*` and `WXT_GOOGLE_OAUTH_CLIENT_ID`: real Google sign-in with the Firebase project `topictrail` (BAC-32 `requirement.md` section 6). Ask Habib for the values; your Google account must be a test user.
- `WXT_DASHBOARD_URL`: the dashboard origin; pages on it, on the API origin and on `https://` + `WXT_FIREBASE_AUTH_DOMAIN` (e.g. `topictrail.firebaseapp.com`) are never captured as articles (BAC-49 Decision 10).
- `WXT_EXTENSION_KEY`: fixes the extension ID so the OAuth redirect URI `https://<id>.chromiumapp.org/` is stable.
- `WXT_DEV_TEST_ID_TOKEN`: `npm run dev` only. Signs in with this Firebase ID token instead of Google. Production builds never contain it.

### Production build (against the deployed API, BAC-54)

The deployed API is reached through the dashboard's origin, `https://topictrail.web.app`, because Hosting sends `/v1/**` to Cloud Run. Put the production URL in `.env.production.local`, which is git-ignored and used only by `npm run build`, so `.env.local` can keep pointing at your local server:

```sh
# .env.production.local
WXT_API_BASE_URL=https://topictrail.web.app
```

Then:
1. Run `npm run build`. The manifest's `host_permissions` become `https://topictrail.web.app/*`, and the build check confirms there is no test-token code.
2. In Chrome, open `chrome://extensions`, turn on Developer mode, then choose **Load unpacked** → `.output/chrome-mv3`. Turn off any development copy first: with the same `WXT_EXTENSION_KEY`, both have the same ID.

The Firebase values and the extension key are the same as in development.

## Structure

```
lib/                   plain TypeScript, no React (ESLint enforces it)
  extensionStorage.ts    per-account storage (local:acct:<uid>:…): settings, queue, consent, failed items, sync state
  consentManager.ts      requestOptIn, isAllowed, revoke
  auth.ts                sign-in, sign-out, account switch, restore after restart
  firebaseBackend.ts     launchWebAuthFlow + Firebase signInWithCredential
  googleOAuth.ts         Google URL and ID-token check for launchWebAuthFlow
  devTokenBackend.ts     dev-only test-token sign-in
  syncClient.ts          SyncClient: uploadPending, fetchSettings, sendConsent, checkConsent, updateSettings; a consent withdrawal made in the dashboard is picked up on the next sync (BAC-59)
  syncScheduler.ts       when syncs run, backoff, one sync at a time
  engagement.ts          EngagementDetector rule: WatchTracker, isEngaged (watch ratio + 5 s gate), buildVideoItem
  urlRules.ts            excluded sites, never-captured paths, YouTube video IDs, article URL rules (pure, used by the content script)
  captureRules.ts        isCaptureAllowed: signed in, consent, tracking on, URL allowed
  captureHandler.ts      background side of capture: re-checks and saves YouTube and article items
  contentCaptureScript.ts  ContentCaptureScript: measures one video, sends it once it qualifies
  articleCapture.ts      ContentCaptureScript for web pages: measures the page, or each <article> on infinite-scroll pages, and sends each once it qualifies (BAC-49, BAC-78)
  youtube/page.ts        the only code that knows YouTube's page (selectors, classes, events)
  webpage/page.ts        the only code that reads a web page's metadata (title, canonical, description)
  webpage/engagementProbe.ts, browserAdapter.ts  the BAC-9 dwell/scroll probe (rule web-dwell-scroll-v2: depth within the <article> being read, BAC-78)
  privacySettings.ts     host rules for excluded sites, the site-change merge, the video-rule clamp (BAC-48)
  reminders.ts           tracking reminders: when one is due and the notification text (BAC-48)
  config.ts, apiTypes.ts, messages.ts, badge.ts, consentVersion.ts
entrypoints/
  background.ts          sign-in, sync triggers (alarms, start-up, new items), badge, capture messages
  youtube.content.ts     content script on https://www.youtube.com/*
  article.content.ts     content script on http(s) pages except YouTube, top frame only (BAC-49)
  popup/                 sign-in, switch warning, consent, main screen (toggle, scope, sync status, failed items, "Don't capture <host>")
  privacy/               the privacy page: tracking, consent, excluded sites, video rule, reminders, account data (BAC-48)
test/
  mockApi.ts             in-memory API that follows docs/design/api/openapi.yaml
  openapi.ts             request-body validators built from the same spec
scripts/
  check-production-build.mjs
```

## Try it

Against the mock API (no server or Firebase project needed):

```sh
npm run mock-api   # test/mockApi.ts on http://127.0.0.1:4010; validates bodies against openapi.yaml
# .env.local: WXT_API_BASE_URL=http://127.0.0.1:4010 and WXT_DEV_TEST_ID_TOKEN=<any JWT with a user_id claim>
npm run dev
```

Sign in, agree, turn tracking on, and use **Add a test item** (development builds only). The mock prints each request's method, path and status; type `o` + Enter in its terminal to take it offline and back without losing its data. `npm run dev` keeps its Chrome profile in `.wxt/chrome-data`, so sign-in and data survive a restart; delete that folder for a fresh start. `npx @stoplight/prism-cli mock ../docs/design/api/openapi.yaml` also works for checking request shapes, but it answers with the spec's fixed examples, so the queue never empties there. The manual checks are in `docs/specs/BAC-32-extension-sign-in-and-upload/validation.md` (and BAC-26's for the privacy shell).

### YouTube capture (BAC-8)

With tracking on, watch a video on `www.youtube.com`: once at least 10% of it (the `engagementThreshold`) and at least 5 s (`continuationTimeSec`, or the whole video if shorter) were watched, it appears in the pending count. Only time while the video plays, the tab is visible and no ad shows counts; jumps over 2 s are seeks and don't count; live streams are never captured. Captured: title, `watch?v=` URL, video ID, the description when it can be shown to belong to the video (meta tag on direct load, the watch page's description box after in-app navigation, BAC-72), and one `WATCH_RATIO` event. Never transcripts, comments or page text. The manual checks are in `docs/specs/BAC-8-youtube-capture/validation.md`.

### Privacy page and reminders (BAC-48)

"Privacy settings" in the popup, or a click on a reminder, opens `privacy.html`. Changes there take effect on the device at once, offline too, and reach the server at the next sync. Excluding a site deletes that site's items still waiting on the device. The device keeps its site edits as an ordered list of adds and removes and replays them on the server's list, so offline edits from the extension and edits in the dashboard both survive. One gap is accepted: a dashboard edit that lands between the extension's `GET` and `PATCH` of the same sync is overwritten (BAC-48 Decision 9).

Permissions added by BAC-48: `activeTab`, so the popup can read the active tab's host for "Don't capture <host>" (Chrome shows no extra warning for it), and `notifications`, for the reminder Chrome shows while tracking is on (weekly by default; daily or every 30 days on the page). Reminders are checked on the 5-minute sync alarm and at browser start; none is shown while tracking is paused or without consent. The extension still has no `tabs` or `scripting` permission. The manual checks are in `docs/specs/BAC-48-extension-privacy-settings/validation.md`.

Storage writes use one named Web Lock across extension pages and the service worker. The YouTube content script stores nothing: it sends its result to the background, which re-checks consent, pause, excluded sites and the rule before saving (ESLint keeps storage modules out of the content script's code). Renewing consent always pauses tracking, and the badge requires a signed-in account, current consent and an enabled toggle.
