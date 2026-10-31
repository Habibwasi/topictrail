# Extension

The Chrome extension that captures YouTube videos and web pages the user engaged with and uploads them to the server.

**Stack:** WXT + React + TypeScript.

Design: `SyncClient` and the capture classes in `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`. So far it is a starter project: a popup and an empty background script.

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
