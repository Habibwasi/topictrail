# Dashboard

The web app where users browse captured items by topic, search them, read summaries and manage their privacy settings.

**Stack:** React + Vite, hosted on Firebase Hosting; login with Firebase Authentication.

Design: `WebApp` and related classes in `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`.

The current skeleton signs in with Google through Firebase Authentication and requests the signed-in user's first page of captured items from `GET /v1/items`. Titles render as React text nodes. Each row has a "Delete" button (`DELETE /v1/items/{itemId}`) that asks for confirmation and reloads the list afterwards. Topics, detail views and list pagination are not implemented yet.

## Search

The search form above the library list (BAC-60, spec in `docs/specs/BAC-60-dashboard-search/`) searches the user's items by meaning. It sends `GET /v1/items?q=…&mode=SEMANTIC&limit=25` when the user presses Enter or Search, not while typing. Results keep the server's order and show the passage that matched under each title; "Load more" follows `nextCursor` (a search returns at most 100 items). Clear returns to the newest-first list.

- Only semantic search exists. The API answers `422` for keyword and hybrid search until BAC-55, so the dashboard always sends `mode=SEMANTIC` and shows no mode switch.
- Items captured a moment ago have no embedding yet and don't appear in results; the empty state says so.
- The first search after the API starts loads the model and can take a few seconds; after 1 s the status says so.
- The search text stays in React state: it is never put in the address bar, browser history, storage, the console or an error message. Signing out or switching account clears it.
- `503 UNAVAILABLE` (model not loaded) ends the search and shows the list again. Other errors use the messages in `src/api.ts`.

Code: `src/search.ts` (request and response check), `src/SearchForm.tsx`, search state in `src/App.tsx`.

## Privacy page

The "Privacy" button in the signed-in header switches to the privacy page (BAC-59, spec in `docs/specs/BAC-59-dashboard-privacy-settings/`). There is no router: the view is state in `App`, and signing out or switching account always returns to the library and drops anything loaded for the previous account.

Pausing and resuming tracking are not on this page: they live only in the extension (BAC-59 Decision 12).

| Section | What it does | Calls |
|---|---|---|
| Excluded sites | Add a host or URL (normalized in the browser the way the server does), remove a site. Always sends the whole new list; at most 500 sites. | `PATCH /v1/settings { excludedSites }` |
| Consent | Shows the active consent, if any, and lets the user withdraw it. Giving consent stays in the extension. | `GET`/`DELETE /v1/consent` |
| Delete data | Delete items first captured in a range of local calendar days, or everything (the user types `DELETE` to confirm). | `POST /v1/items/delete` |
| Account | Email and "Member since" date, "Sign out". "Export my data" downloads one JSON file (unencrypted; nothing of it is kept or shown on the page). "Delete my account" asks for the account email (any case), refreshes the token, then deletes; `202`, a later `401` with code `ACCOUNT_DELETED`, or a refresh failing with `auth/user-token-expired`, `auth/user-disabled` or `auth/user-not-found` ends at "Your account was deleted." (signing out first if that account is still signed in; Firebase signs a deleted user out by itself on refresh). Any other `401` is a refused token: "Your session has ended. Sign in again.", nothing reported as deleted. A network error, another 2xx or an unknown 4xx/5xx shows "couldn't confirm" and the dialog stays open. | `GET /v1/me`, `GET /v1/export`, `DELETE /v1/account` |

Every change asks for confirmation in an in-page dialog first, and the page shows what the server returned, never what it sent. Error messages are chosen by the problem `code` (`src/api.ts`); a problem's `title`, `detail` and any response body are never shown or logged. If two tabs edit the excluded sites at the same time, the last change wins; each tab shows the list the server returned to it.

Each of these three endpoints has a switch in `src/features.ts`; while a switch is `false` the dashboard never calls that endpoint and shows the button disabled with the reason. `GET /v1/me` and `DELETE /v1/account` (BAC-42) are on. Export (`GET /v1/export`, BAC-44, PR #69) stays off until that pull request is on `main` (BAC-59 R-31); without `/v1/me` the account section uses the Firebase email.

Code: `src/api.ts` (request helper and error messages), `src/privacy.ts` (API calls, host normalization, day range), `src/ConfirmDialog.tsx`, `src/PrivacyPage.tsx`. Tests run with `TZ=Europe/Copenhagen` (set in `vitest.config.ts`) so the day-range tests give the same result on a UTC CI runner.

Copy `.env.example` to `.env.local` and fill in the Firebase web app configuration to enable sign-in. These are public Firebase client settings, not service-account credentials. The Firebase project must have Google sign-in enabled. Never add a service-account key to this app.

Firebase Hosting response headers are defined in `firebase.json`. The CSP permits the Firebase Authentication APIs and the Firebase/Google frames used by popup sign-in. The item API client requests the same origin under `/v1`. Hosting sends `/v1/**` to the Cloud Run service `topictrail-api` in `europe-west1` (BAC-54), so the browser never calls another origin and the CSP's `connect-src 'self'` covers the API. The API marks every `/v1` response `cache-control: private, no-store`, so Hosting's CDN doesn't cache it. Hosting has no catch-all rewrite, so a missing `/v1` route returns the API's 404 instead of the SPA HTML. `src/hostingConfig.test.ts` checks the rewrite and the headers. The list endpoint `GET /v1/items` is BAC-41; until it is deployed, the item list shows "Could not load captured items."

## Deploying (BAC-54)

The dashboard is live at **`https://topictrail.web.app`** (Firebase project `topictrail`, set in `.firebaserc`). You need the Firebase CLI, signed in with an account that has Firebase Hosting Admin on `topictrail`. `server/README.md` → "Deploying" lists the tools and access.

```sh
npm ci
npm run build                          # uses the Firebase web config from .env.local
firebase deploy --only hosting
```

`.env.local` must hold the `topictrail` web app config, because the build bakes it in. The rewrite targets the Cloud Run service by name, so deploy the API first when an API change and a dashboard change depend on each other.

**Check it worked:**

```sh
curl -sI https://topictrail.web.app/ | grep -iE 'content-security-policy|strict-transport|x-content-type'
curl -i https://topictrail.web.app/v1/does-not-exist   # the API's 404, application/problem+json, no-store
```

Then sign in on the site.

**Roll back:** go to the Firebase console → Hosting → Release history, and choose *Rollback* on the previous release. This only affects the dashboard files; the API is rolled back separately (`server/README.md`).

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
