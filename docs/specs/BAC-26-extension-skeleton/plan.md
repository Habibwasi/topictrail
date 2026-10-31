# BAC-26 – Extension skeleton: plan

Requirements: `requirement.md` (R-1 … R-25). Proof: `validation.md`.
Estimate: 12 h. Work in small commits on a new branch from `main`: `habibwasi9/bac-26-extension-skeleton-wxt-react-typescript`.

## 1. Starting point

`extension/` already has the BAC-25 starter: WXT 0.21 + React 19 + TypeScript, a popup that shows a heading, an empty `entrypoints/background.ts`, ESLint, `tsc --noEmit`, and Vitest (jsdom + `WxtVitest()` plugin, which provides a fake `browser` API and WXT storage). CI runs lint, compile, test and build.

## 2. Target layout

```
extension/
  lib/                        # plain TypeScript, no React (R-24)
    types.ts                  # ContentType, UserSettings, ConsentRecord, PendingItem (match openapi.yaml)
    consentVersion.ts         # CONSENT_VERSION + placeholder consent text
    extensionStorage.ts       # ExtensionStorage
    consentManager.ts         # ConsentManager
    badge.ts                  # updateBadge(trackingPaused)
  entrypoints/
    background.ts             # sets badge on startup and on storage change
    popup/
      App.tsx                 # picks the screen: Consent | Main
      ConsentScreen.tsx
      MainScreen.tsx          # toggle, status text, privacy link
      useExtensionState.ts    # hook: reads storage, re-renders on change
    privacy/                  # placeholder page for openPrivacySettings() (R-12)
      index.html, main.tsx
  wxt.config.ts               # permissions: ['storage']
```

`lib/` follows WXT's convention of auto-importable folders only if configured; use explicit imports to keep it plain.

## 3. Data model (local, mirrors the API spec)

Stored in `chrome.storage.local` through WXT's `storage` helper, three keys:

| Key | Type | Notes |
|---|---|---|
| `local:settings` | `UserSettings` (without server-only `updatedAt` required) | Defaults from R-18. |
| `local:consent` | `{ record: ConsentRecord-like, synced: boolean } \| null` | `record` has `consentVersion`, `allowedTypes`, `givenAt`, `revokedAt?`. `synced: false` until BAC-32 sends it. |
| `local:pendingItems` | `PendingItem[]` | `PendingItem` = `UploadItem` from the spec. |

Keeping the types in `lib/types.ts` (hand-written for now, small). When the server exists we can generate them from `openapi.yaml`; that is not part of this issue.

## 4. Steps

Each step ends with `npm run lint && npm run compile && npm test` green.

### Step 1 – Branch and manifest (0.5 h)
1. `git switch main && git pull`, then create the branch above.
2. `wxt.config.ts`: add `permissions: ['storage']`. Confirm in the build output that there are no host permissions or content scripts. (R-20, R-21)

### Step 2 – Types and constants (0.5 h)
1. `lib/types.ts`: `ContentType = 'VIDEO' | 'ARTICLE'`, `UserSettings`, `StoredConsent`, `PendingItem`, with comments pointing to the schema names in `openapi.yaml`.
2. `lib/consentVersion.ts`: `CONSENT_VERSION = 'draft-1'` and the placeholder text (what is captured, where it goes, that tracking starts paused). Marked as placeholder until BAC-30.

### Step 3 – ExtensionStorage (2.5 h, test first)
Write `extensionStorage.test.ts` first from `validation.md` section 2, then implement:
- `getSettings()`, `updateSettings(partial)`: merge over defaults (R-18).
- `savePending(captureFields)`: adds `clientItemId = crypto.randomUUID()` and `archiveGeneration` from settings, appends (R-13, R-14). If a `clientItemId` is passed in and already queued, do nothing (R-16).
- `loadPending()`: oldest first (R-15). `removeSent(ids)` (R-15).
- `clearPending()`: used by `ConsentManager.revoke()`. This method is not in the class diagram; it is a helper for `removeSent` of everything, so no diagram change unless we decide it is a real concept (see R-25).
- All storage writes use the named Web Lock `topictrail-storage-write`, shared by extension pages and the service worker, so independently loaded contexts cannot overwrite each other (R-17). Future content scripts must route writes through the background context because their web-platform locks belong to the host page origin.

### Step 4 – ConsentManager (1.5 h, test first)
- `requestOptIn(allowedTypes)`: validates at least one known type, stores the record with `givenAt = now`, `synced: false`. Returns `true` on success, `false` if the input is invalid. It first saves `trackingPaused = true`, including during renewal (R-3).
- `isAllowed(contentType)`: active record, matching `CONSENT_VERSION`, type listed (R-4, R-7). `requestOptIn` always pauses before saving consent, including renewal, so tracking needs a separate toggle choice.
- `hasActiveConsent()`: used by the popup to choose the screen.
- `revoke()`: set `revokedAt`, `trackingPaused = true`, clear queue (R-5). It does no asking; the warning is the popup's job (Step 6, R-26). Order: pause first, then revoke, then clear, so a crash in the middle never leaves tracking on without consent.

`requestOptIn` takes the chosen types as an argument because the diagram's no-argument `requestOptIn(): boolean` has no way to receive the user's choice; the screen collects them and passes them in. This is a small signature change: update the v3 diagram, CRC card and explainer, with a CHANGELOG entry (R-25).

### Step 5 – Badge and background (1 h)
- `lib/badge.ts`: `updateBadge(trackingPaused)` sets text "ON" and a green background when tracking, clears the text when paused (R-11). Uses `browser.action`.
- `background.ts`: refresh the badge on startup, install, browser restart, and settings or consent changes. `refreshBadge()` requires both current consent and an unpaused toggle; missing or expired consent clears the badge.

### Step 6 – Popup UI (3 h)
- `useExtensionState`: loads settings and consent, subscribes to changes with `storage.watch`, returns `{ loading, hasConsent, trackingPaused }`.
- `App.tsx`: while loading shows nothing (no flash of the main screen), then `ConsentScreen` or `MainScreen` (R-1).
- `ConsentScreen`: placeholder text, one checkbox per content type, none checked, "Agree" button disabled until one is checked (R-2). Agree calls `requestOptIn`.
- `MainScreen`: a labelled switch ("Track what I watch and read") bound to `trackingPaused`, a visible text line "Tracking is on" / "Tracking is paused" (R-10), a "Privacy settings" button that opens the placeholder page (R-12), and a "Withdraw consent" button. That button opens a `WithdrawWarning` view (R-26): it says tracking stops, consent is withdrawn and the N pending items waiting to upload will be permanently deleted from this browser (or that none are waiting). "Cancel" returns to the main screen with nothing changed; only "Withdraw and delete" calls `revoke()`. The count comes from `loadPending()` when the warning opens.
- Accessible markup: native `<input type="checkbox" role="switch">`, labels, `aria-live="polite"` on the status line.
- Styling: reuse `style.css`; keep it small.

### Step 7 – Privacy placeholder page (0.5 h)
`entrypoints/privacy/`: a heading and "Privacy settings will be added in a later issue". `openPrivacySettings()` calls `browser.tabs.create` with this page. Opening a tab of our own extension does not need the `tabs` permission; if it turns out it does, use `browser.runtime.openOptionsPage` with an options entrypoint instead and keep R-21.

### Step 8 – Docs and wrap-up (1.5 h)
1. `extension/README.md`: describe the new structure and how to try it (load `.output/chrome-mv3`).
2. Update the class diagram, CRC card for `ConsentManager` and the explainer for the `requestOptIn` change (Step 4), then add a top `CHANGELOG.md` entry (Who, Why, What changed, Backup). Search all files for the old `requestOptIn()` wording (project rule: keep documents consistent).
3. `OVERVIEW.md`: add the `docs/specs/` row.
4. Run everything in `validation.md` section 4; tick the checklist.
5. Open a PR; link BAC-26 to it; move the issue to In Review.

## 5. Order and risks

| Risk | Handling |
|---|---|
| WXT storage and `browser.action` need the fake browser in tests | `WxtVitest()` is already configured; if `action` is not faked, wrap `badge.ts` so the test passes a stub. |
| Popup loads asynchronously and flashes the wrong screen | Render nothing until the first read finishes (Step 6). |
| Two popups or the background write at the same time | One browser-managed Web Lock across extension pages and the service worker; settings writes are whole-object merges inside the same lock. |
| `requestOptIn` signature differs from the diagram | Update diagram, CRC and explainer in the same PR (Step 8). |
| Scope creep into capture or sync | Anything that touches pages, tabs, the network or sign-in goes to its own issue (see `requirement.md` section 4). |

## 6. Done means

All requirements in `requirement.md` pass the checks in `validation.md`, CI is green on the PR, and the documents are consistent.
