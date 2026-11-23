# Dashboard

The web app where users browse captured items by topic, search them, read summaries and manage their privacy settings.

**Stack:** React + Vite, hosted on Firebase Hosting; login with Firebase Authentication.

Design: `WebApp` and related classes in `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`.

The current skeleton signs in with Google through Firebase Authentication and requests the signed-in user's first page of captured items from `GET /v1/items`. Titles render as React text nodes. Search, topics, detail views, pagination and privacy controls are not implemented yet.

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
npm test           # Vitest
npm run build      # type check + production build in dist/
```

CI runs lint, test and build on every pull request.
