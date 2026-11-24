# BAC-59 – Dashboard privacy settings: plan

Requirements: `requirement.md` (R-1 … R-25). Proof: `validation.md`.
Estimate: 10 h (8 h dashboard, 2 h extension, step 7). Branch `samuel/bac-59-dashboard-privacy`, from `main`. Spec pull request first; the code follows once Habib has confirmed the decisions.
Each step ends with `npm run lint && npm run compile && npm test` green in `dashboard/` (and in `extension/` for step 7). Reuse the `loadItems` patterns (friendly messages, shape guards, stale-response guard in `App`); don't add a router, state library or UI kit.

## 1. Target layout

```
dashboard/src/
  api.ts                  new: apiRequest(idToken, path, init), ApiError { status, code }, messageFor(error, overrides) (R-15 to R-18, R-20)
  api.test.ts             new
  items.ts                uses apiRequest; same messages as today (R-20)
  privacy.ts              new: getSettings, updateSettings, getConsent, revokeConsent, deleteItem, deleteItems;
                          shape guards; normalizeHost, dayRangeToInstants, DEFAULT_EXCLUDED_SITES (R-2, R-4 to R-12)
  privacy.test.ts         new
  features.ts             new: EXPORT_AVAILABLE = false, ACCOUNT_DELETE_AVAILABLE = false, ME_AVAILABLE = false (R-13, R-14)
  ConfirmDialog.tsx       new: in-page dialog, Cancel focused, Escape cancels, optional typed phrase (R-3, R-11)
  PrivacyPage.tsx         new: tracking, excluded sites, consent, delete data, account sections (R-2 to R-14)
  PrivacyPage.test.tsx    new
  App.tsx                 Privacy link and view state; Delete button per row (R-1, R-9)
  App.test.tsx            + view reset on account switch, per-row delete
dashboard/README.md       privacy page, what is disabled and why
dashboard/CHANGELOG.md    entry
extension/lib/
  syncClient.ts           GET /v1/consent check, no re-send of synced consent, pause always pushed, resume only if the server is unchanged (R-22 to R-24)
  syncClient.test.ts      + the cases in validation.md
  extensionStorage.ts     withdrawnElsewhere() (locked: revoke + synced, pause, clear queue and failed list); server `updatedAt` seen when the pause choice was made (R-22, R-24)
  extensionStorage.test.ts +
extension/README.md, extension/CHANGELOG.md
```

`privacy.ts` holds the pure rules next to the API calls so they are tested without React. `DEFAULT_EXCLUDED_SITES` is copied from the `UserSettings.excludedSites` default in `openapi.yaml`, with a comment pointing there; it is only used for the extra line in R-7's confirmation.

## 2. Steps

### Step 1 – Request helper, test first (1 h)
`api.ts`: `apiRequest<T>(idToken, path, { method, body, guard })` → `fetch('/v1' + path, ...)` with the bearer header and `Content-Type: application/json` when there is a body. A thrown `fetch` becomes `ApiError('NETWORK')`. A non-2xx response: read `application/problem+json`, keep only `status` and `code` (never `title`, `detail`, `errors`), else status only. A 2xx body that isn't JSON or fails `guard` becomes `ApiError('BAD_RESPONSE')` (R-16). `204` returns `undefined`. `messageFor(error, overrides)` implements R-15; each call site passes its own messages for `NOT_FOUND`, `VALIDATION_FAILED` and the network case. Move `loadItems` onto it with overrides that keep today's three messages, so `items.test.ts` passes unchanged (R-20).

### Step 2 – Privacy client and rules, test first (1 h)
`privacy.ts`:
- `getSettings`, `updateSettings(partial)` (`PATCH`), `getConsent`, `revokeConsent` (`DELETE /v1/consent`), `deleteItem(id)`, `deleteItems({ from, to } | { all: true })`, each through `apiRequest` with a shape guard for `UserSettings`, `{ active }`, `{ deletedCount, archiveGeneration }`.
- `normalizeHost(input) → { host } | { error: 'invalid' }`: trim; if the input contains `://`, parse it as is and refuse unless `protocol` is `http:` or `https:`; otherwise refuse it if it contains `@`, and parse `'http://' + input`; a `URL` that throws is refused. Take `hostname` (lower-case ASCII, credentials, port, path, query, fragment gone), drop a trailing dot, check length and labels with the same regex as `_LABEL` in `server/app/sync/urls.py` (R-5). Scheme detection is the literal `://`, not a `scheme:` regex, so `example.com:8443` is read as host and port.
- `dayRangeToInstants(fromDay, toDay)` from two `YYYY-MM-DD` strings: `new Date(y, m - 1, d)` for the first day and the day after the last, `toISOString()`; error when a field is empty or `from` > `to` (R-10, Decision 5).
Tests run with a fixed time zone: set `TZ=Europe/Copenhagen` in `vitest.config.ts` (`test.env`) and confirm in this step that it applies in the worker; otherwise set it in the `test` script.

### Step 3 – Confirmation dialog (0.5 h)
`ConfirmDialog.tsx`: `role="dialog"`, `aria-modal`, labelled by its heading; props `title`, `body` (React nodes), `confirmLabel`, optional `requirePhrase`. "Cancel" gets focus on open; `Escape` cancels; the confirm button is disabled until `requirePhrase` is typed exactly and while `busy` is set. Not `window.confirm`, which can't hold a typed phrase or be styled, and is awkward to test. Not `<dialog>.showModal()`, which jsdom doesn't fully implement.

### Step 4 – Privacy page: tracking, excluded sites, consent (2 h)
`PrivacyPage.tsx` takes `user` (for `getIdToken`) and an `onItemsChanged` callback. On mount load settings and consent together with a `current` flag, as `App` does (R-1, R-2). One `pending` action at a time: the dialog opens with a description of the action; on confirm, run it, render the server's answer, set the status or alert (R-3).
- Tracking: state line and one button; resume's `CONSENT_REQUIRED` message (R-4).
- Excluded sites: add form with inline errors from `normalizeHost` and the duplicate check, disabled at 500; list with "Remove"; both send the full list and render the returned one (R-5 to R-7).
- Consent: active record or "none"; "Withdraw consent" when active, then render the returned settings and reload consent (R-8).

### Step 5 – Delete data (1.5 h)
- Range form with two `<input type="date">`, `dayRangeToInstants`, confirmation text from R-10, result message (R-10).
- "Delete all data" with `requirePhrase="DELETE"` (R-11).
- In `App.tsx`: a "Delete" button per row, a confirmation naming the title as text, `deleteItem`, then reload the list (R-9, R-19). Move the list loading into a `reloadItems()` function so both the row delete and the privacy page's `onItemsChanged` can call it (R-12). It keeps the stale-response guard that the `useEffect` has today: a `useRef` holds the uid of the signed-in user (set in `onAuthStateChanged`); `reloadItems` captures the uid when it starts and calls `setItems` only if the ref still holds it when the response arrives (R-25). The initial load uses the same function.
- After each delete: reload settings, call `onItemsChanged` (R-12).

### Step 6 – Account section, disabled controls, navigation (0.5 h)
- `features.ts` constants. Account section: Firebase email and "Sign out"; the `GET /v1/me` branch stays behind `ME_AVAILABLE` and is not written until PR #52 merges (R-13).
- Export and delete-account buttons, `disabled`, each with a visible reason linked by `aria-describedby`; no handler while their constant is `false` (R-14).
- `App.tsx`: `view: 'library' | 'privacy'` state, the "Privacy" / "Library" link in the header, reset to `'library'` in the `onAuthStateChanged` callback (R-1).

### Step 7 – Extension: respect changes made in the dashboard, test first (2 h)
- `extensionStorage.withdrawnElsewhere()`: like `withdrawConsent()` (one locked write for the account: pause, delete the queue and the "couldn't upload" list), but stores the consent as revoked **and** `synced: true`, so no `DELETE /v1/consent` is sent (R-22).
- `syncClient.checkConsent()`: `GET /v1/consent`; on `{ active: null }` call `withdrawnElsewhere()`. `syncAll` calls it after the consent step when the local consent is active and synced, and returns `null` (no upload) if it withdrew (R-22).
- `uploadPending` and `updateSettings`: on `CONSENT_REQUIRED`, call `checkConsent()` instead of setting `synced: false`; the error is still thrown so the backoff applies (R-23). `sendConsent` is unchanged: it only runs for an unsynced local consent.
- Settings push: `applyServerSettings` keeps the server's `updatedAt` in the sync state; when the user pauses or resumes, `settingsBaseUpdatedAt` is set to it together with `settingsDirty`. In `syncAll`, when dirty, `GET /v1/settings` first: a local pause is always sent with `PATCH`, and if `server.updatedAt !== settingsBaseUpdatedAt` the sync state also gets `pauseOverrodeRemote: true`, which the popup shows as R-24's notice and clears on resume, pause or close; a local resume is sent only if `server.updatedAt === settingsBaseUpdatedAt` or `settingsBaseUpdatedAt` is null (the device had not seen the server's settings yet), else the dirty flag is cleared and the server's value taken (R-24).
- Update BAC-32's `requirement.md` R-14, R-16 and R-17 with a pointer to R-22 to R-24 of this spec, and BAC-32's `CHANGELOG.md`.

### Step 8 – Documents (0.5 h)
- `dashboard/README.md`: the privacy page, what it calls, and that export and account deletion are disabled until BAC-44 and BAC-42.
- `extension/README.md`: a withdrawal or pause change made in the dashboard is picked up on the next sync.
- `dashboard/CHANGELOG.md`, `extension/CHANGELOG.md`, this folder's `CHANGELOG.md`, the top-level `CHANGELOG.md`.
- `OVERVIEW.md`: to-dos if open question 1 is not settled in review.

### Step 9 – Manual checks (1 h)
Run `validation.md` section 3 against Docker Compose with the dashboard dev server (`npm run dev`, Vite proxy to `localhost:8000`) and real Google sign-in; record results in this folder's `CHANGELOG.md`.

### Step 10 – Export, account details and account deletion (2 h, added 2026-11-24)

1. `api.ts`: `apiDownload(idToken, path)` returning `{ blob, filename }`, sharing the token header and `ApiError` mapping with `apiRequest`; `filename` parsed from `Content-Disposition` (`filename="…"` only, characters other than letters, digits, `.`, `-` and `_` dropped; fallback `topictrail-export.json`). Tests first.
2. `privacy.ts`: `exportData`, `getMe` (guard for `id`, `email`, `createdAt`), `deleteAccount` (status only: `202` or `401` → deleted, R-29; the body is not checked).
3. `PrivacyPage.tsx`: export button and status, anchor added to the document and the object URL revoked in a later task (R-26); account section from `getMe` (R-27); delete-account dialog with the email phrase fixed when it opens, `getIdToken(true)` before the request (R-28 to R-30). `ConfirmDialog` gets a case-insensitive option for the phrase.
4. `App.tsx`: `onAccountDeleted` sets a separate `notice` state, then signs out; the signed-out screen shows it; the auth listener leaves `notice` alone and the next sign-in clears it (R-29).
5. `features.ts`: `ME_AVAILABLE` and `ACCOUNT_DELETE_AVAILABLE` on; `EXPORT_AVAILABLE` per R-31.
6. Manual checks M19 to M25 against the Docker stack with real Google sign-in; for M22 use a throwaway Google account, since the deletion also deletes the Firebase account.

## 3. Risks

| Risk | Handling |
|---|---|
| PR #52 or BAC-44 change the account or export contract | Only disabled buttons and constants depend on them now; their behaviour is specified later (Decision 2). |
| Two tabs edit excluded sites at the same time; the last `PATCH` wins | Each change starts from the list last returned to that tab and the page shows what the server returned. Accepted for a single-user archive; noted in the README. |
| Client and server host rules drift apart | The server is authoritative (its `422` is shown, its returned list rendered). The bare-host examples from `server/tests/test_sync_urls.py` (`" MyBank.COM. "`, `bücher.example`, `-bad.com`, `a b.com`) are reused and must give the same result; URL-shaped inputs are browser-only and tested separately. Known difference: `ß` and a few other non-ASCII characters (IDNA 2003 on the server, UTS-46 in the browser); the page shows the server's form. |
| An older offline pause in the extension overrides a later resume in the dashboard | Accepted: errs towards not capturing, both UIs show paused, and the popup says the pause was applied over a change made elsewhere (R-24). The reverse, a stale resume undoing a pause, can't happen: a resume is pushed only if the server's settings are unchanged since the extension last saw them. |
| The extension misreads a server that lost its consent record as a withdrawal | That is the privacy-safe reading: the user is asked for consent again instead of the extension re-creating it silently (R-23). |
| Time-zone tests pass locally and fail in CI (UTC runner) | Fixed `TZ` for the test run (step 2); one test asserts the offset around the October daylight-saving change. |
| A pause from the dashboard reaches the extension up to 5 minutes later | Stated in the confirmation (R-4); the server-side fix is open question 1. |

## 4. Done means

All requirements pass the checks in `validation.md`, CI is green, the decisions are confirmed by Habib, and the change logs are written.
