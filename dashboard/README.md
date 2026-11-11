# Dashboard

The web app where users browse captured items by topic, search them, read summaries and manage their privacy settings.

**Stack:** React + Vite, hosted on Firebase Hosting; login with Firebase Authentication.

Design: `WebApp` and related classes in `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`.

The current skeleton signs in with Google through Firebase Authentication and requests the signed-in user's first page of captured items from `GET /v1/items`. Titles render as React text nodes. Search, topics, detail views, pagination and privacy controls are not implemented yet.

Copy `.env.example` to `.env.local` and fill in the Firebase web app configuration to enable sign-in. These are public Firebase client settings, not service-account credentials. The Firebase project must have Google sign-in enabled. Never add a service-account key to this app.

Firebase Hosting response headers are defined in `firebase.json`. The CSP permits the Firebase Authentication APIs and the Firebase/Google frames used by popup sign-in. The item API client requests the same origin under `/v1`, but Hosting has no API rewrite because the repository server currently exposes only its health route and no verified Cloud Run target was available. Requests will fail until the server endpoint and an approved same-origin gateway/rewrite are implemented. Hosting has no catch-all rewrite, so a missing `/v1` route returns an error instead of the SPA HTML.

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
