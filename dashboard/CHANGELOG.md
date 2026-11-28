# Dashboard – Change log

## 2026-11-28 — Development-only dependency updates (BAC-63)

**Who:** Samuel.

**Why:** The BAC-63 security review's `npm audit` listed moderate findings in `typescript-eslint` and `minimatch` (a ReDoS in glob matching), used only by the linter.

**What changed:** `package-lock.json` only: `npm audit fix` moved `typescript-eslint` and its packages from 8.72.1 to 8.74.0 and `minimatch` under them to 11.0.9. Every changed package is a development dependency; none is in the built bundle. The four high findings (`@grpc/grpc-js` under `firebase`) are unchanged: Firestore is not used and not in the bundle (see BAC-63 `findings.md`). Lint, tests and build pass.

**Backup:** Git history.

## 2026-11-25 — Search (BAC-60)

**Who:** Samuel; review fixes by Habib.

**Why:** BAC-60: search the library by meaning from the dashboard, the search half of the BAC-34 demo.

**What changed:** A search form above the library (`SearchForm.tsx`, search on submit), `search.ts` (`GET /v1/items?q=…&mode=SEMANTIC&limit=25` with a shape guard), results with the matched passage, Load more, Searching and slow-search status, the empty and error states, and delete from results re-running the search. The search text stays in React state only. Review fixes: a search that supersedes a list reload makes the list reload later (`listStale`), a plain `503` counts as unavailable, a Load more `422` hides Load more, and one status region in search view. See `docs/specs/BAC-60-dashboard-search/`.

**Backup:** Git history.

## 2026-11-24 — Privacy settings page (BAC-59)

**Who:** Samuel; review fixes by Habib.

**Why:** BAC-59: excluded sites, consent withdrawal and deletes from the dashboard. Pausing stays in the extension (spec Decision 12).

**What changed:** New privacy page (`PrivacyPage.tsx`, `ConfirmDialog.tsx`, `privacy.ts`), a Delete button per library row, one request helper (`api.ts`) used by `items.ts` too, and `features.ts` switches that keep export and account deletion disabled until BAC-44 and BAC-42 merge. Review fixes: `normalizeHost` refuses `@` without a scheme and anything but `http`/`https`; a withdrawal shows no consent as soon as the server confirmed it; `loadItems` keeps its earlier messages. See `docs/specs/BAC-59-dashboard-privacy-settings/`.

**Backup:** Git history.

## 2026-11-08 — Initial authenticated dashboard slice

**Who:** Samuel with Codex.

**Why:** Provide the first safe dashboard foundation for BAC-27.

**What changed:** Added Google Firebase Authentication, authenticated item loading, safe text/link rendering, a minimal library view and restrictive Hosting headers. The Hosting configuration intentionally has no catch-all rewrite; backend routing and live project testing remain prerequisites.

**Backup:** Git history.
