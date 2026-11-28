# BAC-48 – Extension privacy settings and tracking reminders: validation

How to prove each requirement in `requirement.md`. Vitest covers the pure rules, storage, sync, capture, the page and the popup, with WXT's fake browser, the in-memory storage and the mock API (`test/mockApi.ts`). Manual checks in real Chrome cover permissions, notifications, the active tab and the network.

## 1. Commands (same as CI, R-32)

```
cd extension
npm run lint
npm run compile
npm test
npm run build
```

## 2. Automated tests

### `lib/privacySettings.test.ts`

| Test | Requirement |
|---|---|
| `normalizeHost` gives the same results as the dashboard's and `server/tests/test_sync_urls.py`: `" MyBank.COM. "` → `mybank.com`; `bücher.example` → `xn--bcher-kva.example`; `-bad.com`, `a b.com` refused | R-9 |
| `normalizeHost`: `https://user:pw@Example.com:8443/a?b#c` → `example.com`; `example.com:8443` → `example.com`; refuses empty, `mailto:x@bank.com`, `user@bank.com`, `ftp://example.com`, `javascript:alert(1)`, a 64-character label, a 254-character host | R-9 |
| `popupHost`: `https://www.Bank.com./login` → `bank.com`; `https://www.www.x.com/` → `www.x.com` (one `www.` only); `https://news.bbc.co.uk/a` → `news.bbc.co.uk`; `chrome://extensions`, `file:///x`, `undefined` and an own origin → `null` | R-10, Decision 5 |
| `coveredBy('news.example.com', ['example.com'])` → `example.com`; `coveredBy('badexample.com', ['example.com'])` → `null` | R-9, R-10 |
| `applySiteChanges(['a.com', 'b.com'], [add c.com, remove a.com, add a.com])` → `['b.com', 'c.com', 'a.com']`; an add of a listed host and a remove of a missing one change nothing | R-19, R-20 |
| `effectiveRule({ engagementThreshold: 0, continuationTimeSec: 0 })` → `0.1`, `5`; `(0.5, 30)` → unchanged; `(1, 3600)` → unchanged | R-16 |
| `RULE_BOUNDS` is 0.1 to 1 in 0.05 steps and 5 to 120 | R-15, Decision 7 |

### `lib/extensionStorage.test.ts`

| Test | Requirement |
|---|---|
| **An excluded site is never queued after the change:** queue holds `https://bank.com/a`, `https://login.bank.com/b`, `https://other.com/c` and a failed item on `bank.com`; `excludeSite('bank.com')` → queue holds only `other.com`, failed list empty, returns 2 + 1 deleted, epoch raised by 1, change recorded | R-11 |
| After `excludeSite`, `savePendingIf(oldEpoch, …)` for a `bank.com` item returns `null`; with a fresh epoch, the build callback sees `bank.com` in `settings.excludedSites` | R-11 |
| `includeSite` deletes nothing, raises the epoch and records a remove | R-14 |
| **An offline change survives a fetch:** `excludeSite('bank.com')` while offline, then `applyServerSettings` with a list without it → `bank.com` still in the local list, change still recorded | R-20 |
| `applyServerSettings` with a new server entry `x.com` (dashboard edit) → queued `x.com` items deleted, epoch raised | R-13 |
| `saveRule` then `applyServerSettings` with other values → local rule kept until `markRulePushed` | R-18, R-20 |
| `markSitesPushed(sent)` while a newer change was added during the request → only the sent changes are cleared | R-19 |
| `withdrawConsent` and `withdrawnElsewhere` keep `siteChanges` and `ruleDirty` | R-31 |
| A write for account A after switching to B throws `NotSignedInError` and changes nothing for either | R-3, R-31 |
| `deleteAccountData(uid)` removes the `reminder` key; `watchActive` fires on a reminder or sync state change | R-31 |
| `updateSettings({ trackingPaused: true })` with no network: `getSettings()` paused at once, epoch raised, `decideCapture` returns `TRACKING_PAUSED` | R-5 |

### `lib/syncClient.test.ts` (mock API)

| Test | Requirement |
|---|---|
| **Offline edits sync later:** offline, exclude `bank.com`, remove `example.com`, set the rule to 0.5/30 → every `syncAll` fails with `NETWORK`, nothing lost; back online → one `PATCH /v1/settings` with exactly `excludedSites` (server list + changes) and the two rule fields; afterwards no changes recorded and the mock holds the values | R-18, R-19 |
| An unsaved pause and an unsaved site change → first `PATCH { trackingPaused }` alone, then `PATCH` with `excludedSites` built from the first response | R-19, Decision 10 |
| **Merge with the dashboard:** the mock's list gets `x.com` (dashboard) while the device is offline with `add bank.com` → after sync the mock holds both, in order; a dashboard removal of `y.com` stays removed | R-19, Decision 9 |
| Same host: dashboard removed `bank.com`, device added `bank.com` offline → excluded after sync (device's last change) | R-19 |
| `PATCH` answered `422` → the site change is sent again alone, then kept and still applied locally; upload runs; `failures` not raised; the next `syncAll` sends nothing for the same change; a new user change sends again | R-21 |
| One refused host among good changes (add `good.com`, add a refused host, remove `y.com`) → the server holds `good.com` and not `y.com`; only the refused add is in `rejectedSiteChanges` | R-21 |
| A refused removal → dropped, the site stays excluded on the device, nothing kept as refused | R-21 |
| `422` on a `PATCH` carrying both a site change and the rule → the site change is sent again alone and marked refused; the rule is not; the next `syncAll` sends the rule alone and clears it | R-21 |
| `PATCH` answered `503` → backoff as BAC-32 R-14; changes kept | R-21 |
| `PATCH` answered `403 CONSENT_REQUIRED` → `GET /v1/consent` called (BAC-59 R-23) | R-21, R-22 |
| **No upload from an excluded site:** an item for `bank.com` put in the queue directly (bypassing `excludeSite`) with `bank.com` in the local list → `uploadPending` sends no request body containing it, and it is gone from the queue | R-12 |
| An exclusion (or a pause) saved while a batch request is out and answered `422` → the split halves are checked again and carry none of that site's items (with a pause, no half is sent) | R-12, R-5 |
| A pause set during the upload of batch 1 of 3 → batches 2 and 3 not sent; queue keeps them | R-5 |
| Request bodies validate against `UserSettingsUpdate` in `openapi.yaml` (`test/openapi.ts`) | R-19 |
| `console.*` spied through all of the above: no host, URL, title or token | R-22, R-30 |

### `lib/captureHandler.test.ts`

| Test | Requirement |
|---|---|
| Stored threshold 0 and continuation 0: `capture-check` answers `threshold: 0.1`, `continuationTimeSec: 5`; a `capture-video` with 3 s of a 100 s video is refused; with 10 s of a 100 s video it is saved with `thresholdValue: 0.1` | R-16 |
| Stored 0.5/30: the answer carries 0.5/30; a video at 40 % is refused | R-16 |
| Rule raised from 0.1 to 0.5 between check and save (same epoch) → a 20 % video is refused at save | R-17 |
| **Excluded site, end to end:** a `capture-check` for `https://bank.com/x` allowed; `excludeSite('bank.com')`; the `capture-article` (or `capture-video` for `youtube.com`) with the old epoch → `{ saved: false, stale: true }`; a new `capture-check` → `EXCLUDED`; queue unchanged | R-11 |
| Paused after the check → save refused as stale; new check → `TRACKING_PAUSED` | R-5 |

### `lib/reminders.test.ts`

| Test | Requirement |
|---|---|
| `isReminderDue` true only when signed in, consent active for the current version, tracking on and `now ≥ nextDueAt` | R-23, R-26 |
| **No reminder while paused:** tracking on at day 0, weekly, paused at day 3, fake clock at day 8 and the sync alarm fired → no `notifications.create`; resumed at day 9 → none until day 16, then exactly one | R-24, R-26 |
| No reminder when signed out, without consent, or with an outdated consent version | R-26 |
| Two checks at the same due time (alarm and start-up) → one notification | R-25 |
| A due time passed while the browser was closed (3 periods missed) → one notification at the next check, next due one interval later | R-25 |
| Interval change at day 2 from weekly to daily → due at day 3 | R-24 |
| Tracking already on with no reminder stored (an extension update) → the first check starts the count and shows nothing; one interval later the reminder is due | R-24 |
| Notification options: title and message exactly as R-23, `buttons` = one "Privacy settings"; the message contains only the allowed types (a test title, URL and email set in storage never appear) | R-23, R-30 |
| `notifications.onClicked` and `onButtonClicked` for the id → `tabs.create` with `privacy.html`, `notifications.clear` | R-23 |

### `lib/badge.test.ts`

| Test | Requirement |
|---|---|
| `refreshBadge` sets the title to "TopicTrail: tracking on (videos and web pages)" / "… (videos)" / "TopicTrail: tracking paused" / "TopicTrail: no consent" | R-7 |

### `entrypoints/privacy/PrivacyPage.test.tsx` (Testing Library)

| Test | Requirement |
|---|---|
| Signed out → only the sign-in sentence; nothing rendered before storage is read | R-1 |
| Six sections in R-2's order, each with a heading; switch, fields, buttons have accessible names | R-2 |
| Tracking switch off → `getSettings()` paused, `sync-now` sent; text says paused; without consent no switch and the R-4 sentence | R-4, R-5 |
| Consent section shows "Videos", "Articles and web pages" and the date; "Withdraw consent" → warning with the waiting count, Cancel focused; Cancel changes nothing; confirm → consent revoked, queue empty | R-6 |
| Add `" HTTPS://Bank.COM/x "` → `bank.com` in the list marked "On this device only…", no confirmation dialog, `sync-now` sent; message with the deleted count and the dashboard sentence | R-8, R-9, R-11 |
| Add `news.example.com` with `example.com` listed → "already excluded (example.com)", nothing stored; invalid input → "Enter a site like example.com." | R-9 |
| 500 sites → add disabled with the reason shown | R-9 |
| Remove `mail.google.com` → dialog with the default-list line; `Escape` cancels; confirm → removed | R-9, R-14 |
| "Excluded by default" label on a default site, not on `example.com`; never-captured sentence present and not editable | R-8 |
| A `422` recorded for `bank.com` → "Couldn't save bank.com to your account. It stays excluded on this device." | R-21 |
| Rule fields: 5 % and 130 s refused with the R-15 messages, nothing stored; 50 % / 30 s saved as 0.5 / 30; "Back to defaults" → 0.1 / 5; the video-only sentence present; a stored 0 shows "Set elsewhere" | R-15 |
| Reminder select defaults to weekly; changing it stores the interval; the notification hint is shown | R-24, R-27 |
| Dashboard link: `href` = `WXT_DASHBOARD_URL`, `target="_blank"`, `rel="noopener noreferrer"`; no export sentence while `DASHBOARD_EXPORT_AVAILABLE` is false; without a URL, text and no link; `fetch` never called with `/v1/export`, `/v1/items` or `/v1/account` | R-28 |
| Account switch while the page is open, then a click on Remove for the old account → "You switched accounts. Nothing was changed."; the new account's list shown | R-3 |
| A host like `<img src=x onerror=alert(1)>.com` (stored directly) renders as text, no `img` element | R-30 |

### `entrypoints/popup/App.test.tsx`

| Test | Requirement |
|---|---|
| Main screen shows "Captures: videos and web pages" (only the allowed types) | R-7 |
| Active tab `https://www.bank.com/x` → button "Don't capture bank.com"; click → `bank.com` excluded, queue items on it deleted, the R-10 result text; no dialog | R-10, R-11 |
| Active tab already covered → "<host> is excluded." and no button; `chrome://newtab`, a tab without `url`, an IPv6 address, a host with `_`, or the dashboard origin → no button; 500 sites → the reason instead of the button; a write refused after an account switch → "You switched accounts. Nothing was changed." | R-3, R-9, R-10 |
| `tabs.query` called once, on mount; the tab URL isn't written to storage (only the host, after the click) | R-10, R-30 |

### `manifest.test.ts`

| Test | Requirement |
|---|---|
| Permissions are exactly `storage`, `identity`, `alarms`, `activeTab`, `notifications`; no `tabs`, no `scripting`; host permissions only the API origin | R-29 |

## 3. Manual checks (real Chrome, a build of this branch loaded unpacked, test account and test pages only)

Setup: `npm run build` with `.env.production.local` pointing at the Docker Compose API (or the mock API with `npm run dev` for M1 to M6 if the API isn't running), loaded at `chrome://extensions` → Load unpacked. The dashboard dev server is needed for M10. The service worker's DevTools (Network and Console) are open throughout. Chrome and macOS notifications for Chrome are allowed before M12.

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Open `chrome://extensions` → TopicTrail → Details, and note the permission lines | The lines Chrome shows, recorded verbatim in `CHANGELOG.md`. Expected: "Display notifications" new, no "Read your browsing history"; the existing "Read and change all your data on all websites" (BAC-49 content script) unchanged | R-29, Decisions 1, 4 |
| M2 | Popup → Privacy settings | Page opens in a tab with the six sections and the account email | R-1, R-2 |
| M3 | Turn tracking on, consent covers videos and web pages | Popup shows "Captures: videos and web pages"; hovering the toolbar button shows "TopicTrail: tracking on (videos and web pages)" | R-7 |
| M4 | **Pause offline:** take the API offline (stop the container or mock `o`), start watching a YouTube test video, pause tracking on the page after 3 s, keep watching past the rule | Nothing queued (pending count unchanged); popup "Tracking is paused"; the badge is cleared | R-5 |
| M5 | **Exclude offline:** still offline, resume, read an article on a test site until it is queued, then exclude that site from the popup ("Don't capture …") | Queue count drops by that item; result text with the count and the dashboard sentence; reading another page on that site queues nothing | R-10, R-11 |
| M6 | Back online, open the popup | Service-worker Network: one `PATCH { trackingPaused }` if pending, then one `PATCH` with `excludedSites` containing the site; no `POST /v1/sync/items` body contains that site; `GET /v1/settings` with curl shows the site | R-18, R-19, R-12 |
| M7 | Open the popup on a tab that was open before the extension was loaded, on `chrome://extensions`, and on a normal page | Button only on the normal page (and on the older tab if Chrome grants `activeTab` there: record which); never on `chrome://` | R-10, Decision 4 |
| M8 | Add `HTTPS://Example.COM/path` on the page, then `news.example.com` | First: `example.com` listed; second: "already excluded (example.com)" | R-9 |
| M9 | Remove `mail.google.com`, cancel; remove it, confirm | Cancel: unchanged; confirm: gone after sync, curl agrees | R-9, R-14 |
| M10 | **Dashboard merge:** with the extension offline, add `a-test.example` in the extension; add `b-test.example` in the dashboard; bring the extension online and sync | Dashboard (after reload) and curl show both; the extension's page shows both, neither marked "device only" | R-19, Decision 9 |
| M11 | Set the rule to 50 % / 30 s, watch a 60 s test video for 20 s, then for 35 s | 20 s: not captured; 35 s: captured; the queued event's `thresholdValue` is 0.5 (service-worker storage view) | R-15, R-16 |
| M12 | **Reminder:** set the reminder to daily, then in the service-worker console move `nextDueAt` of the account's `reminder` key into the past (`chrome.storage.local` edit, test build only) and wait for the sync alarm | One Chrome notification with R-23's text; click → the privacy page opens | R-23, R-25 |
| M13 | Repeat M12 with tracking paused | No notification after two alarm periods | R-26 |
| M14 | Review the service-worker and page consoles for M2 to M13 | No URL, title, host or token | R-30 |

## 4. Definition of done

- [ ] Decisions in `requirement.md` confirmed by Habib in the spec pull request
- [ ] All automated tests in section 2 written and passing
- [ ] Manual checks M1 to M14 run in real Chrome and recorded in this folder's `CHANGELOG.md`, with Chrome's permission texts verbatim (M1)
- [ ] `extension/README.md` describes the privacy page, the reminders, the new permissions and the merge rule
- [ ] BAC-32 `requirement.md` R-21 notes the two new permissions
- [ ] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
