# BAC-48 – Extension privacy settings and tracking reminders: change log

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
