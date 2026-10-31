# Extension

The Chrome extension that captures YouTube videos and web pages the user engaged with and uploads them to the server.

**Stack:** WXT + React + TypeScript.

Design: `SyncClient` and the capture classes in `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`. So far it is the privacy shell (BAC-26): consent screen, tracking toggle and toolbar badge, and a local queue for pending items. There is no capture or upload code yet.

## Commands

Needs Node.js 24.

```sh
npm install        # once, and after pulling dependency changes
npm run dev        # opens Chrome with the extension loaded; reloads on save
npm run lint       # ESLint
npm run compile    # TypeScript type check
npm test           # Vitest
npm run build      # production build in .output/chrome-mv3/
```

CI runs lint, compile, test and build on every pull request.

## Structure

```
lib/                 plain TypeScript, no React (ESLint enforces it)
  extensionStorage.ts  settings cache + pending queue in chrome.storage.local
  consentManager.ts    requestOptIn, isAllowed, revoke
  badge.ts             toolbar "ON" badge
  consentVersion.ts    CONSENT_VERSION and placeholder consent text (until BAC-30)
entrypoints/
  background.ts        keeps the badge in step with the settings
  popup/               consent screen, main screen (toggle, privacy link, withdraw warning)
  privacy/             placeholder page behind "Privacy settings"
```

## Try it

`npm run build`, open `chrome://extensions`, turn on Developer mode, **Load unpacked** and pick `.output/chrome-mv3`. Tracking starts paused; the manual checks are in `docs/specs/BAC-26-extension-skeleton/validation.md`.
