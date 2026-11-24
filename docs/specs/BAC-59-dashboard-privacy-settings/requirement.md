# BAC-59 – Dashboard privacy settings: requirements

Linear: BAC-59 "Dashboard privacy settings" (8 h in Linear, 10 h with the extension changes in R-22 to R-24; assignee Samuel): pause, excluded sites, delete, export and delete account from the dashboard. Habib reviews this spec in the pull request before any code is written.
Builds on: BAC-27 (dashboard skeleton: Firebase sign-in, `loadItems` in `dashboard/src/items.ts`), BAC-33 (`GET`/`PATCH /v1/settings`, `GET`/`POST`/`DELETE /v1/consent`), BAC-43 (`DELETE /v1/items/{itemId}`, `POST /v1/items/delete`), all merged.
Builds on BAC-41 too (`GET /v1/items`, merged 2026-11-23, PR #57). Waits for: BAC-42 in PR #52 (`GET /v1/me`, `DELETE /v1/account`), BAC-44 (`GET /v1/export`, spec not written yet). See section 4.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

A signed-in user can see and change their privacy settings in the dashboard: pause or resume tracking, edit the list of excluded sites, withdraw consent, and delete one item, a date range or all their data. Export and account deletion are shown on the same page but stay disabled, with the reason, until their endpoints are merged. After every change the page shows what the server now holds.

Must never happen: a change sent before the user confirmed it; the page claiming a state the server doesn't have; a raw server error, problem `title`/`detail` or response body shown to the user; a captured title or URL sent anywhere by the dashboard, or written to the console; a delete-all started by a single click; one account's settings or items shown after switching to another account; a withdrawal or pause made in the dashboard undone by the extension.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-59 | Pause, excluded sites, delete, export and delete account from the dashboard. 8 h. |
| `docs/design/api/openapi.yaml` | `getSettings` (`UserSettings`: `trackingPaused`, `excludedSites` up to 500, `archiveGeneration` read-only, `updatedAt`); `updateSettings` is **`PATCH`**, only the fields sent change, `excludedSites` replaces the whole list, `403 CONSENT_REQUIRED` when `trackingPaused: false` is sent without active consent. `getConsent` → `{ active: ConsentRecord \| null }`; `revokeConsent` → settings after the change (paused, generation raised). `deleteItem` → `204` or `404 NOT_FOUND`; `deleteItems` → `{ deletedCount, archiveGeneration }`, exactly one of `ids`, `from`+`to` (with UTC offset, `from` < `to`), `all: true`. `getMe` → `User { id, email, createdAt }`; `deleteAccount` → `202 { deletionRequestedAt }`; `exportData` → JSON file download. `Problem`: clients branch on `code`, never on `title` or `detail`. |
| BAC-33 spec | R-5 (`PATCH` semantics), R-6 (server stores `excludedSites` trimmed, lower-case, without scheme, path or trailing dot, deduplicated; an invalid host is `422`), R-7 (unpausing without consent is `403`), R-10 (revoking pauses and raises the generation; not an error with no active consent). |
| `server/app/sync/urls.py` `normalize_host` | The server's host rule: IDNA to ASCII, at most 253 characters, every label a valid DNS label. |
| BAC-43 spec | R-4 (a range matches the first capture only, `[from, to)`), R-5 (`all` keeps the account, settings and consent history; deletes topics and summaries), R-6 (`404` for unknown or other users' items), Decision 2 (a `404` doesn't raise the generation). |
| `server/app/api/` on `main` | Implemented: `getSettings`, `updateSettings`, `getConsent`, `saveConsent`, `revokeConsent`, `uploadItems`, `deleteItem`, `deleteItems`, `searchItems` (`GET /v1/items`), `getItem`. **Not** implemented: `getMe`, `deleteAccount`, `exportData`. |
| Dashboard code (`App.tsx`, `items.ts`, tests) | One view, no router. `loadItems(idToken)` with friendly messages for an unreachable server, `401` and a non-JSON body; a shape guard on the response; titles rendered as React text; `App.test.tsx` checks that a late response for a previous account is dropped. Vite proxies `/v1` to `localhost:8000` in development. |
| Extension `lib/syncClient.ts`, `lib/extensionStorage.ts` | `syncAll`: consent first (`POST`/`DELETE` only when unsynced), then `PATCH` of an unpushed pause or `GET /v1/settings`, then upload only with active consent and tracking on. A `403 CONSENT_REQUIRED` on upload marks consent unsynced (re-sent next sync). `GET /v1/consent` is never called. `withdrawConsent()` pauses and deletes the queue in one locked step. |
| Class diagram v3 | `WebApp.openSettings()`; `PrivacyService.updateSettings`, `deleteItems`, `exportData`, `deleteAccount`; `ConsentManager.revoke()`. The arrow `WebApp` → server already reads "HTTPS: settings, delete, export". No diagram change needed. |

### What the request missed

1. **Settings are changed with `PATCH`, not `PUT`,** and `excludedSites` is sent as a whole list. Adding or removing one site means sending the full new list (R-6).
2. **The dashboard can't turn tracking on for a user without consent.** The server refuses with `403 CONSENT_REQUIRED` (BAC-33 R-7), and giving consent needs the consent text, which lives in the extension (BAC-30). The dashboard says so instead of failing silently (R-4).
3. **A pause set in the dashboard reaches the extension late.** The extension refreshes settings at browser start, when the popup opens, after uploads and every 5 minutes. Until then it keeps capturing; those uploads get `409 TRACKING_PAUSED`, stay in the queue and are uploaded once tracking is resumed, because pausing doesn't raise `archiveGeneration`. The page says the pause takes effect in the extension within 5 minutes (R-4). Whether pausing should also raise the generation is a server question for Habib, not part of this issue (open question 1).
4. **No count before a range delete.** `GET /v1/items` returns pages without a total, so the page can't say "this will delete 12 items" without paging through everything. The count is shown after the delete, from `deletedCount` (Decision 4).
5. **Users pick days; the API wants instants.** `from` and `to` need a UTC offset. A range picked as "1 to 7 October" has to become `[1 October 00:00, 8 October 00:00)` in the user's own time zone, then UTC (R-10, Decision 5).
6. **A range only matches the first capture** (BAC-43 R-4). An older video watched again inside the range stays. The confirmation has to say so, or "clear this week" looks broken (R-10).
7. **Per-item delete needs item IDs,** which only `GET /v1/items` (BAC-41) provides. That endpoint merged on 2026-11-23 (PR #57), so the per-item button is checked by hand like the rest (R-9, M8).
8. **The extension doesn't notice a withdrawal made in the dashboard, and can undo it.** The server raises `archiveGeneration` on withdrawal (BAC-33 R-10), but the queued items never reach the generation check: the server checks consent and pause first (`403`/`409`), and the extension doesn't upload while settings say paused. So the queue would stay on the device indefinitely. The extension never reads `GET /v1/consent`, so it keeps showing consent as active, and resuming there fails with `403`. Worse, a `403 CONSENT_REQUIRED` on upload makes the extension mark its consent unsynced and `POST` it again on the next sync (BAC-32 R-14, R-16), which silently reverses the withdrawal (GDPR Art. 7(3)). So this issue also changes the extension: it checks the server's consent and applies a withdrawal made elsewhere locally, and it never re-sends a consent the server already had (R-22, R-23).
9. **The extension can overwrite a pause or resume set in the dashboard.** A pause choice made in the extension while offline is pushed with `PATCH` on the next sync (BAC-32 R-17), even if the user changed it in the dashboard after that. The dangerous case is a stale resume turning tracking back on after a dashboard pause; that must not happen. When the two can't be ordered, paused wins (R-24).
10. **A disabled button can't show a tooltip to keyboard or screen-reader users.** The reason export and account deletion are unavailable is shown as visible text tied to the button, not only as a `title` tooltip (R-14).
11. **The server's host rule accepts only a bare host.** `normalize_host` doesn't strip a scheme, port, path or credentials (`https://mybank.com/x` and `user@x.com` are `422`), and it converts internationalized names with Python's IDNA 2003 codec, while the browser's `URL` parser uses UTS-46. The dashboard therefore reduces a pasted URL to a bare host itself, and can't promise exactly the server's form for a few non-ASCII characters (R-5, Decision 10).

## 3. In scope

- A privacy page in the dashboard, opened from the signed-in header, with four sections: tracking, excluded sites, consent, delete data; plus an account section.
- API client functions for the implemented settings, consent and delete endpoints, sharing one request helper with `loadItems`.
- A delete button on each row of the existing library list.
- Client-side normalization and validation of excluded-site entries (the server stays authoritative).
- Disabled export and delete-account controls with their reason.
- Extension changes so a withdrawal or pause change made in the dashboard is respected (R-22 to R-24), with their tests.
- The library list reload keeps its stale-response guard (R-25).
- Unit and component tests (Vitest, Testing Library, jsdom), dashboard and extension README and change logs.

## 4. Out of scope and dependencies

| Not here | Where it belongs |
|---|---|
| Export (`GET /v1/export`): what it contains, how the download works | BAC-44 (Samuel); this page shows a disabled button until it merges (Decision 2) |
| Account deletion (`DELETE /v1/account`) and `GET /v1/me` | BAC-42, PR #52; disabled button until it merges (Decision 2) |
| Search, filters and paging on the library list | BAC-41 (merged) and the search views |
| Giving or changing consent, consent text | Extension (BAC-32) and BAC-30 |
| Selecting several items and deleting them in one call (`ids` with more than one ID) | Later, with the search and topic views (Decision 3) |
| Engagement threshold and continuation time settings | Not in BAC-59; the contract allows them, the page doesn't show them |
| Raising `archiveGeneration` on pause | Server, if Habib agrees (open question 1) |
| Firebase Hosting rewrite to the API | Deployment (BAC-54) |

## 5. Requirements

### Page

- **R-1** When signed in, the header has a "Privacy" link next to "Sign out" that switches the view from the library to the privacy page and back, without a router (Decision 9). Signing out or switching account returns to the library view and discards everything loaded for the previous account; a response that arrives for a previous account is dropped, as the library already does.
- **R-2** Opening the privacy page loads `GET /v1/settings` and `GET /v1/consent` together and shows: whether tracking is paused, the excluded sites (in the order the server returned them, which is the order they were added; the page doesn't sort them), and the consent state (active, with its content types and date given; or none). While loading it shows a status line; if either request fails it shows a friendly message (R-17) and a "Try again" button, and no controls that act on the missing data.

### Confirmation and results

- **R-3** Every change asks for confirmation first, in an in-page dialog that says what will happen, with "Cancel" focused by default. Nothing is sent before the user confirms; "Cancel" and `Escape` send nothing. While a request runs, its controls are disabled so it can't be sent twice. After it finishes, the result is shown in a status line (`role="status"`) and errors in an alert (`role="alert"`), e.g. "Tracking paused.", "Deleted 3 items." A delete count of exactly 1 reads "Deleted 1 item."; any other count uses "items". (Decision 7.)

### Tracking

- **R-4** A pause/resume control shows the current state and changes it with `PATCH /v1/settings { trackingPaused }`. The page then shows the settings returned by the server. The confirmation for pausing says the extension picks it up within 5 minutes. If resuming is refused with `403 CONSENT_REQUIRED`, the page says "Give consent in the TopicTrail extension first, then resume tracking." and still shows tracking as paused.

### Excluded sites

- **R-5** An "Add site" field accepts a host (`example.com`, `example.com:8443`) or an `http`/`https` URL and reduces it to the bare host the server accepts: trim; if the input contains `://`, its scheme must be `http` or `https`, otherwise the entry is refused; if it has no `://`, it must not contain `@` (so `mailto:x@bank.com` or `user@bank.com` is refused, not read as `bank.com`) and is parsed as `http://` + input; then take the `URL` parser's host (lower-case, credentials, port, path, query and fragment dropped, internationalized name in ASCII) and drop a trailing dot. For ASCII hosts this equals the server's `normalize_host`; for a few non-ASCII characters (e.g. `ß`) the two IDNA versions differ, and the server's form is the one shown afterwards (R-6, Decision 10). The result must be a valid host name (each label 1 to 63 characters of letters, digits and hyphens, not starting or ending with a hyphen; at most 253 characters in total), otherwise the field shows "Enter a site like example.com." and nothing is sent. A host already in the list shows "example.com is already excluded." and nothing is sent. When the list has 500 entries, adding is disabled with the reason shown.
- **R-6** Adding sends `PATCH /v1/settings { excludedSites }` with the list last returned by the server plus the new host; removing sends that list minus the host. The page then shows the list the server returned, not the one it sent. A `422` shows "The server didn't accept this site." and the list stays as it was.
- **R-7** Each site in the list has a "Remove" button. Its confirmation says the extension may capture pages on that site again. For a site on the contract's default list (email, banking, public services, health, accounts) the confirmation adds that it was excluded by default because it is sensitive.

### Consent

- **R-8** When consent is active, a "Withdraw consent" button calls `DELETE /v1/consent` after a confirmation that says: tracking is paused; the extension stops and discards the items it captured but hasn't uploaded yet the next time it syncs (within 5 minutes, or when its popup is opened) (R-22); items already stored stay until the user deletes them; consent is given again in the extension, which then asks for it. The page then shows the returned settings and reloads `GET /v1/consent`. With no active consent the button is not shown, and the section says consent is given in the extension.

### Delete data

- **R-9** Each row of the library list has a "Delete" button. Its confirmation names the item by its title (as text) and says it can't be undone. It calls `DELETE /v1/items/{itemId}`. On `204` the page shows "Item deleted." and reloads the list; on `404` it shows "This item was already deleted." and reloads the list.
- **R-10** A "Delete a date range" form has two date fields, "First captured from" and "to (inclusive)". Both are required and "from" must not be after "to"; otherwise the form says so and sends nothing. The days are turned into instants in the user's local time zone: `from` = 00:00 local on the first day, `to` = 00:00 local on the day after the last day, both sent as UTC (`toISOString()`) (Decision 5). The confirmation repeats the range in words and says that only items **first** captured on those days are deleted, and that older items watched again in that range stay. It calls `POST /v1/items/delete { from, to }` and shows "Deleted N items." (R-3 for 1) or, for 0, "No items were first captured in that range."
- **R-11** A "Delete all data" button opens a confirmation that says every item, topic and summary is deleted, that the account, settings and consent history stay, and that it can't be undone. Its delete button stays disabled until the user has typed `DELETE` (exact, case-sensitive) into a field (Decision 6). It calls `POST /v1/items/delete { all: true }` and shows "Deleted N items." (R-3 for 1).
- **R-12** After any delete the page reloads the settings and, when the library list is loaded, the list. Nothing is removed from the screen before the server answered (Decision 1). `archiveGeneration` is not shown to the user.

### Account

- **R-13** An account section shows the signed-in email from Firebase and a "Sign out" button. When `GET /v1/me` is available (Decision 2), it shows the email and "Member since" date from that endpoint instead. *Specified in R-27.*
- **R-14** "Export my data" and "Delete my account" buttons are shown, disabled, each with a visible line explaining why ("Export is not available yet." / "Account deletion is not available yet.") linked with `aria-describedby`. Each is switched on by one constant in `dashboard/src/features.ts`; while the constant is `false` the code never calls `GET /v1/export` or `DELETE /v1/account`. What the buttons do once enabled is specified in R-26 and R-28 (Decision 2).

### Errors

- **R-15** Errors are mapped to messages by the problem `code`, falling back on the HTTP status when the body isn't problem JSON: no connection → "Could not reach the API server."; `UNAUTHENTICATED`/`401` → "Your session has expired. Sign in again."; `CONSENT_REQUIRED` → R-4's message; `NOT_FOUND` → the message of the action (R-9); `VALIDATION_FAILED`/`422` → the message of the action (R-6, R-10), else "The server didn't accept this change."; `RATE_LIMITED`/`429` → "Too many requests. Try again in a minute."; anything else → "Something went wrong. Try again." The problem's `title`, `detail` and `errors`, and any response body, are never shown.
- **R-16** A response with an unexpected shape (not JSON, or missing required fields) counts as an error with the generic message; the page doesn't render partial data from it.
- **R-17** Loading errors (R-2) use the same mapping.

### Privacy and safety

- **R-18** The dashboard calls only same-origin `/v1` paths, each with `Authorization: Bearer <Firebase ID token>` from `user.getIdToken()`. Request bodies contain only settings fields, item IDs, the two instants or `all: true`. No captured title, URL or description is sent anywhere by the dashboard, and none of them, nor the token, is written to the console. No new external origin, script or analytics; `firebase.json`'s CSP is unchanged.
- **R-19** Titles and site names appear only as React text nodes, never as HTML (the dialog in R-9 included).

### Code

- **R-20** One request helper `dashboard/src/api.ts` (token header, JSON, problem parsing, R-15 mapping) used by `items.ts` and the new `privacy.ts`; pure rules (host normalization, day range) in `privacy.ts` so they are tested without React; the page in `PrivacyPage.tsx`, the dialog in `ConfirmDialog.tsx`. `loadItems` keeps its current messages, so its existing tests pass unchanged.
- **R-21** `npm run lint`, `npm run compile`, `npm test` and `npm run build` pass in `dashboard/` and `extension/` (CI).

### Extension (a change made in the dashboard is respected)

- **R-22** In every full sync, when the local consent is active and already synced, the extension also calls `GET /v1/consent`. If the server answers `{ active: null }`, consent was withdrawn elsewhere: in one locked step for that account the extension marks its local consent revoked and synced (it sends neither `DELETE` nor `POST`), pauses tracking, and deletes the pending queue and the "couldn't upload" list, as its own withdrawal does (BAC-32). The popup then shows the consent screen. Nothing queued before the withdrawal can be uploaded afterwards.
- **R-23** A `403 CONSENT_REQUIRED` (on upload or on `PATCH /v1/settings`) no longer marks a synced consent as unsynced. It keeps the queue and runs the R-22 check at once. A consent is sent with `POST /v1/consent` only when it was given on this device and not yet synced; a consent the server already had is never sent again. This replaces the `CONSENT_REQUIRED` part of BAC-32 R-14 and R-16.
- **R-24** With an unpushed local pause choice (BAC-32 R-17), the extension also stores the server's `updatedAt` it last saw. On the next sync it reads `GET /v1/settings` first. An unpushed **pause** is always pushed, whatever changed on the server meanwhile (so an excluded-sites edit can't cancel it). An unpushed **resume** is pushed only if the server's `updatedAt` still equals the stored one; if the server's settings changed since, the resume is dropped and the server's value kept. If the device had never seen the server's settings when the choice was made (its first sync), there is nothing to order against and the choice is pushed. Any change to the server's settings counts, including the `archiveGeneration` raise of a delete. Only server timestamps are compared, never the device clock. Accepted consequence: an older offline pause in the extension can override a later resume in the dashboard (ordering the two would need the device clock). It is never silent: when a pause is pushed although the server's `updatedAt` changed since, the popup shows "Your pause from this device was applied after tracking was changed elsewhere. Resume if you want tracking on." until the user resumes, pauses again or closes the notice. The dashboard shows paused on its next load.

### Library list

- **R-25** `reloadItems()` in `App` (used by the row delete and by the privacy page, R-9, R-12) keeps the library's stale-response guard: a list response that arrives after the signed-in account changed is dropped, not shown.

### Export and account (added 2026-11-24, Decision 2 follow-up)

BAC-42 (`GET /v1/me`, `DELETE /v1/account`) merged on 2026-11-24 (PR #52). BAC-44 (`GET /v1/export`) is in PR #69; its spec fixes the response (one JSON file, `Content-Disposition: attachment; filename="topictrail-export-<UTC date>.json"`, `Cache-Control: private, no-store`, `500`/`503` errors) and brings the matching `openapi.yaml` change. Until #69 merges, the contract on `main` lists only `200`, `401` and `429` for the export (R-31).

- **R-26** With `EXPORT_AVAILABLE` on, "Export my data" calls `GET /v1/export` through a download helper in `api.ts` (same token header and R-15 error mapping as `apiRequest`, but the body is read as a `Blob`, never parsed or inspected). The file is saved through a temporary object URL and an `<a download>` element that is added to the document, clicked and removed; the object URL is revoked in a later task, not in the same one as the click, so no browser cancels the download. The filename comes from `Content-Disposition` (fallback `topictrail-export.json`). While the request runs, the button is disabled and the status reads "Preparing your export…"; then "Your export was saved to your downloads. It contains your captured pages and videos unencrypted, so keep it somewhere safe." Errors use R-15 (`500` and `503` → the generic message). The export's contents are never shown on the page, kept in state after the download, written to the console or stored in browser storage (`localStorage`, `sessionStorage`, IndexedDB). When the button is on, its reason line and `aria-describedby` link are removed.
- **R-27** With `ME_AVAILABLE` on, the account section loads `GET /v1/me` when the page opens and shows its email and "Member since <date>" (local date format). If that request fails, the section keeps the Firebase email and shows no date. A `401` shows "Your session has ended. Sign in again. If you deleted your account, signing in starts a new, empty one." (a marked account also answers `401`, BAC-42 R-1).
- **R-28** With `ACCOUNT_DELETE_AVAILABLE` on, "Delete my account" opens the confirmation dialog. It says: the account and every item, topic, summary, setting and consent record are deleted from TopicTrail and can't be recovered; encrypted backups become unreadable when the scheduled destruction of the account's key completes; signing in again on any device starts a new, empty account; exporting first keeps a copy. The confirm button stays disabled until the user types their account email, compared after trimming and case-insensitively. The email to type is fixed when the dialog opens: the `/v1/me` email if it has loaded, else the Firebase email (Decision 6).
- **R-29** Confirming first refreshes the token (`getIdToken(true)`); if that fails, the dialog shows "Your session has ended. Sign in again." and nothing is sent. Then it sends `DELETE /v1/account` (the button stays disabled while it runs). Success is decided by the status alone: `202` means accepted, whatever the body. A `401` after a fresh token means the account is already marked or deleted (the Firebase account is deleted first, BAC-42 R-5, so a retry after a lost `202` gets `401`) and is handled like `202`. In both cases the dashboard signs out of Firebase and the signed-out screen shows "Your account was deleted." This notice is kept in its own state, outside the sign-in error message that `App` clears on every auth change, and is cleared at the next sign-in. On a network error or `5xx` the dialog stays open with "We couldn't confirm whether your account was deleted. Try again." Trying again is safe: it gets `202` or, once the deletion has started, `401`, and both end as above.
- **R-30** The dialog in R-28 also says: "Captured items the TopicTrail extension hasn't uploaded yet, and its stored settings, stay on that computer. Remove the extension from Chrome to delete them." The dashboard can't reach the extension's storage, and signing out of the extension keeps its data (`extension/lib/auth.ts`, BAC-32). Making the extension clear it is open question 3.
- **R-31** `ME_AVAILABLE` and `ACCOUNT_DELETE_AVAILABLE` are turned on in this issue (BAC-42 is on `main`). `EXPORT_AVAILABLE` is turned on in whichever of BAC-44 (#69) and this code merges second; if this code merges first, R-26 and M19 are checked when #69 lands. Each constant still gates every call to its endpoint (R-14).

## 6. Decisions (proposed, Habib confirms in the spec pull request)

1. **Server truth, no optimistic updates** (R-6, R-12). `PATCH` and `DELETE /v1/consent` return the new settings, which the page renders; deletes reload settings and the list. A change on screen therefore always means a committed change on the server. Rejected: updating the screen first and rolling back on error (more code, and a short window where the page shows something the server refused).
2. **Export and account deletion stay disabled until their endpoints merge** (R-13, R-14). The page shows them so its layout is final, but their behaviour is specified when BAC-44 (export format and delivery are still open) and PR #52 (BAC-42) are merged, as a change to this spec with its own plan and validation steps. `GET /v1/me` also comes with PR #52; until then the account section uses the Firebase email. Rejected: specifying them now against endpoints that may still change; leaving them off the page (the Linear task names them, and a visible "not yet" is clearer to test users).
3. **One item at a time from the list** (R-9). The `ids` form of `POST /v1/items/delete` (several IDs) isn't used yet; multi-select belongs with the search and topic views. Rejected: checkboxes on the current list, which has no paging and shows only the first 50 items.
4. **No count before a range delete** (R-10). The contract has no total count, and paging through `GET /v1/items` (not merged) to count is slow and racy. The confirmation explains the rule; the result shows `deletedCount`. Rejected: a "preview" request; asking for a count endpoint in the contract (possible later if users ask).
5. **Calendar days in the user's time zone, end day included** (R-10). Users think in days; `[first day 00:00, day after last day 00:00)` in local time is exactly what they picked, including across a daylight-saving change. Rejected: UTC days (an evening capture in Denmark would fall on the wrong day); an exclusive end date in the form.
6. **Typed confirmation only for delete-all and account deletion** (R-11, R-28): `DELETE` typed exactly for delete-all, the account email for account deletion. One item and a range get an ordinary confirmation. The email is a different phrase on purpose, so muscle memory from delete-all doesn't delete the account.
7. **Every change confirms, including pause and adding a site** (R-3), as the privacy rules for the dashboard say. These two only reduce capture and are easy to undo, so a one-click version would also be defensible; Habib decides (open question 2).
8. **Withdrawing consent is on the page; giving it is not** (R-8). Withdrawal must be as easy as giving consent (GDPR Art. 7(3)) and the endpoint exists. Giving consent needs the consent text and stays in the extension.
9. **No router** (R-1). Two views switched by state in `App`. A router (and Firebase Hosting rewrites for deep links) can come with the search and topic views.
10. **Excluded sites are reduced to a bare host in the browser** (R-5), because the server accepts only a bare host. For ASCII hosts this is exactly the server's stored form, so duplicates are caught before a request. For the few non-ASCII characters where IDNA 2003 and UTS-46 differ, the server's returned list is what the page shows and the server de-duplicates; the server's `422` and its returned list stay authoritative. Rejected: sending the raw input (pasted URLs would always be `422`); changing the server to UTS-46 (a server change outside this issue).
11. **The extension fixes are part of this issue** (R-22 to R-24). Without them, withdrawing consent in the dashboard can be reversed by the extension and the queue is never cleared, so the dashboard's withdrawal button would make R-8's promise false. They are small and in code this issue already depends on. Rejected: a separate extension issue merged later (the dashboard would ship a withdrawal that doesn't hold); polling `GET /v1/consent` more often than the existing 5-minute sync (more requests for little gain).

## 7. Open questions

1. **Should pausing raise `archiveGeneration`?** Today items captured between a dashboard pause and the extension's next settings refresh (up to 5 minutes) stay queued and are uploaded after resume (section 2, point 3). Raising the generation on pause would drop them, at the cost of also dropping items captured just before the pause. Server change, outside BAC-59.
2. **Confirm pause and add-site, or one click?** See Decision 7.
3. ~~Order of merges with BAC-41.~~ Settled: BAC-41 merged on 2026-11-23 (PR #57), so M8 runs with the other manual checks.
4. **Should the extension delete its local data when its account is gone?** After `DELETE /v1/account` the extension's token refresh fails and it treats this as an expired session (`firebaseBackend.ts` maps `user-not-found`, `user-disabled` and `user-token-expired` alike), so its queue, consent and settings stay until the extension is removed (R-30). Telling "deleted" from "expired" needs a signal from the server, not a Firebase error code. Proposed: a follow-up issue.
