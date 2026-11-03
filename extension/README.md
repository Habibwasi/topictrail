# Extension

The Chrome extension that captures YouTube videos and web pages the user engaged with and uploads them to the server.

**Stack:** WXT + React + TypeScript, Firebase Authentication (`firebase/auth/web-extension`).

Design: `SyncClient` and the capture classes in `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`. So far: the privacy shell (BAC-26) and sign-in and upload (BAC-32). The user signs in first, then consents, then turns tracking on; each account's queue is uploaded only to that account. There is no capture code yet.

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
- `WXT_EXTENSION_KEY`: fixes the extension ID so the OAuth redirect URI `https://<id>.chromiumapp.org/` is stable.
- `WXT_DEV_TEST_ID_TOKEN`: `npm run dev` only. Signs in with this Firebase ID token instead of Google. Production builds never contain it.

## Structure

```
lib/                   plain TypeScript, no React (ESLint enforces it)
  extensionStorage.ts    per-account storage (local:acct:<uid>:…): settings, queue, consent, failed items, sync state
  consentManager.ts      requestOptIn, isAllowed, revoke
  auth.ts                sign-in, sign-out, account switch, restore after restart
  firebaseBackend.ts     launchWebAuthFlow + Firebase signInWithCredential
  googleOAuth.ts         Google URL and ID-token check for launchWebAuthFlow
  devTokenBackend.ts     dev-only test-token sign-in
  syncClient.ts          SyncClient: uploadPending, fetchSettings, sendConsent, updateSettings
  syncScheduler.ts       when syncs run, backoff, one sync at a time
  config.ts, apiTypes.ts, messages.ts, badge.ts, consentVersion.ts
entrypoints/
  background.ts          sign-in, sync triggers (alarms, start-up, new items), badge
  popup/                 sign-in, switch warning, consent, main screen (toggle, sync status, failed items)
  privacy/               placeholder page behind "Privacy settings"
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

Storage writes use one named Web Lock across extension pages and the service worker. Future content scripts must send writes to the background context; content-script web locks have the host page origin. Renewing consent always pauses tracking, and the badge requires a signed-in account, current consent and an enabled toggle.
