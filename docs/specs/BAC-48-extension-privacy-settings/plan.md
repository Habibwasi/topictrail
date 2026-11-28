# BAC-48 – Extension privacy settings and tracking reminders: plan

Requirements: `requirement.md` (R-1 … R-32). Proof: `validation.md`.
Estimate: 6 h. Branch `samuel/bac-48-extension-privacy-settings`, from `main`. Spec pull request first. The code follows once Habib has confirmed the decisions.
Each step ends with `npm run lint && npm run compile && npm test` green in `extension/`. Reuse what is there: the locked per-account `write()`, the capture epoch, `isUrlAllowed`, the BAC-32 sync triggers and backoff, the popup's withdrawal warning. Don't add a router, a state library, a UI kit or a public-suffix dependency.

## 1. Target layout

```
extension/
  lib/
    privacySettings.ts      new, pure: normalizeHost (BAC-59 R-5 rules), popupHost, coveredBy,
                            applySiteChanges, effectiveRule (clamp), RULE_BOUNDS, DEFAULT_EXCLUDED_SITES
                            (R-9, R-10, R-15, R-16, R-19, R-20)
    privacySettings.test.ts new
    reminders.ts            new, pure + one browser call: nextDueAt, isReminderDue, showReminder (R-23 to R-26)
    reminders.test.ts       new
    types.ts                SyncState + ruleDirty, siteChanges, rejectedSiteChanges; ReminderState (R-18, R-21, R-24)
    extensionStorage.ts     updateSettings / applyServerSettings merge and purge; excludeSite, includeSite,
                            saveRule; reminder get/set; new keys in ACCOUNT_KEY_NAMES (R-11, R-13, R-14, R-18, R-20, R-31)
    extensionStorage.test.ts +
    syncClient.ts           syncAll push order, merged PATCH, 422 handling; uploadPending exclusion check (R-12, R-19, R-21)
    syncClient.test.ts      +
    captureHandler.ts       effectiveRule in the capture-check answer and the save re-check (R-16)
    captureHandler.test.ts  +
    badge.ts                action.setTitle with state and scope (R-7)
    badge.test.ts           +
  entrypoints/
    privacy/main.tsx        renders PrivacyPage
    privacy/PrivacyPage.tsx new: the six sections (R-1 to R-9, R-14, R-15, R-24, R-27, R-28)
    privacy/PrivacyPage.test.tsx new
    popup/MainScreen.tsx    scope line, ExcludeCurrentSite (R-7, R-10)
    popup/ExcludeCurrentSite.tsx new
    popup/App.test.tsx      +
    background.ts           reminder check on the sync alarm and at start; notification click handlers (R-23, R-25)
  wxt.config.ts             + activeTab, notifications (R-29)
  manifest.test.ts          new exact list (R-29)
  README.md                 privacy page, reminders, merge rule
```

`privacySettings.ts` holds the rules so they are tested without React, storage or Chrome. `normalizeHost` is a copy of `dashboard/src/privacy.ts`, because the two packages share no code. A comment points to the dashboard copy, and the same test inputs are reused, so drift shows up in either test file. `DEFAULT_EXCLUDED_SITES` is copied from `openapi.yaml` (as in the dashboard) and is only used for the "Excluded by default" label.

## 2. Steps

### Step 1 – Pure rules, test first (0.75 h)
`privacySettings.ts`:
- `normalizeHost(input)` with BAC-59 R-5's exact rules (`://` scheme check, `@` refusal, `URL` host, trailing dot, label regex as `_LABEL` in `server/app/sync/urls.py`).
- `popupHost(url)`: `http`/`https` only, `hostname` lower-case, trailing dot dropped, one leading `www.` removed. Returns `null` for other schemes or an own origin (`ownOrigins()` from `config.ts`) (R-10).
- `coveredBy(host, list)`: the listed entry equal to the host or a parent of it, else `null`. It uses the same subdomain rule as `isUrlAllowed` (R-9, R-10).
- `applySiteChanges(serverList, changes)`: replay `{ op: 'add' | 'remove', host }` in order. An add appends if missing, a remove drops. The server order is kept (R-19, R-20).
- `effectiveRule(settings)`: `{ threshold: max(t, 0.1), continuationTimeSec: max(c, 5) }`. `RULE_BOUNDS` holds 0.1 to 1 in steps of 0.05, and 5 to 120 (R-15, R-16).

### Step 2 – Storage: unsaved changes, purge, merge (1 h)
`types.ts`: `SyncState` gains `ruleDirty: boolean`, `ruleRejected: boolean`, `siteChanges: SiteChange[]` and `rejectedSiteChanges: SiteChange[]` (the last two flags are shown by R-21 and not re-sent). New `ReminderState { intervalDays: 1 | 7 | 30; nextDueAt: number | null }` under a new key `reminder`, added to `ACCOUNT_KEY_NAMES`, so `deleteAccountData` and `watchActive` include it (R-31).
`extensionStorage.ts`, all inside `write(uid, …)`:
- `excludeSite(host)`: append the change, set `settings.excludedSites = applySiteChanges(...)`, then filter `pendingItems` and `failedItems` with `isUrlAllowed(item.sourceUrl, newList)`, bump the epoch, return the number deleted (R-11).
- `includeSite(host)`: append the change, update the list, bump the epoch. Nothing is deleted (R-14).
- `saveRule({ engagementThreshold, continuationTimeSec })`: set the values and `ruleDirty: true` (R-18).
- `applyServerSettings(server)`: `excludedSites = applySiteChanges(server.excludedSites, siteChanges)`; threshold and continuation from the server unless `ruleDirty`; then the same purge as `excludeSite` when the list changed (R-13, R-20).
- `markSitesPushed(sent)`: drop exactly the `sent` changes from the front of `siteChanges`. `markRulePushed(sent)` clears `ruleDirty` if the values are unchanged since they were sent, like `markSettingsPushed` (R-19).
- `withdrawnElsewhere` and `withdrawConsent` keep `siteChanges` and `ruleDirty` (R-31).
- Reminder helpers: `getReminder`, `setReminderInterval(days, now)`, `markReminderShown(now)`. `updateSettings({ trackingPaused: false })` sets `nextDueAt = now + interval` in the same write (R-24, R-26).

### Step 3 – Sync and upload (1 h)
`syncClient.ts`:
- `syncAll`: consent step unchanged. Then `current = settingsDirty ? pushSettings({ trackingPaused }) : fetchSettings()`. Then, if `siteChanges` is non-empty or `ruleDirty && !ruleRejected`, `pushOther(current)`. That builds one `PATCH` body with `excludedSites: applySiteChanges(current.excludedSites, sent)` and/or the two rule fields, then calls `markSitesPushed` / `markRulePushed` and `applyServerSettings(response)` (R-19).
- `pushOther` on `422` with site changes in the body: `pushSitesOneByOne` sends them again one at a time, in order, each on the list the previous answer returned. A change answered `200` is cleared; an add answered `422` moves to `rejectedSiteChanges` (still applied locally, see below); a removal answered `422` is dropped, so the site stays excluded and no removal is ever replayed over the server's list. On a rule-only body, for the rule set `ruleRejected: true` (keep `ruleDirty`, so a fetch still doesn't overwrite the local values, but don't send them again until `saveRule` clears the flag). The page reads both to show which part failed. `saveRule` only stores values inside `RULE_BOUNDS`, which the server accepts, so a `422` on a body that carries site changes is put down to the sites alone: the rule stays unsaved and goes alone in the next sync, and only a `422` on a rule-only body sets `ruleRejected`. The `422` is not rethrown, so the backoff doesn't count it and the upload continues. Other errors are rethrown as today (R-21, R-22). `applyServerSettings` replays `rejectedSiteChanges` (adds only) and then `siteChanges`, so a refused exclusion stays in effect on the device. A new user change clears `rejectedSiteChanges` for that host.
- `uploadPending`: in the per-batch re-read, also delete (with a new locked `dropExcluded()`, which reads the list inside the lock) and skip every item `isUrlAllowed` refuses under `settings.excludedSites` (R-12). The same re-read (consent, pause, `dropExcluded`) runs before each half when `sendBatch` splits a refused batch, because each half is a new request.
- `test/mockApi.ts`: `PATCH /v1/settings` already exists. Check it normalizes and deduplicates `excludedSites` like the server, and add a switch to answer `422` for the R-21 tests.

### Step 4 – Capture rule clamp (0.25 h)
`captureHandler.ts`: the `capture-check` answer returns `effectiveRule(settings)`. `saveVideo` uses `effectiveRule(settings)` for `isEngaged` and for `thresholdValue` (R-16, R-17). No change to article capture (fixed rule).

### Step 5 – Privacy page (1.25 h)
`PrivacyPage.tsx`, reading through a small hook like `useExtensionState` (settings, consent, sync state, reminder, pending and failed counts), with `uid` captured at render and every write through `ExtensionStorage.forAccount(uid)`. A `NotSignedInError` shows R-3's message (R-1, R-3).
- Tracking switch and texts (R-4, R-5).
- Consent scope and the withdrawal warning. The warning text is copied from `MainScreen.tsx` (move it into a shared `WithdrawWarning.tsx` used by both), and confirming calls `forAccount(uid).withdrawConsent()` (R-6).
- Excluded sites: list with the two labels, add field with `normalizeHost` / `coveredBy` messages, disabled at 500, remove with an in-page confirmation (Cancel focused, `Escape` cancels), the deleted-count message, the R-21 messages, the never-captured note (R-8, R-9, R-11, R-14, R-21).
- Video rule fields, Save and Back to defaults, range messages, "Set elsewhere" (R-15).
- Reminders: a `<select>` with three choices, and the notification hint (R-24, R-27).
- Data in your account: text and link, and `DASHBOARD_EXPORT_AVAILABLE` in `lib/config.ts`, `false` (R-28).
- After each change, `sendToBackground({ type: 'sync-now' })`, as the popup does (R-18).

### Step 6 – Popup (0.5 h)
- `MainScreen.tsx`: scope line under the state (R-7). Use the shared `WithdrawWarning`.
- `ExcludeCurrentSite.tsx`: on mount, `browser.tabs.query({ active: true, currentWindow: true })`, then `popupHost(tab.url)`. If not `null`, show "<host> is excluded." when `coveredBy` finds an entry, otherwise the button. On click, `forAccount(uid).excludeSite(host)` and `sync-now`, then the result text (R-10, R-11).
- `badge.ts`: `refreshBadge` also calls `browser.action.setTitle` with R-7's three texts (R-7).

### Step 7 – Reminders (0.5 h)
- `reminders.ts`: `isReminderDue({ now, account, consent, settings, reminder })` is true only when signed in, consent is active, tracking is on, and `now ≥ nextDueAt`. `showReminder(types)` calls `browser.notifications.create('topictrail-reminder', { type: 'basic', iconUrl: '/icon/128.png', title, message, buttons: [{ title: 'Privacy settings' }] })` (R-23, R-26).
- `background.ts`: on the `topictrail-sync` alarm and in `onStart`, after `ready`, check the active account. If due, show the notice and `markReminderShown(now)` in one step, so two checks can't show two notices (R-25). `notifications.onClicked` and `onButtonClicked` for that id open `privacy.html` and clear the notice (R-23).

### Step 8 – Manifest and documents (0.25 h)
- `wxt.config.ts`: `permissions: ['storage', 'identity', 'alarms', 'activeTab', 'notifications']`. Update `manifest.test.ts`: exact list, and still no `tabs` or `scripting` (R-29).
- BAC-32 `requirement.md` R-21: a note that BAC-48 adds `activeTab` and `notifications`; its `CHANGELOG.md`.
- `extension/README.md`: the privacy page, reminders, the merge rule and its race (Decision 9), the new permissions. This folder's `CHANGELOG.md`, the top-level `CHANGELOG.md`.

### Step 9 – Manual checks in real Chrome (0.5 h)
Run `validation.md` section 3 with a build of this branch loaded unpacked in Chrome (not only `npm run dev`), against the Docker Compose API or the mock API, with the dashboard dev server for M10. Record the results, including the permission texts Chrome shows, in this folder's `CHANGELOG.md` and tick section 4 of `validation.md`.

## 3. Risks

| Risk | Handling |
|---|---|
| A dashboard edit lands between the extension's `GET`/`PATCH` pair and is lost | Accepted (Decision 9). The window is the time of one request, and the README says so. A precondition header is the fix if it ever matters. |
| The purge deletes items the user wanted | Only items on the site the user just excluded. The message says how many, and BAC-26 R-26 already deletes the queue on withdrawal in the same way. |
| `activeTab` doesn't give `tab.url` in the popup in some case (e.g. a page opened before install) | `popupHost(undefined)` gives `null` and the button isn't shown. The page's add field still works. M7 checks it. |
| Notifications are blocked by macOS or Chrome, so M12 can't be seen | Check Chrome's and the system's notification settings before M12. R-27's hint, and the badge stays. |
| Client and server host rules drift | Same test inputs as BAC-59 and `server/tests/test_sync_urls.py`. The server's `422` is handled (R-21). |
| The rule clamp and the page bounds drift from BAC-7 | One constant (`RULE_BOUNDS`) used by the page and `effectiveRule`. A test pins 0.1 and 5. |
| Six hours is tight for page, popup, sync and reminders | Steps 1 to 4 (the privacy guarantees) come first. If time runs out, the page layout stays plain and only styling is cut. No requirement is dropped without a spec change. |

## 4. Done means

All requirements pass the checks in `validation.md`, the manual checks in real Chrome are recorded, CI is green, the decisions are confirmed by Habib, and the change logs are written.
