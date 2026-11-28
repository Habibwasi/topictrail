# BAC-48 – Extension privacy settings and tracking reminders: change log

## 2026-11-28 — Code: review fixes (refused site changes, popup button, percent message)

**Who:** Habib.

**Why:** Habib's review of #90. After a `422` every site change in the `PATCH` was marked refused, so one bad host kept all the others from the account. A refused removal was also replayed on every fetch and could undo a later dashboard add of the same site. The popup button had no error handling and no 500-site check, and the page's percent message didn't say why 12 % was refused.

**What changed:**
- `lib/syncClient.ts`: after a `422` on a body with site changes, `pushSitesOneByOne` sends them again one at a time; only an add refused on its own is kept as refused; a refused removal is dropped (R-21). New tests in `syncClient.test.ts`; `test/mockApi.ts` gets `refusedHosts`.
- `lib/privacySettings.ts`: `popupHost` returns only a host `normalizeHost` accepts. `ExcludeCurrentSite.tsx`: shows the reason at 500 sites, disables the button while saving, and shows an error (account switch or other) instead of failing silently. New tests.
- `PrivacyPage.tsx`: "Choose 10 to 100 %, in steps of 5." (R-15).
- `lib/extensionStorage.ts`: `dropExcluded` uses the same check as the purge on exclusion.
- `lib/config.ts`: `DASHBOARD_EXPORT_AVAILABLE` is `true`, because PR #82 switched the dashboard's export on (R-28).
- `plan.md` step 3 and `validation.md` rows follow the new R-21 and R-10.
- `npm run lint`, `compile`, `test` (542 tests) and `build` pass in `extension/`.

**Backup:** Git history.

## 2026-11-28 — Review fixes: refused site changes, popup button, percent message

**Who:** Habib.

**Why:** Habib's review of #89 and #90. R-21 asked for a message per site, but a `422` refuses the whole `PATCH` and doesn't say which site, so every site change in it would have been marked refused. A refused removal kept and replayed over the server's list could also undo a later dashboard add of the same site. R-21 also missed the 500-site limit.

**What changed:** Export is live on `main` since PR #82, so section 2 item 8, the *Runs alongside* line and R-28 say so (the page shows the export sentence). `requirement.md` R-21: after a `422` on a body with site changes, the changes are sent again one at a time; only a change refused on its own counts as refused; a refused removal is dropped, so the site stays excluded; the 500-site case. R-10: the button only for a host R-9 accepts, and the reason instead at 500 sites. R-15: the message names the steps of 5.

**Backup:** Git history.

## 2026-11-28 — Code part 3: the popup button, reminders and permissions (plan steps 6 to 8)

**Who:** Samuel.

**Why:** BAC-48 is due 2026-11-28. Decisions 1 (`notifications` for reminders) and 4 (`activeTab`, not `tabs`, for the popup button) are implemented as the spec proposes them. They are the options with the smallest permission and are still open for Habib's confirmation in #89; if he decides otherwise, the code changes before merging.

**What changed:**
- New `extension/entrypoints/popup/ExcludeCurrentSite.tsx` with tests: "Don't capture <host>" for the active `http(s)` tab, "<host> is excluded." when the list already covers it, nothing on `chrome://` pages or without a tab address. One click excludes the site as the page does (queued items on it deleted, the count shown, the dashboard sentence) and syncs. The tab is read once when the popup opens, and only the host is kept.
- New `extension/lib/reminders.ts` with tests: `checkReminder` shows the reminder only with active consent and tracking on, and only once per due time (`markReminderShown` decides inside the account lock); `reminderOptions` names only the allowed types; `onReminderClick` opens the privacy page and closes the notice.
- `entrypoints/background.ts`: the reminder check runs on the sync alarm and at start-up; clicks on the reminder or its button open the privacy page.
- `wxt.config.ts` and `manifest.test.ts`: permissions are exactly `storage`, `identity`, `alarms`, `activeTab`, `notifications`; still no `tabs` or `scripting` (R-29).
- BAC-32 `requirement.md` R-21: a note that BAC-48 adds the two permissions; `extension/README.md`: the privacy page, reminders, the merge rule and its accepted gap, the new permissions.
- Manual check M1, 2026-11-28, Chrome 158 with the production build of this branch loaded unpacked: Chrome lists the permission warnings "Read and change all your data on all websites" (unchanged, from the BAC-49 content script) and "Display notifications" (new). There is no "Read your browsing history". In the same build, `notifications.create` with R-23's options showed the notice (permission level `granted`).
- Manual checks, 2026-11-28, Chrome 158, the development build of this branch loaded unpacked, against the mock API (`npm run mock-api`) with a test token for a test account, as validation section 3 allows for M1 to M6:
  - M2 passed: the page opens with its six sections (Tracking, What TopicTrail may capture, Excluded sites, When a video counts, Reminders, Your data in your account) and the account email.
  - M3 passed: the popup shows "Captures: videos and web pages" and the toolbar title is "TopicTrail: tracking on (videos and web pages)".
  - M7 passed in part: "Don't capture example.org" shows on `https://example.org/`, nothing shows on `chrome://extensions` or on the dashboard (an own origin). The case of a tab opened before the extension was loaded was not run.
  - M8 passed: `HTTPS://Example.COM/path` is listed as `example.com`; `news.example.com` then says "news.example.com is already excluded (example.com)."
  - M9 passed: Cancel leaves `mail.google.com`, Remove site removes it; after the next sync `GET /v1/settings` on the mock agrees. A site added on the page shows "On this device only, not saved to your account yet" until that sync, then the label goes.
  - The popup button: one click excluded the site, showed the result text, and the next sync sent one `PATCH` with `excludedSites` containing it and `trackingPaused` (checked with `GET /v1/settings`).
  - M12 passed in part: with the reminder set to daily and `nextDueAt` moved into the past, the sync alarm showed one notification (`topictrail-reminder`, permission `granted`) and moved the next reminder 24 h ahead. The notice text and the click that opens the privacy page are covered by the tests (`reminders.test.ts`); a real click was not run.
  - M13 passed: with tracking paused, two alarm runs showed no notification.
  - Not run yet: M4 to M6 (the mock's offline switch needs its terminal), M10 (dashboard merge), M11 (YouTube video rule) and M14 (console review).

**Backup:** Git history.

## 2026-11-27 — Code part 2: the privacy page and the scope line (plan step 5, R-7 of step 6)

**Who:** Samuel.

**Why:** The page is the user-facing half of BAC-48 and uses no new permission, so it is built while the spec's permission decisions (`activeTab`, `notifications`) wait for review.

**What changed:**
- New `extension/entrypoints/privacy/PrivacyPage.tsx` (replaces the placeholder) with tests: tracking switch, consent scope and withdrawal, excluded sites (add, remove with confirmation, deleted count, refusal messages, never-captured note), video rule (bounds, Save, Back to defaults, "Set elsewhere"), reminder interval with the notification hint, and the dashboard link (`DASHBOARD_EXPORT_AVAILABLE = false` in `lib/config.ts`).
- The page reads every value for one account and drops an older read that finishes late. Every write goes through `forAccount(uid)` for the account shown, so a switch in between changes nothing and says so (R-3).
- New shared `extension/components/WithdrawWarning.tsx`, used by the popup and the page. Cancel has focus and Escape cancels. The number of items it says will be deleted now counts queued and "couldn't upload" items, because withdrawal deletes both. The popup counted only the queue. On the page the number follows new captures while the warning is open.
- Focus goes back to the button or field that opened a dialog when it closes.
- Plan step 6, the part without a new permission (R-7): the popup's main screen shows "Captures: …" with only the allowed types, and the toolbar button's tooltip reads "TopicTrail: tracking on (…)", "TopicTrail: tracking paused" or "TopicTrail: no consent" (`lib/badge.ts`, `scopeWords` in `lib/privacySettings.ts`).
- Texts the spec doesn't fix, chosen here: "<host> is now excluded on this device.", "<host> is no longer excluded on this device.", and the removal refusal "Couldn't save the removal of <host> to your account. It stays removed on this device."

**Backup:** Git history.

## 2026-11-27 — Code part 1: rules, storage, sync and the capture clamp (plan steps 1 to 4)

**Who:** Samuel.

**Why:** BAC-48 is due 2026-11-28. Steps 1 to 4 hold the privacy guarantees (an excluded site is never uploaded, offline edits survive, the video rule never below BAC-7) and don't depend on the open decisions about the page, the popup button or notifications. They are prepared while the spec is reviewed and are not merged before it is agreed.

**What changed:**
- New `extension/lib/privacySettings.ts` with tests: `normalizeHost` (same rules and test inputs as the dashboard), `popupHost`, `coveredBy`, `applySiteChanges`, `effectiveRule`, `RULE_BOUNDS`.
- `extensionStorage.ts`: `excludeSite` (deletes only the queued and failed items the exclusion itself refuses), `includeSite`, `saveRule` (range-checked), `applyServerSettings` replays the device's site changes on the server list and keeps an unsaved rule, `markSitesPushed` / `markRulePushed`, refusal helpers, `dropExcluded`, and the per-account `reminder` key (in `ACCOUNT_KEY_NAMES`).
- `syncClient.ts`: the pause first and alone, then one `PATCH` for site changes and the rule; a `422` keeps the changes in effect, is not counted by the backoff and doesn't stop the upload; before every upload request, including each half of a split batch, consent, pause and exclusions are checked again.
- `captureHandler.ts`: the capture check and the save re-check use `effectiveRule` (never below 0.1 and 5 s).
- `test/mockApi.ts`: `PATCH /v1/settings` normalizes like the server, and a switch to answer `422`.
- `plan.md` step 3 and `validation.md`: a `422` on a body with sites is put down to the sites (the rule is range-checked before it is stored, so it goes alone next time); split halves are checked again; tracking already on with no reminder stored starts the count at the first check.

**Backup:** Git history.

## 2026-11-26 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** Linear BAC-48 (NFR-5, NFR-8, NFR-9). The extension's privacy page is still the BAC-26 R-12 placeholder, and BAC-8, BAC-32 and BAC-49 deferred excluded-sites editing to this issue. NFR-9 asks for periodic reminders that link into the controls, and NFR-8 says the user can set the continuation time. Spec-driven: agreed before code. While reading the code: a settings fetch overwrites the device's `excludedSites`, threshold and continuation, and only `trackingPaused` is ever pushed, so an offline exclusion would be lost and the site captured again. `uploadPending` doesn't re-check exclusions. The dashboard and the extension both write the whole site list with no precondition. The contract allows a threshold and continuation of 0, below BAC-7.

**What changed:** New `requirement.md` (R-1 to R-32; 12 decisions to confirm: Chrome notifications for reminders with the `notifications` permission; weekly by default, daily or every 30 days, no off; reminders checked on the existing 5-minute sync alarm; `activeTab` for "Don't capture this site", not `tabs`; the popup excludes the host minus one leading `www.`; adding a site is one click, removing confirms; rule bounds 10 to 100 % and 5 to 120 s, with capture clamped to 10 % and 5 s; an exclusion deletes the matching items still queued on the device; excluded sites merged as ordered changes on top of the server's latest list; the pause pushed first and on its own; the reminder interval as a device setting; no class diagram change; 5 open questions), `plan.md` (9 steps, 6 h) and `validation.md` (Vitest tests per file, including the three Linear tests: an excluded site is never captured after the change, offline edits sync later, no reminders while paused; manual checks M1 to M14 in real Chrome). No contract, schema or class diagram change.

**Backup:** Git history.
