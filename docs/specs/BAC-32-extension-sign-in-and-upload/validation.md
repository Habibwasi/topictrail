# BAC-32 – validation

Automated tests are the main proof. The manual checks cover what needs real Chrome and Google.

## 1. Commands (in `extension/`, same as CI)

```sh
npm run lint
npm run compile
npm test
npm run build
```

All four must pass (R-21).

## 2. Automated tests (fake `fetch` and fake identity API)

### `lib/syncClient.test.ts`

| Test | Requirement |
|---|---|
| Every request has `Authorization: Bearer <token>` and no `userId` anywhere | R-7 |
| `http://` base URL is refused except `localhost` in a development build | R-7, R-20 |
| 250 queued items go out as batches of 100, 100, 50, oldest first | R-10 |
| After a 200, accepted **and** rejected IDs are removed; other items stay | R-11 |
| Same items sent again are reported accepted again and the queue ends empty | R-11 |
| Response with a newer `archiveGeneration` triggers a settings fetch | R-11, R-16 |
| 403 `CONSENT_REQUIRED`, 409 `TRACKING_PAUSED`, 429, 500, 503 and a network error each leave the queue unchanged | R-12 |
| Branching uses `code`, not `title` or `detail` | R-9 |
| 401 refreshes once and retries once; a second 401 marks signed out and keeps the queue | R-8 |
| 413 halves the batch until it fits | R-13 |
| 422 isolates the one invalid item among 5, removes only it, uploads the other 4 | R-13 |
| Console output during all of the above contains no URL, title, description or token | R-9 |
| Unsynced consent is sent before the first upload; upload waits until it succeeded | R-14 |
| Revoked, unsynced consent is sent with `DELETE /v1/consent` | R-14 |
| Turning tracking on pushes `PATCH /v1/settings`; a failed push is retried and the flag stays | R-15 |
| Fetch keeps the local `trackingPaused` while a push is pending, takes the server's otherwise | R-16 |
| Fetch updates threshold, continuation time, excluded sites and generation | R-16 |
| Bodies for upload, consent and settings validate against the schemas in `openapi.yaml` | R-23 |

### `lib/syncScheduler.test.ts`

| Test | Requirement |
|---|---|
| Triggers: browser start, after sign-in, 5-minute alarm, new queue item (several items within 10 s give one upload) | R-16, R-17 |
| Two simultaneous triggers (popup and service worker) result in one upload | R-17 |
| Delay grows 1, 2, 4 min up to 30 min on failures and resets after a success | R-12 |
| Nothing is sent while signed out, and the queue still grows | R-6 |

### `lib/auth.test.ts`

| Test | Requirement |
|---|---|
| Sign-in stores the ID token in session storage and the refresh token in local storage | R-3 |
| Token with fewer than 5 minutes left is refreshed; 10 simultaneous callers cause one refresh | R-4 |
| Sign-out removes both tokens and keeps the queue | R-5 |
| Signing in as a different account clears queue and cached consent first | R-5 |
| Tokens never appear in console output | R-3, R-9 |
| Test token works in a development build; the production build output does not contain it | R-18 |

### Popup and manifest

| Test | Requirement |
|---|---|
| Signed-out popup shows "Sign in" with an accessible name and a text state; signed-in shows "Sign out" | R-1 |
| Tracking toggle works while signed out | R-6 |
| `manifest.test.ts`: permissions are exactly `storage`, `identity`, `alarms`; host permissions are only the API origin and the two Google token endpoints; no `tabs`, `activeTab`, content scripts | R-19 |

## 3. Manual checks (Chrome, mock or real API)

| ID | Steps | Expected | Req. |
|---|---|---|---|
| M1 | Run the Prism mock of `openapi.yaml`, build the extension with its URL, queue 3 items with the dev helper, sign in with the test token. | Within a minute the queue is empty; the mock saw one consent call, one settings call and one upload. | R-10 to R-17 |
| M2 | Stop the mock, add an item, wait; start the mock. | Item stays queued, retry delays grow, then it uploads. | R-12 |
| M3 | Sign in with real Google (once the Firebase project exists). Reload the extension, restart Chrome. | Still signed in after restart; popup shows the signed-in state. | R-2 to R-4 |
| M4 | Sign out, then sign in with another Google account. | Warning appears; queue and consent are cleared before the new account is used. | R-5 |
| M5 | Build for production and search the files for the test-token setting. | Not found. | R-18 |
| M6 | Open the browser's network panel for the service worker during M1. | Only the API origin and Google's token endpoints are contacted; no third-party hosts. | R-19 |

Results of the manual checks are written into this folder's `CHANGELOG.md` with the date, as in BAC-26.
