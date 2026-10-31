# BAC-32 – Extension sign-in and upload: requirements

Linear: BAC-32 (sprint task 5, 6 h, assignee Habib). Depends on: BAC-26 (done), BAC-39 (defaults; the `description` field). Works against: BAC-33 (sync endpoints) and BAC-31 (token check), which Samuel and Habib build on the server side.
Companion files: `plan.md`, `validation.md`, `CHANGELOG.md`.

## 1. Goal

The extension signs the user in with Firebase and uploads the pending queue to the API. An item leaves the queue only when the server confirms it. Until the real endpoints exist, everything is tested against a mock built from `docs/design/api/openapi.yaml`.

**Time-box.** Firebase sign-in in a Manifest V3 extension is the risky part. The upload client is built first and does not depend on it (plan steps 1 to 3). If sign-in runs over its budget (2 h spike), the demo uses a test token and real sign-in moves to the next sprint (R-18).

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-32 | Sign-in, `SyncClient`, remove items only after `acceptedIds`, mock server from the spec. |
| `openapi.yaml`: *Rules for every request*, *Uploading items* | Bearer ID token on every request; `clientItemId` makes retries safe; 200 with `acceptedIds` and `rejected`; 403, 409, 5xx keep the queue; settings refresh schedule. |
| `openapi.yaml`: `/v1/sync/items`, `/v1/settings`, `/v1/consent`, `Problem` | Request and response shapes and the error codes to branch on. |
| Class diagram v3 | `BrowserExtension.signIn()`; `SyncClient` with `uploadPending()`, `fetchSettings()`, `sendConsent(consent)` and `loginToken`. |
| BAC-26 spec | The queue (`ExtensionStorage`), the consent record with `synced: false` (R-6), and the rule that the local `trackingPaused` is kept until the user changes it (decision 4). |

## 3. In scope

- Sign-in and sign-out in the popup; token refresh; the token attached to every request.
- `SyncClient`: upload the queue, fetch settings, send consent (give and revoke), push the tracking on/off choice.
- Triggers: browser start, after sign-in, a timer, and a new item in the queue.
- Popup status for signed out / signed in / last sync problem.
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

- **R-1** The popup has a "Sign in" button when signed out and shows the signed-in state with a "Sign out" button otherwise. Both have accessible names, and the state is written in words.
- **R-2** Sign-in uses Google through `chrome.identity.launchWebAuthFlow`, exchanged for a Firebase credential with the Firebase REST API (Identity Toolkit and Secure Token). The Firebase JS SDK's popup flow is not used: it loads remote code, which Manifest V3 forbids. *To be proven in the spike (plan step 4).*
- **R-3** The Firebase ID token is kept in `storage.session` (cleared when the browser closes); the refresh token is kept in `storage.local`, so the user stays signed in across restarts. Neither is ever logged, shown or sent anywhere except to Google's token endpoints and, for the ID token, the TopicTrail API.
- **R-4** `getIdToken()` returns a valid token: it refreshes when fewer than 5 minutes remain, and it refreshes at most once at a time when several callers ask together.
- **R-5** Sign-out deletes both tokens. The pending queue is kept. If a **different** account later signs in, the pending queue and the cached consent are cleared first, with a warning like BAC-26 R-26, so one person's captured items are never uploaded to another person's account.
- **R-6** Tracking can be turned on while signed out; items wait in the queue. Nothing leaves the device until the user is signed in (BAC-26 R-19 still holds for signed-out use).

### Requests

- **R-7** Every request to the API carries `Authorization: Bearer <ID token>`. The API base URL comes from build configuration and must be `https` (plain `http` only for `localhost` in development builds). No `userId` is ever sent.
- **R-8** A `401` triggers one token refresh and one retry. If it fails again, the user is shown as signed out, the queue is kept, and nothing else is retried.
- **R-9** Error handling branches on `Problem.code`, never on the message text. Error details and request bodies are never written to the console or any log (NFR-6).

### Upload (`POST /v1/sync/items`)

- **R-10** `uploadPending()` sends the queue oldest first in batches of at most 100 items. An item is sent exactly as stored (`PendingItem`, matching `UploadItem`).
- **R-11** After a `200`, every `clientItemId` in `acceptedIds` **and** in `rejected` is removed with `removeSent`. Nothing else is removed. If `archiveGeneration` in the response is newer than the cached one, settings are fetched again (R-16).
- **R-12** On `403 CONSENT_REQUIRED`, `409 TRACKING_PAUSED`, `429`, any `5xx`, or a network error, the queue is kept untouched and retried later with a growing delay (1 min, 2 min, 4 min, up to 30 min). A success resets the delay. `CONSENT_REQUIRED` also triggers R-14 once.
- **R-13** On `413`, the batch is halved and retried. On `422` (nothing was stored) the batch is split to find the invalid item(s); an item the server still rejects alone as invalid is removed from the queue and counted, without logging its content. *Decision to confirm (section 7).*
- **R-14** Before the first upload, and whenever local consent is marked `synced: false`, the consent is sent (`POST /v1/consent` to give; `DELETE /v1/consent` if it was revoked) and then marked `synced: true`. Upload does not start until this has succeeded.
- **R-15** When the user turns tracking on or off, the new value is pushed with `PATCH /v1/settings` (`{ trackingPaused }`). The server starts every user paused, so without this every upload would get `409`. The change is flagged until the push succeeds, and is retried like R-12.
- **R-16** `fetchSettings()` (`GET /v1/settings`) updates the cached settings with the server's `engagementThreshold`, `continuationTimeSec`, `excludedSites` and `archiveGeneration`. `trackingPaused` is taken from the server only when there is no unpushed local change (BAC-26 decision 4). It runs at browser start, after sign-in, when the popup opens, after an upload that shows a newer `archiveGeneration`, and every 5 minutes (API spec).
- **R-17** Uploads are triggered at browser start, after sign-in, every 5 minutes, and shortly (10 s, combined) after a new item reaches the queue. Only one upload runs at a time, including across the popup and the service worker.

### Fallback and build

- **R-18** If real sign-in is not working, a development-only setting accepts a test ID token. It is compiled out of production builds (a test checks that the built production files do not contain it).
- **R-19** The manifest permissions grow only as needed: `identity`, `alarms`, and host permissions for the API origin and Google's two token endpoints. Still no `tabs`, `activeTab`, content scripts or remote code. This replaces BAC-26 R-21; `manifest.test.ts` is updated to the new exact list.
- **R-20** Everything the client needs to know about the server (base URL, Firebase API key, OAuth client ID) comes from environment variables with an `.env.example`; no value is hard-coded.

### Quality

- **R-21** `npm run lint`, `compile`, `test` and `build` pass in `extension/` (the CI checks).
- **R-22** `SyncClient` and the auth module are plain TypeScript with the network (`fetch`) and the identity API passed in, so tests need no browser. They do not import React.
- **R-23** Bodies the client sends are checked in a test against the `UploadRequest`, `ConsentInput` and `UserSettingsUpdate` schemas in `openapi.yaml`, so the client cannot drift from the spec.
- **R-24** Names follow the class diagram. `sendConsent` also covers revocation, and the settings push (R-15) is new: it is added to the class diagram as `SyncClient.updateSettings(partial)` and `BrowserExtension.signOut()` in the same pull request that adds the code, with a changelog entry.

## 6. Prerequisites (outside the code)

1. A Firebase project with Google sign-in enabled, and a Google OAuth client of type *Web application* whose redirect URI is `https://<extension-id>.chromiumapp.org/`.
2. A **stable extension ID**: a `key` in the manifest, otherwise the ID (and the redirect URI) changes per machine.
3. For the demo: the BAC-33 endpoints, or the mock server from `validation.md`.

Samuel and Habib decide who creates the Firebase project (the stack decision names Firebase Authentication). If it is not ready when the spike starts, R-18 applies.

## 7. Decisions to confirm

1. **Gate on sign-in only for upload, not for tracking (R-6).** Alternative: require sign-in before tracking can be turned on.
2. **Invalid items are dropped after being isolated (R-13).** Otherwise one malformed item blocks the whole queue forever. They are counted, not logged with content.
3. **Different account clears the queue (R-5).** The alternative, uploading it to whoever signs in next, is a privacy risk.
4. **REST + `launchWebAuthFlow` instead of the Firebase SDK (R-2).** Fallback if the spike fails: an offscreen document hosting the SDK, or R-18.
