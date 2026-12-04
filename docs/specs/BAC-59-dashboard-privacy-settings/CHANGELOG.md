# BAC-59 – Dashboard privacy settings: change log

## 2026-12-04 — BAC-59 R-32: delete confirmations mention the backups

**Who:** Samuel.

**Why:** Deleting items keeps the account's key, so the deleted rows stay in the Cloud SQL backups and transaction logs for up to 7 days. `OVERVIEW.md` and the BAC-43 spec ask that the privacy text say so; the dashboard's delete confirmations didn't.

**What changed:**
- BAC-59 R-32 (requirement, plan, validation): the row, range and delete-all confirmations say "Copies stay in the database backups for up to 7 days, until those backups expire."
- `dashboard/src/PrivacyPage.tsx` (`BACKUP_NOTE`), `App.tsx`; tests in `PrivacyPage.test.tsx` and `App.test.tsx`.
- `docs/proposals/bac30-privacy-notice/notice-draft.md`: the same fact after the account-deletion sentence.
- `OVERVIEW.md` is left alone here because PR #125 rewrites the same block; its to-do for the report and the privacy text is closed once this, #125 and #126 are merged.

**Backup:** Git history.

## 2026-11-28 — Plan step 11: only a `401 ACCOUNT_DELETED` counts as deleted (code)
- R-29 as amended in PR #99 (server side in PR #100). `privacy.ts` `deleteAccount`: a `401` counts as deleted only with code `ACCOUNT_DELETED`; any other `401` is rethrown. `PrivacyPage.tsx`: that `401` shows "Your session has ended. Sign in again." (`SESSION_ENDED`), the dialog stays open and `onAccountDeleted` isn't called.
- Tests: `PrivacyPage.test.tsx` (`401 ACCOUNT_DELETED` reports the deletion; `401 UNAUTHENTICATED` and a non-problem `401` show the session message, checked to fail on the old code); `App.test.tsx` signs out on `401 ACCOUNT_DELETED`; `api.test.ts`: `ACCOUNT_DELETED` maps like `UNAUTHENTICATED`. `dashboard/README.md` account row updated.
- Lint, compile, 142 tests and build pass.

## 2026-11-28 — R-29: only a `401 ACCOUNT_DELETED` counts as deleted

**Who:** Habib.

**Why:** Review of PR #82: the server also answers `401` for a token it rejects (invalid, revoked, a clock more than 10 s off), so treating every `401` as "deleted" could tell the user their account was deleted when it wasn't. BAC-42 R-17 (same day) gives a deleted account its own code.

**What changed:** `requirement.md` R-29: a `401` is handled like `202` only with code `ACCOUNT_DELETED`; any other `401` keeps the dialog open with "Your session has ended. Sign in again."; until the server sends the code, a racing deletion ends at the session message, never at a false "deleted". `plan.md`: new step 11; step 10 points to it. `validation.md`: the `202`/`401` row needs the code, a new row for the other `401`s, M22 and M24 expect `ACCOUNT_DELETED`.

**Review fix (Samuel, PR #99):** R-29 "In both cases … signs out" now reads "For `202` and `401 ACCOUNT_DELETED`", so a refused token is never read as a sign-out with "Your account was deleted."; `ACCOUNT_DELETED` means deleted, not merely marked (a marked account gets `202`); a retry that gets another `401` ends at the session message.

**Backup:** Git history.

## 2026-11-28 — R-31: export switched on (PR #82)
- #69 (BAC-44 `GET /v1/export`) merged first, so this PR turns `EXPORT_AVAILABLE` on, as R-31 says for whichever merges second. `features.ts` and `dashboard/README.md` updated. M19 (export in the real stack) is still to run.

## 2026-11-28 — Plan step 10: export filename review fix (PR #82)
- `api.ts` `downloadName`: every trailing `.json` is stripped before one is added, so `x.json.json` saves as `x.json` and `.json.json` gets the fallback name `topictrail-export.json`. Two cases added to `api.test.ts`.

## 2026-11-27 — Review fixes in R-29 and R-30 (PR #77)

**Who:** Habib.

**Why:** Review of #77. R-30 pointed at open question 3 (the settled BAC-41 merge order) instead of the new question 4. R-29's last sentence still named only `user-not-found`, although the same requirement says Firebase reports a deleted account as `user-token-expired`.

**What changed:** `requirement.md`: R-30 points at open question 4; R-29 says a retry meets `202`, `401` or one of the refresh failures listed above. Wording only; plan and validation already match.

**Backup:** Git history.

## 2026-11-24 — Plan step 10: deleted-account refresh as Firebase reports it (PR #82)

**Who:** Samuel.

**Why:** Re-check finding N1. For a deleted user, Firebase's `getIdToken(true)` fails with `auth/user-token-expired`, not `user-not-found`, and the SDK signs out by itself before rethrowing. The page therefore showed the session message, and `App` (which required the uid to be signed in) never showed "Your account was deleted.". Finding N3: a retry after a failed sign-out ran the refresh and `DELETE` again instead of only signing out. Follows R-29 as updated in PR #77.

**What changed:**
- `PrivacyPage.tsx`: a refresh failing with `auth/user-token-expired`, `auth/user-disabled` or `auth/user-not-found` is handled as deleted, and no `DELETE` is sent. The dialog captures the account's uid when it opens and passes that uid to `onAccountDeleted`. Once the deletion is known, a retry (after a failed sign-out) only calls `onAccountDeleted` again.
- `App.tsx`: with no one signed in (Firebase already signed out), the notice is set without calling `signOut`. If the same uid is signed in, the app signs out and then sets the notice. If another account is signed in, it does nothing. The auth listener still clears the notice only on a sign-in, and the notice lives in `App`, so it survives the privacy page unmounting.
- Tests: the App test's Firebase mock now behaves like the SDK (the listener gets `null`, then the refresh rejects with `user-token-expired`), and the signed-out screen shows the notice without `signOut` or a `DELETE`. Also: a late result with no one signed in; refresh tests for all three codes (with `user-disabled` added); the lost-`202` retry now uses `user-token-expired`; the uid captured at open; the retry after a failed sign-out sends no second refresh or `DELETE`.

**Backup:** Git history.

## 2026-11-24 — Plan step 10: review fixes (PR #82)

**Who:** Samuel.

**Why:** The PR #82 review found 3 major and 9 minor issues. The worst: a retry after a lost `202` could never end as deleted, because the server deletes the Firebase user first, so the retry's token refresh fails. The deletion result was also lost if the page closed while the request ran, and any 2xx counted as deleted.

**What changed:**
- Deletion outcome (R-29, follows the R-29 change in PR #77): a token refresh failing with `auth/user-not-found` means the account is gone and ends as deleted, whether or not this dialog already sent a `DELETE` (covers M24's curl case). Any other refresh failure still shows "Your session has ended. Sign in again." and sends nothing. Only `202` counts as accepted; any other 2xx is "couldn't confirm". `403`, `404`, `405` and `429` are a clear "not deleted" with their R-15 message; any other 4xx except `401` is "couldn't confirm".
- `onAccountDeleted(uid)` is called even after the page closed. `App` signs out only if `auth.currentUser?.uid` is that uid, and sets the notice only after the sign-out worked. A failed sign-out shows "Your account was deleted, but signing out failed. Try again." in the dialog; trying again ends as deleted through the `user-not-found` refresh.
- `ConfirmDialog`: rendered at the end of `<body>`, with everything else `inert` while it is open; `aria-describedby` points at the body; focus returns to the opener on close; a `busyText` status line ("Deleting your account…").
- "Delete my account" has `aria-haspopup="dialog"` and is disabled while another confirmation is open or an export runs.
- Export file: the response must be `application/json` (otherwise the generic error and nothing is saved); the filename is capped at 100 characters, loses leading dots and always ends in `.json`.
- Tests: refresh failures (`user-not-found` with and without an earlier `DELETE`, other codes); `200`/`204`; each clear 4xx and `408`/`409`/`499`; two clicks in one render (fails if the in-flight guard is removed); a result after the page closed; a failed sign-out; account switch during a pending `DELETE` (App); an export answered after the page closed; `inert` and focus return; filename and content-type rules.

**Backup:** Git history.

## 2026-11-24 — Plan step 10: export, account details and account deletion (code)

**Who:** Samuel.

**Why:** R-26 to R-31 (spec in PR #77). BAC-42 is on `main`; the export endpoint (BAC-44) is in PR #69.

**What changed:**
- `api.ts`: `apiDownload(idToken, path, fallbackName)` returns `{ blob, filename }`. The body is never parsed. The filename is taken from `filename="…"` only, keeping letters, digits, `.`, `-` and `_`; a missing header, an unquoted name or a name with no letter or digit left gives `topictrail-export.json`. `apiRequest` and `apiDownload` share one `send` helper, so the token header and error mapping are the same.
- `privacy.ts`: `exportData`, `getMe` (guard for `id`, `email` and a parseable `createdAt`), `deleteAccount` (status only: `202` or `401` → deleted; anything else is thrown).
- `PrivacyPage.tsx` (R-26): "Preparing your export…" with the button disabled, then a hidden `<a download>` added to the document, clicked and removed; the object URL is revoked 1 s later in a timer, so never in the click's task. The blob is not kept in state. If the page closed (sign-out, account switch) before the file arrived, nothing is saved.
- `PrivacyPage.tsx` (R-27): `GET /v1/me` loads when the page opens, separately from settings and consent, so its failure doesn't block the page; only a `401` shows a message.
- `PrivacyPage.tsx` (R-28 to R-30): the delete-account dialog lists the R-28 points and the R-30 sentence. The email to type is fixed when the dialog opens. Confirming calls `getIdToken(true)` first (a failure shows "Your session has ended. Sign in again." and sends nothing), then `DELETE /v1/account`. A ref blocks a second request while one is running. A network error, a `5xx` or any non-HTTP failure shows the "couldn't confirm" message and keeps the dialog open; another `4xx` (e.g. `429`) shows its R-15 message.
- `ConfirmDialog.tsx`: `phraseIgnoresCase` (trim and compare case-insensitively), `error` (an alert inside the dialog, which stays open). An empty phrase never matches, so a missing email can't enable the button.
- `App.tsx`: `notice` state, set by `onAccountDeleted` before `signOut`, shown on the signed-out screen, left alone by the auth listener on sign-out and cleared on the next sign-in.
- `features.ts`: `ME_AVAILABLE` and `ACCOUNT_DELETE_AVAILABLE` on; `EXPORT_AVAILABLE` off until #69 merges (R-31). With export off, M19 runs when #69 lands.
- Tests: `apiDownload` (token, blob, filename and fallbacks, `401`/`500`/`503`/network); export (pending state, anchor added, clicked and removed, revoke after the click's task with fake timers, saved status, failure; a marker in the body is not in the DOM, the console, `localStorage`, `sessionStorage` or IndexedDB); `/v1/me` (success, failure, `401`); the dialog (text, email matching, email fixed at open, failed refresh, `202`/`401`, network and `500` then retry, double click). `App.test.tsx`: for `202` with an empty or odd body and for `401`, `signOut` is called once and the notice shows until the next sign-in. Both test files mock `features.ts`; every flag-off test checks that no request went to a switched-off endpoint.
- Not yet run: manual checks M19 to M25.
## 2026-11-24 — R-29: the error code Firebase really returns for a deleted account

**Who:** Samuel.

**Why:** A re-check of #82 against the installed `@firebase/auth` found that a refresh for a deleted user fails with `auth/user-token-expired`, not `auth/user-not-found` (the token endpoint maps `USER_NOT_FOUND` to `user-token-expired`), and that the SDK signs out before the error arrives. The previous R-29 change would never have matched, and M24 would end on the plain signed-out screen.

**What changed:** `requirement.md` R-29: `user-token-expired`, `user-disabled` and `user-not-found` on refresh all mean deleted; the result reaches `App` for the dialog's account even when Firebase already signed out, and the notice is shown without a second sign-out. `plan.md` step 10 and `validation.md` (R-29 row, M24) follow.

**Backup:** Git history.

## 2026-11-24 — R-29: a retry after a lost `202` (code review of #82)

**Who:** Samuel.

**Why:** The review of the step 10 code (#82) found that R-29's "a retry after a lost `202` gets `401`" can't happen: the server deletes the Firebase account first, so the retry's `getIdToken(true)` fails with `auth/user-not-found` before any request, and the dashboard would say the session ended instead of confirming the deletion. M24 would fail the same way. The review also found that any `2xx` counted as deleted, and that a proxy `4xx` was read as "not deleted".

**What changed:** `requirement.md` R-29: a refresh failing with `auth/user-not-found` is handled as deleted; only `202` (or `401`) counts as deleted, another `2xx` as "couldn't confirm"; `4xx` other than `401`, `403`, `404`, `405` and `429` as "couldn't confirm"; sign-out only for the account that was deleted. `plan.md` step 10 and `validation.md` (R-29 rows, M24) follow.

**Backup:** Git history.

## 2026-11-24 — R-14 test row scoped to a switched-off button

**Who:** Samuel.

**Why:** Writing the step 10 code (#82) showed that the R-14 row in `validation.md` still said no request ever goes to `/v1/export` or `/v1/account`. Once R-31 switches the constants on, that no longer holds.

**What changed:** `validation.md`: the R-14 row applies while a button's constant is `false`.

**Backup:** Git history.

## 2026-11-24 — Export, account details and account deletion specified

**Who:** Samuel; Habib reviews in the pull request.

**Why:** Decision 2 said the export and account controls are specified once their endpoints exist. BAC-42 (`GET /v1/me`, `DELETE /v1/account`) merged on 2026-11-24 (#52), and the export response is fixed by the BAC-44 spec (#69).

**What changed:** `requirement.md`: new R-26 (export download through a `Blob`, never shown or stored), R-27 (`/me` details), R-28 to R-30 (account deletion: typed email fixed when the dialog opens, a fresh token before the request, `202` or a later `401` both end in sign-out, wording that matches the contract's scheduled key destruction, what stays in the extension), R-31 (which constants turn on when, and the export contract arriving with #69); R-13, R-14 and Decision 6 point to them; open question 4 (extension data after account deletion). `plan.md`: step 10 (2 h). `validation.md`: export and account tests, manual checks M19 to M25.

---

## 2026-11-24 — Deployed; all manual checks passed

**Who:** Habib.

**Why:** PR #68 merged on 2026-11-24. The remaining manual checks were run against production, because the code was deployed before they were finished.

**What changed:**
- Deployed from `main` at `967b823`: API revision `topictrail-api-00004-qw6` (migrations ran first; `/v1` 404 and 401 checks passed), dashboard on Firebase Hosting (bundle `index-Dj3Xj45l.js`), and a production extension build loaded unpacked (`extension/.output/chrome-mv3`, version 0.0.0, API `https://topictrail.web.app`).
- Manual checks in production, on Habib's main account with real data (he chose that knowing M7 and M9 delete for good). Database checks replaced by the server's responses, the dashboard and the Network tab, since Cloud SQL isn't readable from the test machine:
  - **M3 passed:** withdrawal showed "Consent withdrawn. Tracking is paused." and no active consent.
  - **M4 passed:** with the extension's service worker offline, a YouTube video was captured and queued; every sync attempt stopped at the failing `GET /v1/consent`. After the withdrawal in the dashboard and back online, the service worker sent exactly one request, `GET /v1/consent` → `200`, with no `POST /v1/consent` and no `POST /v1/sync/items`; the popup showed the consent screen and an empty queue. A YouTube tab opened before the extension was reloaded captured nothing until it was reloaded too.
  - **M7 passed:** "Deleted 2 items."; the dialog explained the first-capture rule; settings and the list were reloaded.
  - **M8 passed:** `DELETE /v1/items/{id}` → `204`, then the list reloaded.
  - **M9 passed:** the button stayed disabled until `DELETE` was typed exactly (`delete` didn't enable it); "Deleted 3 items."; excluded sites and consent were still there after a reload.
  - **M10 passed:** with the dashboard offline, adding a site showed only "Could not reach the API server."
  - **M11 passed, another way:** signing out in one tab signs every tab out at once (Firebase shares the session), so no page acts with an ended session. The `401` message is covered by the automated tests.
  - **M12 to M15 passed:** the disabled export and delete-account buttons show their reason and a screen reader reads it; only same-origin `/v1` requests, none to `/v1/export` or `/v1/account`, no title or captured URL in any payload; nothing sensitive in the console; a second Google account lands on the library with none of the first account's settings or consent.
- With M1, M5 and M6 from the local run, every manual check that remains after Decision 12 has passed (M2, M16 to M18 were removed).
- Not explained: in the local run the popup reported two test items as uploaded while the local API received nothing. It didn't recur in production. A second copy of the extension with the same ID in another Chrome profile is the likely cause, but this was not confirmed.
- `validation.md`: definition of done ticked.

**Backup:** Git history.

## 2026-11-24 — Decision 12: no pause or resume in the dashboard

**Who:** Habib.

**Why:** Decided during the manual checks: tracking belongs to the capturing device, so it is paused and resumed only in the extension. That also removes the need for R-24, which only existed to order an offline extension against a pause or resume made in the dashboard.

**What changed:**
- `requirement.md`: R-4 and R-24 marked removed; Decision 12 added; goal, section 2 points 3 and 9, scope, R-2, R-3, R-15 (the `CONSENT_REQUIRED` message is now "Give consent in the TopicTrail extension first."), Decision 7, Decision 11 and open questions 1 and 2 follow. R-22 and R-23 stay: a withdrawal made in the dashboard still pauses on the server, and the extension must still apply it and never re-send its consent.
- `plan.md` and `validation.md`: tracking steps, R-24 rows and the M2, M16, M17 and M18 checks removed; M3 and M10 no longer resume or pause; a row for the failed consent reload after a withdrawal.
- Code: the Tracking section and its tests are gone from the dashboard; the R-24 code is gone from the extension (the pause push is BAC-32 R-17 again), along with the popup notice. The dialog-rules test now uses "Remove site".
- Manual checks so far, against Docker Compose with a fresh database, checked against the database: **M1 passed** (sites in server order and consent match). **M5 passed** (`HTTPS://Example.COM/path` added as `example.com` with one `PATCH`; the duplicate and `not a host!` showed inline messages and sent nothing). **M6 passed** (removing sent one `PATCH` per confirmed removal; the dialog for `mail.google.com` showed the default-list line; Cancel is covered by the automated test). M2, M16, M17 and M18 were removed with Decision 12.
- **Still to run before merging:** M3, M4, M7 to M15. Also open: during M7 the popup reported its two test items as uploaded, but this API received no upload or `PATCH` and has 0 items. Not yet explained; the first thing to check is whether a second copy of the extension (same ID) in another Chrome profile was syncing to another server.
- Found while setting up the checks: the API refused brand-new Firebase tokens with "Token used too early", because the local clock ran 1–3 s behind Google's and `verify_id_token` allows no clock skew by default. The extension uses a new token immediately, so it was signed out at once. Worked around in the test container with `clock_skew_seconds=10`; the server fix belongs in a separate pull request.

**Backup:** Git history.

## 2026-11-24 — Code review fixes (PR #68): extension changes, host rule, withdrawal state

**Who:** Habib.

**Why:** PR #68 review. The code had no extension changes (R-22 to R-24), so a dashboard withdrawal could still be undone by the extension. `normalizeHost` read `user@bank.com` and `mailto:x@bank.com` as `bank.com` and accepted `ftp://` URLs (R-5). If `DELETE /v1/consent` worked but the consent reload failed, the page kept showing an active consent. `loadItems` showed new messages for `422` and `429` (R-20).

**What changed:**
- Extension (plan step 7): `syncAll` checks `GET /v1/consent` when the local consent is active and synced, and `withdrawnElsewhere()` applies a withdrawal locally in one locked step (consent revoked and synced, paused without a push, queue and "couldn't upload" list emptied) (R-22). A `403 CONSENT_REQUIRED` on upload or settings push runs that check instead of marking the consent unsynced, and `sendConsent` never sends a synced consent (R-23). An unpushed pause choice is decided after `GET /v1/settings`: a pause is always pushed, a resume only when the server's `updatedAt` equals the one stored with the choice; the popup shows the R-24 notice with a Close button. After a local withdrawal is sent, the server's pause counts as the push, so no false notice appears.
- `requirement.md` R-24, `plan.md` step 7, `validation.md`: a choice made before the device's first settings fetch has nothing to order against and is pushed (the first-run consent-then-resume flow needs this); any server settings change counts, including a delete's generation raise.
- Dashboard: `normalizeHost` follows R-5 exactly; the withdrawal shows no consent as soon as the `DELETE` succeeded; `loadItems` keeps its earlier messages.
- Tests: R-22 to R-24 cases from `validation.md` in `syncClient.test.ts`, the popup notice, the refused host inputs, the failed consent reload, `loadItems` for `422`/`429`/`500`. The mock API now raises `updatedAt` on every settings change, as the server does.
- BAC-32 `requirement.md` R-14, R-16, R-17 point to R-22 to R-24 here.

**Backup:** Git history.

## 2026-11-24 — Review fixes: the extension must respect a dashboard withdrawal

**Who:** Habib.

**Why:** PR #61 review. Checked against the code: the server checks consent and pause before the generation, so the extension's queue was never rejected as `STALE_GENERATION` after a dashboard withdrawal; the extension never reads `GET /v1/consent`, and on a `403 CONSENT_REQUIRED` it re-sends its consent, which would undo the withdrawal; an unpushed pause choice in the extension overwrote a later change in the dashboard. Smaller gaps: `reloadItems()` lost the stale-response guard, scheme detection in `normalizeHost` was undefined, the server's `normalize_host` accepts only bare hosts and uses IDNA 2003, the singular "Deleted 1 item." wasn't specified, and the server doesn't sort excluded sites.

**What changed:**
- `requirement.md`: section 2 points 8 and 9 rewritten, point 11 added; R-2 (sites in server order), R-3 (singular), R-5 (exact parsing rules, `@` without `://` refused, non-ASCII difference stated), R-8 (queue discarded on the extension's next sync), R-10, R-11; new R-22 to R-24 (extension checks `GET /v1/consent`, applies a withdrawal made elsewhere, never re-sends a synced consent, an unpushed pause is always pushed, an unpushed resume only if the server's settings are unchanged since, compared by server `updatedAt`, never the device clock; when a pause is applied over a change made elsewhere the popup says so) and R-25 (`reloadItems` keeps the stale-response guard); Decision 10 rewritten, Decision 11 added; estimate 10 h.
- `plan.md`: new step 7 (extension, 2 h), `normalizeHost` and `reloadItems` details, three new risks.
- BAC-41 (`GET /v1/items`, `getItem`) merged on 2026-11-23 (PR #57): the "not on `main` yet" notes, the M8 wait, the BAC-41 risk and open question 3 are updated.
- `validation.md`: extension tests, `normalizeHost` tests split into server-shared and browser-only cases, singular and order tests, the account-switch test for `reloadItems`, M4 rewritten, M16 to M18 added.

**Backup:** Git history.

## 2026-11-23 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** Linear BAC-59 (pause, excluded sites, delete, export and delete account from the dashboard). Spec-driven: agreed before code. The settings, consent and delete endpoints (BAC-33, BAC-43) are merged; `GET /v1/items` (BAC-41), `GET /v1/me` and `DELETE /v1/account` (BAC-42, PR #52) and `GET /v1/export` (BAC-44) are not.

**What changed:** New `requirement.md` (R-1 to R-21, ten proposed decisions: server truth with no optimistic updates; export and account deletion shown disabled until BAC-44 and PR #52 merge, their behaviour specified then; one item at a time from the list; no count before a range delete; calendar days in the user's time zone with the end day included; typed `DELETE` only for delete-all; every change confirms, including pause and adding a site; withdrawing consent on the page, giving it in the extension; no router; excluded sites normalized in the browser too), three open questions (should pausing raise `archiveGeneration`; confirm or one-click for privacy-increasing changes; merge order with BAC-41), `plan.md` (8 steps, 8 h) and `validation.md` (Vitest tests per file, manual checks M1 to M15 against the Docker stack). No contract change: the page uses `PATCH /v1/settings`, `DELETE /v1/consent`, `DELETE /v1/items/{itemId}` and `POST /v1/items/delete` as they are in `openapi.yaml`.

**Backup:** Git history.
