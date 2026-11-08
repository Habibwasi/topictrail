# BAC-27 – Dashboard skeleton: requirements

Linear: BAC-27. Companion files: `plan.md` and `validation.md`.

## Goal

Provide a small authenticated React + Vite dashboard that can list a signed-in user's captured items without treating captured text as markup.

## Sources

- Linear BAC-27 summary: React + Vite dashboard, Firebase login, plain-text item display and strict CSP.
- `docs/design/api/openapi.yaml`: Firebase bearer-token security, `GET /v1/items`, and the requirement that item titles are plain text.
- `docs/design/TopicTrail Tech Stack Options.docx` and repository `AGENTS.md`: Firebase Authentication and Firebase Hosting.

## Requirements

- **R-1** The dashboard uses Firebase Authentication with the enabled Google sign-in provider. Missing Firebase web configuration produces a clear setup state.
- **R-2** After sign-in, the dashboard requests `GET /v1/items?limit=50` with the current Firebase ID token as a bearer token.
- **R-3** Returned titles are rendered as text. Source links are rendered only for `http:` and `https:` URLs.
- **R-4** Account changes clear displayed items. A pending response for a prior account must not populate the current account's view.
- **R-5** Firebase Hosting configuration supplies a restrictive CSP and standard security headers. No broad SPA fallback may serve `index.html` for `/v1/**`.
- **R-6** No service-account key or captured-content fixture is committed.

## Scope limits

This is a frontend skeleton. Search, topics, detail views, pagination and privacy controls are out of scope. The server in the base revision exposes `/health` only; no production API target is specified. The client uses the same-origin `/v1` contract, but real item loading remains unavailable until the API and an approved same-origin gateway are implemented.
