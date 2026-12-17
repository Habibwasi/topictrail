# BAC-32 – Extension sign-in and upload: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-17 — BAC-89: TC-E05 replayed as an automated test; the failure is not reproduced

**Who:** Samuel.

**Why:** TC-E05 failed in the BAC-18 run: an item kept with "Keep them" did not reach its own account's library after switching back (R-6, R-7).

**What we found:**
- The steps of TC-E05, replayed with the real sign-in, storage, scheduler and sync code against the mock API, pass, also when the service worker restarts between the steps. That code has not changed since the tested build (`3570e37`).
- The API's request log for the run (2026-12-08 12:00 to 2026-12-09 12:00 UTC) has no refused upload and no response with a rejected item. An account gets its KMS key when the server creates it, and only two were created during the run: the test account (2026-12-08 13:42) and one at 2026-12-09 08:52, 57 seconds after the first account deletion (TC-J01, TC-J02). So a second test account did not exist on the server when TC-E05 ran. An account the server has never accepted (the allow-list refused sign-ups four times on 2026-12-08, 13:27 to 13:37) cannot upload; its item stays queued on the device.
- The log does not say which account a request came from. If TC-E05 used an own account instead, this does not explain the failure.

**What changed:** New `extension/lib/keptItems.test.ts` (three tests) and its `validation.md` rows. No change to the extension's code. TC-E05 keeps its recorded Fail: it needs a re-run with a second account the server has accepted.

**Backup:** Git history.

## 2026-12-02 — BAC-82: the extension says when sign-up is closed

**Who:** Samuel.

**Why:** With the sign-up allow-list (BAC-42 R-19), a Google account that isn't on the list gets `401 SIGNUP_CLOSED`. The extension treated every second `401` as an expired session, so that user was told "Your session has ended. Sign in again." and would loop through sign-in without learning why. The dashboard already shows its own message for this code.

**What changed:**
- BAC-42 `requirement.md` R-19, `plan.md` step 9, `validation.md` (extension tests); BAC-32 `requirement.md` R-10 and its `validation.md` row: the exception for `SIGNUP_CLOSED`.
- `extension/lib/syncClient.ts`: a second `401` whose code is `SIGNUP_CLOSED` fails with that code instead of `SESSION_EXPIRED`.
- `extension/lib/syncScheduler.ts`, `auth.ts`: it signs out like an expired session (no retry, the queue is kept) and leaves the notice `SIGNUP_CLOSED`.
- `extension/entrypoints/popup/SignInScreen.tsx`, `MainScreen.tsx`: "This Google account isn't allowed to use TopicTrail yet."
- `extension/lib/types.ts`, `apiTypes.ts`, `extensionStorage.ts`: the new code and the `SignInNotice` type.

**Backup:** Git history.

## 2026-11-28 — R-21 note: BAC-48 adds two permissions

**Who:** Samuel.

**Why:** BAC-48 R-29 adds `activeTab` and `notifications` to the manifest, which R-21 lists exactly.

**What changed:** `requirement.md` R-21 gets a note pointing to BAC-48. The requirement itself is unchanged.

**Backup:** Git history.

---

## 2026-11-24 — R-19: the automatic sync could stop while the extension was in use

**Who:** Samuel.

**Why:** In a live run a captured video stayed in the queue for over ten minutes. Two causes: the background created the 5-minute sync alarm again on every service-worker start, which moves its next run 5 minutes ahead, so a worker woken more often than that (every capture and YouTube page check wakes it) never synced; and the first item queued after a worker start did not trigger the 10-second sync, because the background had no earlier count to compare with.

**What changed:** Code only, R-19 unchanged. `syncScheduler.ts`: `ensurePeriodicAlarm` creates the alarm only when it is missing, and `queueGrew` counts every queued item as new on the first look after a start. `background.ts` uses both. Two tests in `syncScheduler.test.ts`.

**Backup:** Git history.

---

## 2026-11-24 — R-14 and R-16 changed by BAC-59

**Who:** Habib.

**Why:** BAC-59 adds consent withdrawal and pause to the dashboard. A `403 CONSENT_REQUIRED` that re-sent the extension's consent would undo a withdrawal made there.

**What changed:** `requirement.md` R-14 and R-16 each carry a pointer to BAC-59 R-22 and R-23, which replace their `CONSENT_REQUIRED` rules. R-17 (the pause push) is unchanged: BAC-59 has no pause in the dashboard (its Decision 12). Code in `extension/lib/syncClient.ts` and `extensionStorage.ts` (BAC-59 PR #68).

**Backup:** Git history.

## 2026-11-09 — Merged with main after PR #15

**Who:** Habib (with Claude Code).

**Why:** PR #16 review: conflicts with the account-isolation wording merged to main in PR #15.

**What changed:** `requirement.md` keeps R-7 with **Cancel** and the warning that survives the popup closing; R-8 keeps the merged rule (unowned BAC-26 data and consent are never assigned, read or sent). `plan.md` no longer says BAC-26 keys are moved into the first account, and step 2 lists preservation tests instead of migration. `validation.md` takes main's R-8 row and uses the real name `waitingCountFor`. No code change.

**Backup:** Git history.

---

## 2026-11-08 — Privacy review fixes: session binding, stale writes, withdrawal, ownerless data

**Who:** Samuel (with T3 / Devin).

**Why:** An independent review of PR #16 (head d83a540) reproduced a token from the wrong account during a switch, a stale consent write that recreated deleted data, uploads continuing after consent withdrawal, and BAC-26 data being given to the first account that signs in.

**What changed:**
- Syncs are bound to one auth session (token and abort signal); a switch or sign-out cancels them.
- Every per-account write checks the active account inside the storage lock and refuses with `NotSignedInError` otherwise.
- The upload re-reads queue, consent and pause before each batch; the background schedules a sync soon after an unsynced consent change (withdrawal).
- R-8 changed: BAC-26 data is no longer moved into the first account. It is left untouched and never read or sent. **Open decision for the team:** offer import, or delete it. Not tested with live Chrome or Firebase.

**Backup:** Git history.

---

## 2026-11-03 — Firebase project set up; M3 passed

**Who:** Habib (with Claude Code).

**Why:** The last open check: real Google sign-in (R-2 to R-4, R-21).

**Results:**
- **M3 passed.** Signed in with a real Google account through Chrome's identity window and the Firebase SDK in the service worker; after closing Chrome and starting it again, still signed in with the email shown. The service worker survived the Google window, so the open risk from plan step 5 did not happen. Google's sign-in endpoints needed no host permission (R-21).
- First attempt looked like a sign-out after restart, but the cause was the dev runner: `npm run dev` started Chrome with a new temporary profile each time. `wxt.config.ts` now keeps the profile in `.wxt/chrome-data` (web-ext `chromiumProfile` + `keepProfileChanges`; a `--user-data-dir` flag is overridden by web-ext's own).
- Google's side was also checked directly: an auth request with our redirect URI reaches the sign-in page, a wrong one gets `redirect_uri_mismatch`.
- Still open: **M4 with two real Google accounts** (done with test tokens).

**What changed:** `requirement.md` R-2, R-21 and section 6 (project set up); `validation.md` M3 steps; `plan.md` risk row; `extension/wxt.config.ts`; `extension/README.md`.

**Backup:** Git history.

---

## 2026-11-03 — Manual checks M1, M2, M4 (test tokens), M5, M6

**Who:** Habib (run by Claude Code).

**Why:** `validation.md` section 3. Run in Playwright's Chromium with the development build, `npm run mock-api` and two test tokens (`test-a`, `test-b`).

**Results:**
- **M1 passed.** Sign-in screen first; after sign-in, consent, tracking on and 3 test items, the queue was empty about 10 s after the last item. Mock saw `POST /v1/consent`, `PATCH /v1/settings` and one `POST /v1/sync/items`.
- **M2 passed.** Mock offline: item kept, popup says it cannot reach TopicTrail, delays grew 1, 2, 4, 8 min. Mock online again with the popup closed: the retry alarm fired one minute after the failure and uploaded the item. After a mock restart (forgotten consent) the `403 CONSENT_REQUIRED` path re-sent consent and the next retry uploaded.
- **M4 passed with test tokens** (real Google still waits for M3). Switching A to B with 2 items waiting shows both emails and the count; **Cancel** signs B out and keeps A's items; the warning survives closing the popup; **Keep them** keeps A's items under A, and signing back in as A (no warning, B had nothing waiting) uploaded them with A's token; **Delete them** removed every `acct:test-a:` key. When the session's account differed from the stored one at start-up, the extension signed out instead of continuing as the stored account.
- **M5 failed, then fixed.** With a test token in `.env.local`, `npm run build` failed the check: `loadConfig` read `import.meta.env` as a whole object, so Vite inlined every `WXT_*` value, the token included, into the production bundle. `lib/config.ts` now reads each variable by name, and a test fails if any source file uses the env object whole. The build now passes the check with the token set.
- **M6 passed.** Only the extension's own pages and `http://127.0.0.1:4010` were contacted.
- Not run: **M3** (needs the Firebase project).

**What changed:** `lib/config.ts`, `lib/config.test.ts` (134 tests). `test/mockServer.ts`: `o` + Enter takes the mock offline and back without losing its data; M2 in `validation.md` uses it. `.env.example` names `npm run mock-api` instead of Prism.

**Backup:** Git history.

---

## 2026-11-03 — Code

**Who:** Habib (with Claude Code); Samuel reviews in the pull request.

**Why:** Plan steps 1 to 9.

**What changed:**
- Code as in `plan.md` (files list updated to match). `npm run lint`, `compile`, `test` (133 tests) and `build` pass.
- Spec changes found while building: R-7 gets a **Cancel** button and the pending switch is kept in `session` storage, because the popup closes during Google sign-in and would lose the warning. A Firebase network error while refreshing the token counts as a network problem, not a sign-out (only `SessionEnded` signs out). Manual runs use `npm run mock-api` (the tests' mock as a local server) instead of Prism, whose fixed example responses never empty the queue.
- Sign-in spike (plan step 5): code and unit tests done; the real attempt in Chrome waits for the Firebase project. Until then, manual runs use the test token (R-20).

**Manual checks:** not run yet. M1, M2, M5 and M6 need only `npm run mock-api` and a test token; M3 and M4 need the Firebase project.

**Backup:** Git history.

## 2026-11-03 — Decisions agreed

**Who:** Habib (with Claude Code); Samuel reviews in the pull request.

**Why:** The four decisions in section 7 of the draft needed answers before the code.

**What changed:**
- Sign-in comes first (R-1, R-8): no capturing without an account. The draft let tracking run while signed out.
- Per-account storage (R-6, R-7): queue, consent, settings and the "couldn't upload" list are kept per Firebase user ID. Switching accounts shows a warning with **Keep them** / **Delete them**. The draft cleared the queue instead.
- Invalid items (R-15) move to a "couldn't upload" list that the popup shows, rather than being dropped silently.
- Sign-in (R-2 to R-4): `launchWebAuthFlow` plus `signInWithCredential` from `firebase/auth/web-extension`, run in the service worker. The SDK keeps the session and refreshes tokens, so the draft's own token storage and refresh rules are gone.
- Host permissions: only the API origin (R-21).
- Requirements renumbered R-1 to R-26; `plan.md` (storage layout, new step 2) and `validation.md` updated to match. `ExtensionStorage.failedItems` added to the planned class-diagram changes (R-26).

**Backup:** Git history.

## 2026-10-31 — First draft of the spec

**Who:** Habib (drafted with Claude Code); review by Samuel pending.

**Why:** Spec-driven rule: the spec is written and agreed before the code. BAC-32 is in progress and its API dependencies are now decided (BAC-39).

**What changed:** New `requirement.md`, `plan.md`, `validation.md`. Upload client first, sign-in as a 2-hour spike with a test-token fallback. Findings that go beyond the Linear text: the extension must push `trackingPaused` to the server (R-15, the server starts users paused); the permissions grow beyond `storage` (R-19, replaces BAC-26 R-21); a different account signing in clears the queue (R-5). The class diagram changes (`SyncClient.updateSettings`, `BrowserExtension.signOut`) are planned with the code, not made now.

**Backup:** Git history.

## 2026-11-08 — Review alignment

Preserve unowned legacy data and consent without assigning them to the first account; clarify 200 rejected IDs versus 422 isolation. The requirements, plan and validation were updated together. Previous versions are in Git history.
