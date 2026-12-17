# BAC-32 – validation

Automated tests are the main proof. The manual checks cover what needs real Chrome and Google.

## 1. Commands (in `extension/`, same as CI)

```sh
npm run lint
npm run compile
npm test
npm run build
```

All four must pass (R-23).

## 2. Automated tests (fake `fetch`, fake identity API, Firebase SDK replaced)

### `lib/extensionStorage.test.ts`

| Test | Requirement |
|---|---|
| Items saved as account A are not visible to account B, and the other way round | R-6 |
| Consent, settings and the "couldn't upload" list are separate per account | R-6 |
| `waitingCountFor(A)` while B is active returns A's count | R-7 |
| `deleteAccountData(A)` removes only A's keys | R-7 |
| With no active account, `savePending` refuses and `getSettings` returns paused | R-8 |
| Unowned BAC-26 keys stay untouched and are not assigned, read or sent on first sign-in; the user gives fresh consent | R-8 |
| The BAC-26 storage tests still pass with an active test account | R-6 |

### `lib/keptItems.test.ts` (BAC-89)

| Test | Requirement |
|---|---|
| TC-E05 replayed through sign-in, storage, scheduler and sync client, with and without service-worker restarts: an item captured offline and kept at the switch never reaches the other account and uploads with the first sync after its own account signs in again | R-6, R-7 |
| A refused sign-up (`SIGNUP_CLOSED`) signs out with its notice, sends nothing and keeps the item; it uploads once the account is allowed | R-6, R-10 |

### `lib/syncClient.test.ts`

| Test | Requirement |
|---|---|
| Every request has `Authorization: Bearer <token>` and no `userId` anywhere | R-9 |
| `http://` base URL is refused except `localhost` in a development build | R-9, R-22 |
| 250 queued items go out as batches of 100, 100, 50, oldest first | R-12 |
| Only the active account's items are sent | R-6, R-12 |
| After a 200, accepted **and** rejected IDs are removed; other items stay | R-13 |
| Same items sent again are reported accepted again and the queue ends empty | R-13 |
| Response with a newer `archiveGeneration` triggers a settings fetch | R-13, R-18 |
| 403 `CONSENT_REQUIRED`, 409 `TRACKING_PAUSED`, 429, 500, 503 and a network error each leave the queue unchanged | R-14 |
| Branching uses `code`, not `title` or `detail` | R-11 |
| 401 forces one refresh and retries once; a second 401 reports "session expired" and keeps the queue | R-10 |
| A second 401 with code `SIGNUP_CLOSED` reports "sign-up closed" instead and keeps the queue (added 2026-12-02) | R-10 |
| 413 halves the batch until it fits | R-15 |
| 422 isolates the one invalid item among 5: it moves to `failedItems`, the other 4 upload | R-15 |
| A 200 response's explicitly rejected IDs follow R-13 and are not confused with an item isolated by 422 | R-13, R-15 |
| Console output during all of the above contains no URL, title, description or token | R-3, R-11 |
| Unsynced consent is sent before the first upload; upload waits until it succeeded | R-16 |
| Revoked, unsynced consent is sent with `DELETE /v1/consent` | R-16 |
| Turning tracking on pushes `PATCH /v1/settings`; a failed push is retried and the flag stays | R-17 |
| Fetch keeps the local `trackingPaused` while a push is pending, takes the server's otherwise | R-18 |
| Fetch updates threshold, continuation time, excluded sites and generation | R-18 |
| Bodies for upload, consent and settings validate against the schemas in `openapi.yaml` | R-25 |

### `lib/syncScheduler.test.ts`

| Test | Requirement |
|---|---|
| Triggers: browser start, after sign-in, 5-minute alarm, new queue item (several items within 10 s give one sync) | R-18, R-19 |
| Two simultaneous triggers (popup and service worker) result in one sync | R-19 |
| Delay grows 1, 2, 4 min up to 30 min on failures, respects `Retry-After`, and resets after a success | R-14 |
| Nothing is sent while signed out | R-8 |

### `lib/auth.test.ts`

| Test | Requirement |
|---|---|
| Sign-in calls `launchWebAuthFlow`, passes the Google ID token to `signInWithCredential`, and sets the active account | R-2, R-6 |
| A cancelled Google window leaves the user signed out without an error message containing tokens | R-2, R-3 |
| `getIdToken()` returns the SDK's token; after a 401 it asks for a forced refresh | R-4, R-10 |
| Sign-out ends the session, clears the active account and keeps the account's data | R-5 |
| Signing in as a different account with items waiting reports the switch (email, count) before it becomes active | R-7 |
| Keep, Delete and Cancel do what R-7 says; the warning survives a service-worker restart | R-7 |
| Tokens never appear in console output | R-3, R-11 |
| Test token gives the account from its payload and survives a restart | R-20 |
| `npm run build` runs `scripts/check-production-build.mjs`, which fails if the output contains the test-token code or value (checked once by pointing it at a development build) | R-20 |

### Popup and manifest

| Test | Requirement |
|---|---|
| With no account, the popup shows only "Sign in with Google" (accessible name, text state); no consent screen or toggle | R-1, R-8 |
| After sign-in without consent, the consent screen shows; with consent, the main screen with email and "Sign out" | R-1 |
| The switch warning names both accounts and the count, focuses **Keep them**; each button sends its choice | R-7 |
| The "couldn't upload" list shows count, titles and sites; items can be deleted one by one and all at once | R-15 |
| `manifest.test.ts`: permissions are exactly `storage`, `identity`, `alarms`; host permissions are only the API origin; no `tabs`, `activeTab`, content scripts | R-21 |

## 3. Manual checks (Chrome, mock or real API)

| ID | Steps | Expected | Req. |
|---|---|---|---|
| M1 | `npm run mock-api`; `.env.local` with its URL and a test token; `npm run dev`. Sign in, consent, turn tracking on, press **Add a test item** 3 times. | Within 10 s of the last item the popup says nothing is waiting; the mock printed a consent call, a settings push and one upload. | R-12 to R-19 |
| M2 | In the mock's terminal type `o` + Enter (offline), add an item, close the popup; after a minute type `o` + Enter again. (Stopping the mock instead would also wipe its stored consent and settings.) | Popup says it cannot reach TopicTrail; item stays queued; retry delays grow; the timed retry uploads it with the popup closed. | R-14 |
| M3 | Sign in with real Google. Close Chrome and run `npm run dev` again (it keeps its profile in `.wxt/chrome-data`). | Still signed in after restart; popup shows the email. | R-2 to R-4 |
| M4 | As account A, queue items with the mock stopped. Sign out, sign in as B. | Warning names A and the count. **Keep them**: B's popup shows an empty queue; signing back in as A uploads A's items to A. Repeat with **Delete them**: A's items are gone. | R-6, R-7 |
| M5 | `npm run build` with a test token in `.env.local`. | The build ends with "contains no test-token code". | R-20 |
| M6 | Open the network panel for the service worker during M1 and M3. | Only the API origin and Google's sign-in endpoints are contacted; no other hosts. | R-21 |

Results of the manual checks are written into this folder's `CHANGELOG.md` with the date, as in BAC-26.
