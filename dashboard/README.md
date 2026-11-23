# Dashboard

The web app where users browse captured items by topic, search them, read summaries and manage their privacy settings.

**Stack:** React + Vite, hosted on Firebase Hosting; login with Firebase Authentication.

Design: `WebApp` and related classes in `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`.

The current skeleton signs in with Google through Firebase Authentication and requests the signed-in user's first page of captured items from `GET /v1/items`. Titles render as React text nodes. Each row has a "Delete" button (`DELETE /v1/items/{itemId}`) that asks for confirmation and reloads the list afterwards. Search, topics, detail views and pagination are not implemented yet.

## Privacy page

The "Privacy" button in the signed-in header switches to the privacy page (BAC-59, spec in `docs/specs/BAC-59-dashboard-privacy-settings/`). There is no router: the view is state in `App`, and signing out or switching account always returns to the library and drops anything loaded for the previous account.

| Section | What it does | Calls |
|---|---|---|
| Tracking | Pause or resume. The extension picks up a pause within 5 minutes. Resuming without active consent is refused by the server; the page says to give consent in the extension. | `PATCH /v1/settings { trackingPaused }` |
| Excluded sites | Add a host or URL (normalized in the browser the way the server does), remove a site. Always sends the whole new list; at most 500 sites. | `PATCH /v1/settings { excludedSites }` |
| Consent | Shows the active consent, if any, and lets the user withdraw it. Giving consent stays in the extension. | `GET`/`DELETE /v1/consent` |
| Delete data | Delete items first captured in a range of local calendar days, or everything (the user types `DELETE` to confirm). | `POST /v1/items/delete` |
| Account | Firebase email and "Sign out". "Export my data" and "Delete my account" are shown disabled with the reason. | none |

Every change asks for confirmation in an in-page dialog first, and the page shows what the server returned, never what it sent. Error messages are chosen by the problem `code` (`src/api.ts`); a problem's `title`, `detail` and any response body are never shown or logged. If two tabs edit the excluded sites at the same time, the last change wins; each tab shows the list the server returned to it.

Export (`GET /v1/export`, BAC-44) and account deletion (`DELETE /v1/account`, BAC-42) are switched off in `src/features.ts` until their endpoints are merged; while a switch is `false` the dashboard never calls that endpoint. `GET /v1/me` is behind the same file; until then the account section uses the Firebase email.

Code: `src/api.ts` (request helper and error messages), `src/privacy.ts` (API calls, host normalization, day range), `src/ConfirmDialog.tsx`, `src/PrivacyPage.tsx`. Tests run with `TZ=Europe/Copenhagen` (set in `vitest.config.ts`) so the day-range tests give the same result on a UTC CI runner.

Copy `.env.example` to `.env.local` and fill in the Firebase web app configuration to enable sign-in. These are public Firebase client settings, not service-account credentials. The Firebase project must have Google sign-in enabled. Never add a service-account key to this app.

Firebase Hosting response headers are defined in `firebase.json`. The CSP permits the Firebase Authentication APIs and the Firebase/Google frames used by popup sign-in. The item API client requests the same origin under `/v1`, but Hosting has no API rewrite because the repository server currently exposes only its health route and no verified Cloud Run target was available. Requests will fail until the server endpoint and an approved same-origin gateway/rewrite are implemented. Hosting has no catch-all rewrite, so a missing `/v1` route returns an error instead of the SPA HTML.

## Commands

Needs Node.js 24.

```sh
npm install        # once, and after pulling dependency changes
npm run dev        # local dev server at http://localhost:5173
npm run lint       # ESLint
npm run compile    # type check only
npm test           # Vitest
npm run build      # type check + production build in dist/
```

CI runs lint, test and build on every pull request.
