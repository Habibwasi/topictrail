# BAC-59 – Dashboard privacy settings: validation

How to prove each requirement in `requirement.md`. Vitest covers the request helper, the pure rules and the page with mocked `fetch` and Firebase; manual checks cover the running Docker stack, the extension's reaction and the browser's network traffic.

## 1. Commands (same as CI)

```
cd dashboard
npm run lint
npm run compile
npm test
npm run build
```

and the same four in `extension/`.

## 2. Automated tests

### `src/api.test.ts`

| Test | Requirement |
|---|---|
| `apiRequest` sends `Authorization: Bearer <token>` to `/v1/...` and JSON with `Content-Type` only when there is a body | R-18 |
| `fetch` throws `TypeError` → `ApiError` network → "Could not reach the API server." | R-15 |
| `401` problem `UNAUTHENTICATED` → "Your session has expired. Sign in again." | R-15 |
| `422` problem with `title`, `detail` and `errors` containing a marker string → the message is the call site's override; the marker appears nowhere in the error object or message | R-15 |
| `429` → rate-limit message; `500`, `503` and a non-problem `502` HTML body → "Something went wrong. Try again." | R-15 |
| `200` with an HTML body, and `200` JSON failing the guard → generic error, no data returned | R-16 |
| `204` → resolves `undefined` | R-9 |

### `src/items.test.ts`

| Test | Requirement |
|---|---|
| The three existing tests pass unchanged after `loadItems` moves onto `apiRequest` | R-20 |

### `src/privacy.test.ts`

| Test | Requirement |
|---|---|
| `updateSettings({ trackingPaused: true })` sends `PATCH /v1/settings` with exactly that body and returns the parsed settings | R-4, R-18 |
| `revokeConsent` sends `DELETE /v1/consent`; `deleteItem('id')` sends `DELETE /v1/items/id`; `deleteItems({ all: true })` sends `POST /v1/items/delete` with `{"all":true}` | R-8, R-9, R-11 |
| `normalizeHost`, same results as `server/tests/test_sync_urls.py`: `" MyBank.COM. "` → `mybank.com`; `bücher.example` → `xn--bcher-kva.example`; `-bad.com` and `a b.com` refused | R-5, Decision 10 |
| `normalizeHost`, browser-only inputs: `https://user:pw@Example.com:8443/a?b#c` → `example.com`; `example.com:8443` → `example.com`; `mybank.com/x` → `mybank.com`; `sub.example.co.uk` kept | R-5 |
| `normalizeHost` refuses: empty, `"not a host!"`, `bad-.com`, a 64-character label, a 254-character host, `javascript:alert(1)`, `mailto:x@bank.com`, `user@bank.com`, `ftp://example.com` | R-5 |
| `dayRangeToInstants('2026-10-01', '2026-10-07')` with `TZ=Europe/Copenhagen` → `from 2026-09-30T22:00:00.000Z`, `to 2026-10-07T22:00:00.000Z` | R-10 |
| Across the daylight-saving change: `('2026-10-25', '2026-10-25')` → `from 2026-10-24T22:00:00.000Z`, `to 2026-10-25T23:00:00.000Z` | R-10 |
| Same day for both → a one-day range; `from` after `to` and an empty field → error, nothing returned | R-10 |
| A settings guard rejects a body without `excludedSites` or with `trackingPaused` as a string | R-16 |

### `src/PrivacyPage.test.tsx` (Testing Library, mocked `fetch`)

| Test | Requirement |
|---|---|
| On mount: one `GET /v1/settings` and one `GET /v1/consent`; shows "Tracking is paused", the sites in the order returned (the mock returns them unsorted) and the consent's content types | R-2 |
| Settings request fails → friendly alert and "Try again"; no tracking, site or delete controls rendered; "Try again" reloads | R-2, R-17 |
| Pause: clicking opens a dialog, no request yet; "Cancel" and `Escape` close it with no request; confirm sends one `PATCH`; the button is disabled while it runs; the status says "Tracking paused." | R-3, R-4 |
| Resume refused with `403 CONSENT_REQUIRED` → the consent message; the page still says paused | R-4 |
| The page renders the settings returned by `PATCH`, not what it sent (the mock returns a different list) | R-6, Decision 1 |
| Add `" HTTPS://Example.COM/path "` → confirm → `PATCH` body is the old list plus `example.com` | R-5, R-6 |
| Add an invalid host → inline error, no request; add a host already listed → "already excluded", no request | R-5 |
| With 500 sites, adding is disabled and the reason is shown | R-5 |
| Remove a site → `PATCH` body is the list without it; removing `mail.google.com` shows the default-list line, removing `example.com` doesn't | R-6, R-7 |
| `PATCH` answers `422` with a `detail` marker → "The server didn't accept this site."; the marker is not on the page; the list is unchanged | R-6, R-15 |
| Active consent → "Withdraw consent" → confirm → `DELETE /v1/consent`, then a second `GET /v1/consent`; the page shows paused and no active consent | R-8 |
| No active consent → no withdraw button; text says consent is given in the extension | R-8 |
| Range form: empty field or `from` after `to` → message, no request | R-10 |
| Range delete: the dialog says "first captured" and that older re-watched items stay; confirm sends `{ from, to }` from `dayRangeToInstants`; shows "Deleted 2 items."; with `deletedCount` 1 shows "Deleted 1 item."; with 0 shows the "No items were first captured" message | R-3, R-10 |
| Delete all: the confirm button is disabled until `DELETE` is typed; `delete` or `DELETE ` doesn't enable it; confirm sends `{ all: true }`, shows "Deleted N items." | R-11 |
| After every delete: `GET /v1/settings` again and `onItemsChanged` called once; nothing removed from the screen before the response | R-12 |
| `archiveGeneration` from the responses appears nowhere on the page | R-12 |
| Export and delete-account buttons are disabled, each has `aria-describedby` pointing at visible reason text; clicking them sends no request; no request ever goes to `/v1/export` or `/v1/account` | R-14 |
| Account section shows the Firebase email and a "Sign out" button that calls `signOut` | R-13 |
| `console.log`, `info`, `warn` and `error` spied during all of the above: no call contains the token, a title or a site | R-18 |
| Every request URL in all tests starts with `/v1/`; no body contains a title or source URL | R-18 |

### Export and account (R-26 to R-31)

| Test | Requirement |
|---|---|
| `apiDownload` sends the bearer token, returns the body as a `Blob` and the filename from `Content-Disposition`; a missing or odd header gives `topictrail-export.json`; `401`, `500`, `503` and a network error map as in R-15 | R-26 |
| Export click: button disabled and "Preparing your export…" while pending; an anchor with `download` is added, clicked and removed; the object URL is revoked only after the click's task (fake timers); the saved-unencrypted status line | R-26 |
| A marker string inside the export body appears nowhere in the DOM, the console spies, `localStorage`, `sessionStorage` or IndexedDB after the download | R-26 |
| With the export on, the reason line and the button's `aria-describedby` are gone | R-26 |
| `getMe` success shows email and "Member since"; failure keeps the Firebase email without a date; `401` shows the R-27 message | R-27 |
| Delete-account dialog: confirm disabled until the email is typed (case and surrounding spaces ignored); a wrong email keeps it disabled; the text names the R-28 and R-30 points | R-28, R-30 |
| Email to type: the `/v1/me` email when loaded, else the Firebase email; a `/v1/me` answer arriving while the dialog is open doesn't change it | R-28 |
| Token refresh fails → session message, no `DELETE` sent | R-29 |
| `202` (with an empty or odd body) and `401` → Firebase `signOut` called once and the signed-out screen shows "Your account was deleted."; the notice survives the auth change and is gone after the next sign-in | R-29 |
| Network error and `500` → the "couldn't confirm" message, dialog open; a second confirm sends a second `DELETE`; while one is pending the button is disabled and a double click sends one request | R-29 |
| With each constant off, no call to its endpoint is made (spy on `fetch`) | R-14, R-31 |

### `src/App.test.tsx`

| Test | Requirement |
|---|---|
| The existing account-isolation test passes | R-1 |
| "Privacy" switches to the privacy page and "Library" back; a sign-in as another account while on the privacy page returns to the library and shows none of the first account's settings | R-1 |
| A settings response that arrives after an account switch is dropped | R-1 |
| Each row has "Delete"; the dialog shows a title like `<img src=x onerror=alert(1)>` as text (no `img` element); confirm sends `DELETE /v1/items/<id>` and reloads the list | R-9, R-19 |
| Row delete answered `404` → "This item was already deleted." and the list is reloaded | R-9 |
| Row delete for account A; the reload's `GET /v1/items` is held; sign in as account B; release A's response → B's list is shown, none of A's titles | R-25 |

### `extension/lib/syncClient.test.ts` and `extensionStorage.test.ts`

| Test | Requirement |
|---|---|
| Active synced consent, `GET /v1/consent` returns `{ active: null }` → local consent revoked and `synced: true`, tracking paused, queue and "couldn't upload" list empty; no `POST` or `DELETE /v1/consent` sent; no upload | R-22 |
| Active synced consent, server returns an active record → nothing changes, upload runs | R-22 |
| Upload answered `403 CONSENT_REQUIRED` → consent stays `synced: true`; `GET /v1/consent` is called; the next `syncAll` sends no `POST /v1/consent` | R-23 |
| `PATCH /v1/settings { trackingPaused: false }` answered `403` → same as above | R-23 |
| Unsynced consent given on the device → `POST /v1/consent` sent once, as before | R-23 |
| Unpushed pause, server `updatedAt` changed since (an excluded-sites edit) → `PATCH { trackingPaused: true }` sent and `pauseOverrodeRemote` set; unchanged `updatedAt` → `PATCH` sent, flag not set | R-24 |
| Popup with `pauseOverrodeRemote` → shows the notice; resume, pause or closing it clears the flag and the notice | R-24 |
| Unpushed resume, server `updatedAt` unchanged → `PATCH { trackingPaused: false }` sent | R-24 |
| Unpushed resume, server `updatedAt` changed (paused and resumed and paused again elsewhere) → no `PATCH`, dirty flag cleared, local value paused | R-24 |
| The device clock set an hour ahead or behind changes none of the three results above | R-24 |
| A pause or resume chosen before the device's first settings fetch (no stored `updatedAt`) is pushed | R-24 |
| The withdrawal-elsewhere write and an account switch at the same time: only the account that was synced is changed | R-22 |

## 3. Manual checks (Docker Compose, dashboard dev server, real Google sign-in, test data only)

Setup as in BAC-43's manual checks: the API from Docker Compose with Firebase settings from a local, uncommitted override; the dashboard from this branch with `npm run dev` (Vite proxies `/v1` to `localhost:8000`); the extension built from this branch (R-22 to R-24) signed in as the same user; only test videos and pages captured. DevTools Network tab open throughout.

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Open the privacy page | Paused state, sites and consent match `GET /v1/settings` and `GET /v1/consent` fetched with curl and the same token | R-2 |
| M2 | Pause tracking, confirm | Page says paused; curl shows `trackingPaused: true`; after opening the extension popup it also shows paused | R-3, R-4 |
| M3 | Withdraw consent, confirm; then try to resume | Consent shown as none and tracking paused; resuming shows the consent message and stays paused | R-4, R-8 |
| M4 | Give consent in the extension, capture a video while offline (queued), withdraw consent in the dashboard, go back online and open the popup | The popup shows the consent screen and an empty queue; the extension's service-worker Network log has a `GET /v1/consent` and no `POST /v1/consent` or `POST /v1/sync/items`; nothing new in the database; `GET /v1/consent` with curl still says `active: null` | R-8, R-22, R-23 |
| M5 | Add `HTTPS://Example.COM/path`, then add `example.com` again, then add `not a host!` | First: list shows `example.com`, one `PATCH` in Network. Second and third: inline message, no request | R-5, R-6 |
| M6 | Remove `example.com`; then remove `mail.google.com` and cancel | First: gone, curl agrees. Second: the dialog mentions the default list; Cancel sends nothing | R-6, R-7 |
| M7 | Capture two items, delete a range covering today | "Deleted 2 items."; database count for the user is 0; curl shows the generation raised by 1 | R-10, R-12 |
| M8 | Delete one item from the library list | Item gone after the reload; curl shows the generation raised | R-9, R-12 |
| M9 | Capture an item, open "Delete all data", try the button before and after typing `DELETE` | Disabled until typed; then "Deleted 1 item."; `users`, `user_settings` and `consent_records` rows kept | R-11 |
| M10 | Stop the API container, pause tracking | "Could not reach the API server." only; no stack trace or HTML on the page | R-15 |
| M11 | Sign out in another tab (token revoked) or wait for expiry, then act | "Your session has expired. Sign in again." | R-15 |
| M12 | Look at the export and delete-account buttons with the keyboard and a screen reader (VoiceOver) | Both disabled; the reason is visible and read out | R-14 |
| M13 | Review the Network tab for M1 to M11 | Only `/v1/...` on the dashboard's origin and Firebase Authentication requests; no request body contains a title or captured URL; no `/v1/export` or `/v1/account` | R-14, R-18 |
| M14 | Review the browser console for M1 to M11 | No titles, captured URLs or tokens | R-18 |
| M15 | Sign in as a second Google account while the privacy page is open | Library view, none of the first account's sites or consent shown | R-1 |
| M16 | Start with tracking paused. Take the extension offline and resume in the popup; in the dashboard resume, then pause again; bring the extension back online and open the popup | Tracking stays paused: curl shows `trackingPaused: true`, the popup shows paused, no `PATCH` from the extension | R-24 |
| M17 | Take the extension offline and pause in the popup; add `example.org` to the excluded sites in the dashboard; bring the extension back online | The extension sends `PATCH { trackingPaused: true }`; curl shows paused and `example.org` excluded; the popup shows the R-24 notice (the server's settings did change) | R-24 |
| M18 | Take the extension offline and pause in the popup; in the dashboard pause, then resume; bring the extension back online and open the popup | Tracking paused (curl agrees); the popup shows the "applied after tracking was changed elsewhere" notice; resuming in the popup clears it | R-24 |
| M19 | Click "Export my data" with test data from M1 | A file `topictrail-export-<today UTC>.json` is saved; it matches a curl of `GET /v1/export` (BAC-44 M1); the page shows only the status line | R-26 |
| M20 | Open the privacy page | Email and "Member since" from `GET /v1/me` | R-27 |
| M21 | Open "Delete my account", type a wrong email, then the right one in capitals | Disabled, then enabled; the dialog text matches R-28 and R-30 | R-28, R-30 |
| M22 | With a throwaway Google account that has captured items: confirm the deletion | Signed-out screen with the deletion message; curl with the old token gets `401`; `users` row gone and a tombstone written (BAC-42 M-checks); signing in again starts an empty account | R-29 |
| M23 | Stop the API, confirm the deletion; start it, confirm again | First: the "couldn't confirm" message, dialog open; second: deleted as in M22 | R-29 |
| M24 | Throwaway account, dialog open with the email typed: delete the account with curl first (`DELETE /v1/account` with the same token, standing in for a lost `202`), then confirm in the dashboard | The dashboard gets `401` and still ends at "Your account was deleted." | R-29 |
| M25 | After M22, open the extension on that computer | It shows the session as ended; its queue is still there; removing the extension deletes it (matches R-30's wording) | R-30 |

## 4. Definition of done

- [ ] Decisions in `requirement.md` confirmed by Habib
- [ ] All automated tests in section 2 written and passing
- [ ] Manual checks run and recorded in `CHANGELOG.md`
- [ ] `dashboard/README.md` describes the privacy page and the disabled controls; `extension/README.md` the dashboard changes it picks up
- [ ] BAC-32 `requirement.md` points R-14, R-16 and R-17 at R-22 to R-24 here
- [ ] Feature, dashboard, extension and top-level `CHANGELOG.md` entries written
- [ ] CI green
