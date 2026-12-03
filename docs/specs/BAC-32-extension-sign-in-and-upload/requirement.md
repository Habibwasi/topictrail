# BAC-32 – Extension sign-in and upload: requirements

Linear: BAC-32 (sprint task 5, 6 h, assignee Habib). Depends on: BAC-26 (done), BAC-39 (defaults; the `description` field). Works against: BAC-33 (sync endpoints) and BAC-31 (token check), which Samuel and Habib build on the server side.
Companion files: `plan.md`, `validation.md`, `CHANGELOG.md`.

## 1. Goal

The user signs in with Google (Firebase Authentication) before anything else; only then can they consent and turn tracking on. The extension uploads each account's pending queue to that account only. An item leaves the queue only when the server confirms it. Until the real endpoints exist, everything is tested against a mock built from `docs/design/api/openapi.yaml`.

**Time-box.** Firebase sign-in in a Manifest V3 extension is the risky part. The upload client is built first and does not depend on it (plan steps 1 to 4). If sign-in runs over its budget (2 h spike), the demo uses a test token and real sign-in moves to the next sprint (R-20).

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-32 | Sign-in, `SyncClient`, remove items only after `acceptedIds`, mock server from the spec. |
| `openapi.yaml`: *Rules for every request*, *Uploading items* | Bearer ID token on every request; `clientItemId` makes retries safe; 200 with `acceptedIds` and `rejected`; 403, 409, 5xx keep the queue; settings refresh schedule. |
| `openapi.yaml`: `/v1/sync/items`, `/v1/settings`, `/v1/consent`, `Problem` | Request and response shapes and the error codes to branch on. |
| Class diagram v3 | `BrowserExtension.signIn()`; `SyncClient` with `uploadPending()`, `fetchSettings()`, `sendConsent(consent)` and `loginToken`. |
| BAC-26 spec | The queue (`ExtensionStorage`), the consent record with `synced: false` (R-6), and the rule that the local `trackingPaused` is kept until the user changes it (decision 4). |
| Firebase docs, *Authenticate with Firebase in a Chrome extension* | The `firebase/auth/web-extension` build, which loads no remote code and supports `signInWithCredential`. |

## 3. In scope

- Sign-in as the first screen; sign-out; token refresh; the token attached to every request.
- Storage per account: queue, consent, settings and the "couldn't upload" list belong to the account that was signed in.
- `SyncClient`: upload the queue, fetch settings, send consent (give and revoke), push the tracking on/off choice.
- Triggers: browser start, after sign-in, a timer, and a new item in the queue.
- Popup: sign-in screen, account-switch warning, sync status, the "couldn't upload" list.
- A mock server and tests for all of the above.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Server endpoints and Firebase token verification | BAC-33, BAC-31 |
| Capturing anything from pages or YouTube | BAC-8, BAC-9 and later |
| Dashboard login | BAC-27 and later |
| Creating the Firebase project and OAuth client | Prerequisite, see section 6 |
| Excluded-sites editing, data deletion UI | later |

## 5. Requirements

### Sign-in

- **R-1** Sign-in is the starting point. When no account is signed in, the popup shows only the sign-in screen ("Sign in with Google"); the consent screen and the tracking toggle are reached only after sign-in. Signed in, the popup shows the account's email and a "Sign out" button. All buttons have accessible names, and the state is written in words.
- **R-2** Sign-in runs in the background service worker (the popup closes when Google's window takes focus). It uses `chrome.identity.launchWebAuthFlow` to get a Google ID token, then `signInWithCredential` from the Firebase SDK's extension build (`firebase/auth/web-extension`). The SDK's popup and redirect flows are not used: they load remote code, which Manifest V3 forbids. *Proven on 2026-11-03 (validation M3).*
- **R-3** The Firebase SDK keeps the session (its default persistence, in the extension's own storage), so the user stays signed in across browser restarts. Tokens are never logged, shown, or sent anywhere except to Google's sign-in endpoints and, for the ID token, the TopicTrail API.
- **R-4** `getIdToken()` returns a valid ID token through the SDK, which refreshes it before it expires. A forced refresh is used after a `401` (R-10).
- **R-5** Sign-out ends the Firebase session and stops capturing at once. The account's queue, consent, settings and "couldn't upload" list stay on the device for when the same account signs in again.

### Accounts on one device

- **R-6** The queue, consent, settings, "couldn't upload" list and sync state are stored **per account**, keyed by the Firebase user ID. Every item belongs to the account that was signed in when it was queued and is only ever uploaded to that account.
- **R-7** Signing in with a different account than the last one shows a clear warning first: the other account's email, how many of its items have not been uploaded yet, and that they stay on this device and upload only when that account signs in again. The user picks **Keep them** (default, focused), **Delete them** (removes that account's local data) or **Cancel** (signs the new account out again). The warning survives the popup closing during Google sign-in and is answered when the popup is opened again. Signing in again as the same account shows no warning, and neither does switching when the other account has nothing waiting.
- **R-8** Without a signed-in account nothing is queued, nothing is sent, and the badge shows tracking as off. Data written by BAC-26 builds before accounts existed has no known owner: it is never moved into an account, never read and never sent, and consent given before accounts existed is not carried over (the signed-in user gives consent themselves, R-4). It stays untouched in local storage until the team decides how to offer import or deletion.

### Requests

- **R-9** Every request to the API carries `Authorization: Bearer <ID token>`. The API base URL comes from build configuration and must be `https` (plain `http` only for `localhost` in development builds). No `userId` is ever sent.
- **R-10** A `401` triggers one forced token refresh and one retry. If it fails again, the user is shown as signed out (session expired), the queue is kept, and nothing else is retried. A second `401` with code `SIGNUP_CLOSED` signs out the same way but says the account isn't allowed yet (BAC-42 R-19, added 2026-12-02).
- **R-11** Error handling branches on `Problem.code` (or the HTTP status when there is no problem body), never on the message text. Error details and request bodies are never written to the console or any log (NFR-6).

### Upload (`POST /v1/sync/items`)

- **R-12** `uploadPending()` sends the active account's queue oldest first in batches of at most 100 items. An item is sent exactly as stored (`PendingItem`, matching `UploadItem`).
- **R-13** After a `200`, every `clientItemId` in `acceptedIds` **and** in `rejected` is removed with `removeSent`. Nothing else is removed. If `archiveGeneration` in the response is newer than the cached one, settings are fetched again (R-18).
- **R-14** On `403 CONSENT_REQUIRED`, `409 TRACKING_PAUSED`, `429`, any `5xx`, or a network error, the queue is kept untouched and retried later with a growing delay (1 min, 2 min, 4 min, up to 30 min; at least `Retry-After` on a `429`). A success resets the delay. `CONSENT_REQUIRED` also triggers R-16 once. *(Changed by BAC-59 R-23: a `403 CONSENT_REQUIRED` keeps the queue and checks `GET /v1/consent`; it no longer marks a synced consent unsynced.)*
- **R-15** On `413`, the batch is halved and retried. On `422` (nothing was stored) the batch is split to find the invalid item(s). An item the server still rejects alone as invalid is **moved** from the queue to the account's "couldn't upload" list, so it cannot block the items behind it. This isolation path is distinct from IDs explicitly returned in a successful response's `rejected` list, which R-13 removes. The popup shows how many items are on that list, lets the user see each one (title and site) and delete them one by one or all at once. Their content is never logged.
- **R-16** Before the first upload, and whenever local consent is marked `synced: false`, the consent is sent (`POST /v1/consent` to give; `DELETE /v1/consent` if it was revoked) and then marked `synced: true`. Upload does not start until this has succeeded. *(Changed by BAC-59 R-22 and R-23: a consent the server already had is never sent again; a synced, active consent is checked with `GET /v1/consent` on every full sync.)*
- **R-17** When the user turns tracking on or off, the new value is pushed with `PATCH /v1/settings` (`{ trackingPaused }`). The server starts every user paused, so without this every upload would get `409`. The change is flagged until the push succeeds, and is retried like R-14.
- **R-18** `fetchSettings()` (`GET /v1/settings`) updates the cached settings with the server's `engagementThreshold`, `continuationTimeSec`, `excludedSites` and `archiveGeneration`. `trackingPaused` is taken from the server only when there is no unpushed local change (BAC-26 decision 4). It runs at browser start, after sign-in, when the popup opens, after an upload that shows a newer `archiveGeneration`, and every 5 minutes (API spec).
- **R-19** A sync (consent, settings push, upload) is triggered at browser start, after sign-in, every 5 minutes, and shortly (10 s, combined) after a new item reaches the queue. Only one sync runs at a time, including across the popup and the service worker.

### Fallback and build

- **R-20** If real sign-in is not working, a development-only setting accepts a test ID token (its user ID and email are read from the token). It is compiled out of production builds (a test checks that the built production files do not contain it).
- **R-21** The manifest permissions grow only as needed: `identity`, `alarms`, and a host permission for the API origin. Google's sign-in endpoints are reached without host permissions (they allow cross-origin calls); if the spike shows otherwise, their exact origins are added (M3 on 2026-11-03: none needed). Still no `tabs`, `activeTab`, content scripts or remote code. (BAC-8 R-17 later adds one content script, for `https://www.youtube.com/*` only.) This replaces BAC-26 R-21; `manifest.test.ts` is updated to the new exact list. (BAC-48 R-29 later adds `activeTab`, for the popup's "Don't capture <host>" button, and `notifications`, for the tracking reminders; still no `tabs` or `scripting`.)
- **R-22** Everything the client needs to know about the server (API base URL, Firebase API key, auth domain and project ID, OAuth client ID) comes from environment variables with an `.env.example`; no value is hard-coded.

### Quality

- **R-23** `npm run lint`, `compile`, `test` and `build` pass in `extension/` (the CI checks).
- **R-24** `SyncClient` is plain TypeScript with `fetch` and `getIdToken` passed in, so its tests need neither a browser nor Firebase. The auth module wraps the Firebase SDK and the identity API behind a small interface that tests replace. Neither imports React.
- **R-25** Bodies the client sends are checked in a test against the `UploadRequest`, `ConsentInput` and `UserSettingsUpdate` schemas in `openapi.yaml`, so the client cannot drift from the spec.
- **R-26** Names follow the class diagram. New in the class diagram, in the same pull request as the code, with a changelog entry: `SyncClient.updateSettings(partial)` (R-17), `BrowserExtension.signOut()` (R-5), and `ExtensionStorage.failedItems` (R-15). `sendConsent` also covers revocation. Storing per account (R-6) is a storage detail and stays out of the diagram.

## 6. Prerequisites (outside the code)

1. A Firebase project with Google sign-in enabled, and a Google OAuth client of type *Web application* whose redirect URI is `https://<extension-id>.chromiumapp.org/`.
2. A **stable extension ID**: a `key` in the manifest, otherwise the ID (and the redirect URI) changes per machine.
3. For the demo: the BAC-33 endpoints, or the mock server from `validation.md`.

Done on 2026-11-03 (Habib): Firebase project `topictrail` with Google sign-in; Google Auth Platform in *Testing*, so only accounts on its test-user list can sign in (Samuel's account must be added there); a *Web application* OAuth client whose redirect URI is `https://mhccmpmadnnjcbkoofgcedgfmjdkhndm.chromiumapp.org/`. That extension ID comes from the `WXT_EXTENSION_KEY` value, which Habib shares privately together with the other `.env.local` values; the private key is kept outside the repo. Before users outside the test list can sign in, the consent screen needs a public home page, privacy policy and terms of service.

## 7. Decisions (agreed by Habib 2026-11-03; Samuel reviews in the pull request)

1. **Sign-in comes first (R-1, R-8).** Tracking needs an account; there is no signed-out capturing. This also means every queued item has an owner. Replaces the draft's "tracking works while signed out".
2. **Invalid items are moved aside, not dropped silently (R-15).** They leave the queue so one malformed item cannot block it forever, and the user can see and delete them.
3. **Each account keeps its own queue (R-6, R-7).** Switching accounts never uploads one person's items to another account and never deletes them without asking; a clear warning offers to keep or delete them. Replaces the draft's "a different account clears the queue".
4. **`launchWebAuthFlow` + the Firebase SDK's extension build (R-2).** Chrome's identity API opens Google's sign-in window; the SDK handles the session and token refresh, and loads no remote code. Replaces the draft's hand-written REST calls. Fallback if the spike fails: R-20 (test token), then an offscreen document next sprint.
