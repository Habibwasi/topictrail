# Dashboard – Change log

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
