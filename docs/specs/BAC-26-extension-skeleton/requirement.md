# BAC-26 – Extension skeleton: requirements

Linear: BAC-26 (sprint task 3, 12 h, assignee Habib). Blocks BAC-32 (extension sign-in and upload).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

A Manifest V3 Chrome extension in `extension/` that has the **privacy shell** in place before any capture code exists: the user must opt in, tracking is paused until they say otherwise, the extension shows whether tracking is on, and pending items wait in a local queue ready for the upload in BAC-32.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-26 | The three deliverables: popup toggle and indicator, consent screen, local queue. |
| Class diagram v3 | `BrowserExtension` (`toggleTracking`, `showIndicator`, `openPrivacySettings`), `ConsentManager` (`requestOptIn`, `isAllowed`, `revoke`), `ExtensionStorage` (`savePending`, `loadPending`, `removeSent`, `getSettings`, `updateSettings`). |
| CRC cards | `ExtensionStorage` knows the pending items and a cached copy of `UserSettings`; `ConsentManager` collaborates with `BrowserExtension`, `ContentCaptureScript` and `SyncClient`. |
| `docs/design/api/openapi.yaml` | Shapes the stored data must match: `UploadItem`, `UserSettings`, `ConsentInput`, `ConsentRecord`; rules for `clientItemId`, `archiveGeneration` and revocation. |
| NFR-5, NFR-9 | Explicit opt-in; a persistent "tracking is on" indicator. |

## 3. In scope

- WXT + React + TypeScript extension with a Manifest V3 manifest (the starter from BAC-25 is the base).
- `ConsentManager`, `ExtensionStorage` and the popup UI described below.
- A toolbar badge as the persistent indicator.
- Unit and component tests, run by the existing CI.

## 4. Out of scope (other issues)

| Not here | Where it belongs |
|---|---|
| Sign-in (`signIn()`), `SyncClient`, uploading, fetching settings, sending consent to the server | BAC-32, BAC-33 |
| `ContentCaptureScript`, `EngagementDetector`, reading pages or YouTube playback, `isCaptureAllowed(url)` | later capture issues |
| Excluded-sites editing UI, the privacy settings page behind `openPrivacySettings()` beyond a link or placeholder | later |
| Final consent wording and privacy notice | BAC-30; this issue uses a placeholder text with a version string |

## 5. Requirements

Each requirement has an ID that `validation.md` uses.

### Consent (NFR-5)

- **R-1** On first run, and whenever there is no active consent, the popup shows the consent screen and nothing else. No other screen can be reached. *Since BAC-32 (R-1): the sign-in screen comes first; the consent screen follows once an account is signed in.*
- **R-2** The consent screen lists the content types the extension can capture (`VIDEO`, `ARTICLE`, from `ContentType`) as separate choices, none pre-selected. The user must select at least one before the agree button is enabled (the API requires `allowedTypes` to have at least one entry).
- **R-3** Agreeing saves a consent record locally with `consentVersion`, `allowedTypes` and `givenAt`, matching `ConsentInput`/`ConsentRecord`. Agreeing saves tracking as paused, including when renewing an outdated consent; turning it on requires a separate toggle choice.
- **R-4** `ConsentManager.isAllowed(contentType)` is true only when there is an active (not revoked) consent record that lists that type.
- **R-5** `ConsentManager.revoke()` sets `revokedAt` on the active record, sets `trackingPaused` to `true`, and empties the pending queue (API rule: revoking consent also pauses tracking; items captured under that consent must not be uploaded). The queue is only emptied after the user has confirmed the warning in R-26; `revoke()` itself is never called without that confirmation. After revoking, the popup shows the consent screen again.
- **R-6** A saved consent that is not yet known to the server is marked as not synced, so BAC-32 can send it with `sendConsent`. The skeleton does not call the server.
- **R-7** If the stored `consentVersion` differs from the current `CONSENT_VERSION` constant, consent counts as missing and R-1 applies.

### Tracking toggle and indicator (NFR-9)

- **R-8** `trackingPaused` is `true` on a fresh install and stays `true` until the user turns tracking on.
- **R-9** With active consent, the popup shows a toggle. Turning it on sets `trackingPaused` to `false`; turning it off sets it to `true`. The state is saved in the cached settings, so it survives closing the popup and restarting the browser.
- **R-10** The popup always shows the state in words, "Tracking is on" or "Tracking is paused", not by colour alone.
- **R-11** The toolbar badge shows the state while the popup is closed: a visible "ON" badge when tracking is on, no badge when paused. It is correct after a browser restart and after the state changes from any popup. Missing, revoked or outdated consent always clears the badge, even if the saved toggle was on.
- **R-12** The popup has a link or button for privacy settings (`openPrivacySettings()`). In this issue it may open a placeholder page; it must exist so NFR-9's "link into the controls" has a place to land.

### Local queue and settings cache

- **R-13** `ExtensionStorage.savePending(item)` stores an item in the queue. The item has the shape of `UploadItem` in the API spec. The caller gives the capture fields; storage adds a `clientItemId` (UUID v4) and the `archiveGeneration` from the cached settings.
- **R-14** `clientItemId` never changes after creation and is unique per item.
- **R-15** `loadPending()` returns items oldest first. `removeSent(ids)` removes exactly the items whose `clientItemId` is in `ids` and ignores unknown ids.
- **R-16** Saving an item whose `clientItemId` is already queued replaces nothing and adds nothing (idempotent).
- **R-17** Concurrent `savePending` and `removeSent` calls must not lose items, including calls from independently loaded extension pages and the service worker. Future content scripts route writes through the background context.
- **R-18** `getSettings()` returns the cached `UserSettings`; on a fresh install it returns the defaults: `trackingPaused: true`, `archiveGeneration: 0`, `engagementThreshold: 0.1`, `excludedSites` empty (the server fills the real default list in BAC-33), `continuationTimeSec` 5 (BAC-39). `updateSettings(partial)` merges and saves.
- **R-19** Queue and settings live in `chrome.storage.local` only. Nothing is sent over the network. *Since BAC-32: stored per account (R-6), and uploaded by `SyncClient` (R-12 to R-19).*

### Manifest and privacy hygiene

- **R-20** `manifest_version` is 3.
- **R-21** Permissions are limited to `storage`. No `host_permissions`, no `content_scripts`, no `tabs`, no `activeTab`, no remote code. *Replaced by BAC-32 R-21: `storage`, `identity`, `alarms` and the API origin as the only host permission.*
- **R-22** The skeleton has no code path that captures anything from a page. The queue is filled only by tests or a dev helper until the capture issues land.

### Warning before pending items are deleted

- **R-26** "Withdraw consent" never deletes anything silently. It first shows a warning that states: tracking will stop, consent will be withdrawn, and the items not yet uploaded will be **permanently deleted** from this browser. The warning shows how many items are waiting (and says so if there are none). It has two buttons, "Cancel" and "Withdraw and delete". Cancel (or closing the popup) changes nothing: consent, tracking state and queue stay as they were. Only "Withdraw and delete" calls `revoke()`.

### Quality

- **R-23** `npm run lint`, `npm run compile`, `npm test` and `npm run build` pass in `extension/` (the same checks as CI).
- **R-24** `ConsentManager` and `ExtensionStorage` are plain TypeScript modules that do not import React, so the capture script and `SyncClient` can use them later.
- **R-25** Names follow the class diagram (`ConsentManager`, `ExtensionStorage`, `savePending`, …). If the implementation needs a concept the diagram lacks, the diagram is updated too (project rule), and `CHANGELOG.md` gets an entry.

## 6. Decisions made here (to confirm)

1. **Revoking deletes the queue, but only after a warning the user confirms (R-26).** The API spec says revocation raises `archiveGeneration` and stale items are rejected anyway, so pending items can never be uploaded after revoking; the user is told this before it happens instead of the queue vanishing silently. (Changed from the first draft after review.)
2. **Consent version is a constant with placeholder text.** BAC-30 replaces the wording and bumps the version.
3. **Agreeing to consent does not start tracking.** The user makes a second, separate choice (the toggle), matching "paused by default".
4. **Default settings are local.** The server's real defaults arrive with `fetchSettings()` in BAC-32; a fresh `GET /settings` will overwrite the cache, except that the local `trackingPaused` is kept until the user changes it.

## 7. Open questions

- Should the queue have a size limit (for example 1,000 items) so it cannot fill `chrome.storage.local`? Not needed for the skeleton; capture issues must decide.
- Should the consent screen be a popup view or a full options page? The skeleton uses the popup; a longer privacy text may need a page.
