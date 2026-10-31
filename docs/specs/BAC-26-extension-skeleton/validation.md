# BAC-26 – Extension skeleton: validation

How to prove each requirement in `requirement.md`. Automated tests are the main proof; the manual check covers what jsdom cannot (real Chrome, badge, restart).

## 1. Commands (all in `extension/`, same as CI)

```sh
npm run lint
npm run compile
npm test
npm run build
```

All four must pass (R-23). Tests are written **before** the code they cover (see `plan.md` steps 3 and 4).

## 2. Automated tests

### `lib/extensionStorage.test.ts`

| Test | Requirement |
|---|---|
| Fresh storage: `getSettings()` returns `trackingPaused: true`, `archiveGeneration: 0`, `engagementThreshold: 0.1`, empty `excludedSites` | R-8, R-18 |
| `updateSettings({ trackingPaused: false })` is returned by the next `getSettings()` and keeps the other fields | R-9, R-18 |
| `savePending` adds an item with a UUID v4 `clientItemId` and the `archiveGeneration` of the cached settings | R-13 |
| Two `savePending` calls give two different `clientItemId`s | R-14 |
| The `clientItemId` of a queued item is unchanged when loaded again | R-14 |
| `loadPending` returns items oldest first | R-15 |
| `removeSent([a])` removes only `a`; unknown ids are ignored; empty list changes nothing | R-15 |
| Saving an item with an already-queued `clientItemId` leaves the queue unchanged | R-16 |
| 50 `savePending` calls started together (`Promise.all`) all end up in the queue | R-17 |
| `savePending` and `removeSent` started together lose no item that should remain | R-17 |
| A saved item passes a shape check against `UploadItem` (required fields from `openapi.yaml`) | R-13 |
| Nothing calls `fetch` during any of the above (spy on `globalThis.fetch`) | R-19 |

### `lib/consentManager.test.ts`

| Test | Requirement |
|---|---|
| With no stored consent, `isAllowed('VIDEO')` and `isAllowed('ARTICLE')` are false | R-1, R-4 |
| `requestOptIn([])` returns false and stores nothing | R-2 |
| `requestOptIn(['VIDEO'])` returns true; then `isAllowed('VIDEO')` is true and `isAllowed('ARTICLE')` is false | R-3, R-4 |
| The stored record has `consentVersion`, `allowedTypes`, `givenAt` (valid date) and no `revokedAt`, and is marked not synced | R-3, R-6 |
| After `requestOptIn`, `trackingPaused` is still true | R-3, R-8 |
| `revoke()` sets `revokedAt`, so `isAllowed` is false for every type | R-5 |
| `revoke()` sets `trackingPaused` to true even if it was false | R-5 |
| `revoke()` empties the pending queue | R-5 |
| After `revoke()` a new `requestOptIn` works and gives a new record | R-5 |
| A stored consent with a different `consentVersion` counts as missing | R-7 |

### `lib/badge.test.ts`

| Test | Requirement |
|---|---|
| `updateBadge(false)` sets text "ON" | R-11 |
| `updateBadge(true)` sets empty text | R-11 |

### `entrypoints/popup/App.test.tsx` (React Testing Library)

| Test | Requirement |
|---|---|
| No consent: the consent screen is shown and the tracking toggle is not in the document | R-1 |
| Consent screen: both content-type checkboxes are unchecked and the Agree button is disabled | R-2 |
| Checking one type enables Agree; unchecking it disables Agree again | R-2 |
| Clicking Agree with VIDEO checked stores consent and shows the main screen with the toggle off | R-3, R-8, R-9 |
| Main screen with tracking paused shows the text "Tracking is paused" | R-10 |
| Switching the toggle on shows "Tracking is on" and saves `trackingPaused: false` | R-9, R-10 |
| Re-rendering the popup (new mount) with saved state still shows "Tracking is on" | R-9 |
| Clicking "Withdraw consent" shows the warning and changes nothing yet (consent, toggle and queue unchanged) | R-26 |
| The warning shows the number of pending items (3 queued → "3"), and a no-items message when the queue is empty | R-26 |
| "Cancel" returns to the main screen; consent, tracking state and queue are unchanged | R-26 |
| "Withdraw and delete" returns to the consent screen, tracking is paused, queue is empty | R-5, R-26 |
| "Privacy settings" is present on the main screen and opens the privacy page | R-12 |
| The popup renders nothing from the main screen before storage has loaded (no flash) | plan step 6 |
| The status text is in an `aria-live` region; the toggle has an accessible name | accessibility |

### Manifest check (`manifest.test.ts`, reads the generated manifest from the WXT config)

| Test | Requirement |
|---|---|
| `manifest_version` is 3 | R-20 |
| `permissions` equals `['storage']` | R-21 |
| No `host_permissions`, no `content_scripts` | R-21 |

### Architecture check

| Check | Requirement |
|---|---|
| `lib/*.ts` has no import from `react` or `react-dom` (a grep in the test, or ESLint `no-restricted-imports` for `lib/`) | R-24 |

## 3. Manual check in real Chrome

Run `npm run build`, open `chrome://extensions`, turn on Developer mode, **Load unpacked** → `extension/.output/chrome-mv3`.

| # | Steps | Expected | Requirement |
|---|---|---|---|
| M1 | Load the extension, click its icon. | Consent screen only; no toggle; no badge on the icon. | R-1, R-8, R-11 |
| M2 | Tick nothing. | Agree is disabled. | R-2 |
| M3 | Tick Video, click Agree. | Main screen; toggle off; text says "Tracking is paused"; still no badge. | R-3, R-8, R-10 |
| M4 | Switch the toggle on. | Text says "Tracking is on"; icon shows the green "ON" badge. | R-9, R-10, R-11 |
| M5 | Close and reopen the popup. | Still on. | R-9 |
| M6 | Quit Chrome completely, start it again. | Badge shows "ON" before opening the popup; popup still says on. | R-9, R-11 |
| M7 | Click "Privacy settings". | The placeholder page opens in a tab. | R-12 |
| M8 | Open the service worker console (`chrome://extensions` → Inspect views) and, in the popup's DevTools, add a test item with `savePending` (dev helper or console snippet). Check `chrome.storage.local.get('pendingItems')`. | One item with a `clientItemId` and `archiveGeneration: 0`. | R-13 |
| M9a | Click "Withdraw consent", read the warning, click Cancel. | Warning names the number of pending items; after Cancel nothing changed (badge, toggle, `pendingItems`). | R-26 |
| M9b | Click "Withdraw consent" again, then "Withdraw and delete". | Consent screen returns; badge disappears; `pendingItems` is empty. | R-5, R-11, R-26 |
| M10 | Open the Network tab of the popup and service worker during M1–M9. | No requests. | R-19 |
| M11 | `chrome://extensions` → Details. | Permissions: "This extension requires no special permissions" (`storage` shows no warning). Site access: "This extension has no additional site access". | R-21 |

## 4. Document checks

| Check | Requirement |
|---|---|
| `requestOptIn` wording in the class diagram, CRC card and explainer matches the code (grep the repository for `requestOptIn`). | R-25 |
| `CHANGELOG.md` has a new top entry with Who, Why, What changed, Backup. | project rule |
| `extension/README.md` describes the structure. `OVERVIEW.md` lists `docs/specs/`. | project rule |

## 5. Requirement coverage

| Req | Automated | Manual | | Req | Automated | Manual |
|---|---|---|---|---|---|---|
| R-1 | popup, consent | M1 | | R-14 | storage | |
| R-2 | popup, consent | M2 | | R-15 | storage | |
| R-3 | popup, consent | M3 | | R-16 | storage | |
| R-4 | consent | | | R-17 | storage | |
| R-5 | consent, popup | M9b | | R-18 | storage | |
| R-6 | consent | | | R-19 | storage | M10 |
| R-7 | consent | | | R-20 | manifest | |
| R-8 | storage, consent | M1, M3 | | R-21 | manifest | M11 |
| R-9 | storage, popup | M4–M6 | | R-22 | (no capture code; review) | |
| R-10 | popup | M3, M4 | | R-23 | CI commands | |
| R-11 | badge | M1, M4, M6, M9 | | R-24 | architecture check | |
| R-12 | popup | M7 | | R-25 | | section 4 |
| R-13 | storage | M8 | | R-26 | popup | M9a, M9b |

## 6. Definition of done

- [x] Every row in section 2 passes.
- [x] M1–M11 done once in real Chrome, result noted in the PR description.
- [x] `npm run lint`, `compile`, `test`, `build` pass locally and in CI on the PR (PR #10, all four jobs green).
- [x] Section 4 document checks done.
- [x] Decisions in `requirement.md` section 6 confirmed (or changed) by Habib/Samuel. Habib confirmed all four on 2026-10-31.
- [x] BAC-26 moved to In Review with the PR linked.

## PR review regressions, 2026-10-31

- `lib/review-regressions.test.ts` checks that renewing outdated consent pauses tracking and that independently imported storage clients preserve simultaneous queue writes (R-3, R-7, R-17).
- `lib/badge.test.ts` checks that missing/outdated consent clears the badge even when the stored toggle is on, and that current consent needs a separate toggle choice (R-11).
- jsdom uses Node 24.5+ native LockManager in `test/setup.ts`; no production lock fallback is used. Browser manual checks M1-M11 are Habibs earlier evidence, not newly repeated checks for this revision.
