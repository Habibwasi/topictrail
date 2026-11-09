# BAC-32 – plan

Order: per-account storage and the upload client first, because they have no Firebase dependency and hold most of the value; real sign-in last and time-boxed. Tests are written before the code they cover.

The code branch starts from PR #11 (BAC-39: `description` field, continuation default 5) and is rebased onto `main` once that is merged.

## Files (all in `extension/`)

```
lib/
  config.ts            # API base URL, Firebase config, OAuth client ID from env (R-9, R-22)
  apiTypes.ts          # UploadResponse, Problem, server UserSettings (from openapi.yaml)
  extensionStorage.ts  # now per account: keys local:acct:<uid>:…; accounts, switch data (R-5 to R-8, R-15)
  auth.ts              # signIn, confirmSwitch, signOut, restore, behind an AuthBackend (R-1 to R-8, R-10)
  firebaseBackend.ts   # launchWebAuthFlow + signInWithCredential from firebase/auth/web-extension (R-2 to R-4)
  googleOAuth.ts       # Google auth URL, ID token and nonce check from the redirect (R-2)
  devTokenBackend.ts   # dev-only test token (R-20)
  syncClient.ts        # uploadPending, fetchSettings, sendConsent, updateSettings (R-9 to R-18)
  syncScheduler.ts     # triggers, backoff, single-flight lock (R-14, R-19)
  messages.ts          # popup → service worker requests
  *.test.ts
test/
  mockApi.ts           # in-memory fake of the API, following openapi.yaml (see below)
  openapi.ts           # request-body validators built from openapi.yaml (R-25)
  mockServer.ts        # mockApi on http://127.0.0.1:4010 for manual checks (npm run mock-api)
scripts/
  check-production-build.mjs  # runs after wxt build; fails on test-token code (R-20)
entrypoints/
  background.ts        # sign-in messages, scheduler, alarms, onStartup
  popup/SignInScreen.tsx, AccountSwitchWarning.tsx, AccountBar.tsx, FailedItems.tsx, MainScreen.tsx
.env.example
```

## Storage layout (R-6)

`local:activeAccount` holds `{ uid, email }` or nothing. `local:lastAccount` remembers the last account, for the switch warning. `session:pendingSwitch` holds a switch warning that waits for an answer: the popup closes during Google sign-in, so the answer cannot travel in memory (R-7). `local:signInNotice` tells the sign-in screen that the session ended by itself (R-10). Every per-account value lives under `local:acct:<uid>:` (`settings`, `pendingItems`, `consent`, `failedItems`, `syncState`). `ExtensionStorage` keeps its BAC-26 functions and works on the active account; with no active account, reads return the paused defaults and `savePending` refuses (R-8). Writes keep the one cross-context Web Lock from BAC-26. Old unowned BAC-26 keys (`local:settings`, `local:pendingItems`, `local:consent`) remain untouched and are not adopted or sent; their eventual import or deletion needs a separate decision.

## Steps

1. **Config and API types.** `config.ts` (https-only rule) and `apiTypes.ts`. Tests first (R-9, R-22).
2. **Per-account storage.** Rework `ExtensionStorage` as above, with `setActiveAccount`, `waitingCountFor(uid)`, `deleteAccountData(uid)`, `watchActive`. The existing BAC-26 tests run with a signed-in test account; new tests cover isolation, refusal while signed out and preservation of unowned data (R-6 to R-8). Badge and popup hooks watch the active account's keys.
3. **Mock API (`test/mockApi.ts`).** A fake `fetch` that follows the spec: bearer check (401), consent and pause checks (403, 409), `acceptedIds` / `rejected`, idempotent `clientItemId`, 413 over a size limit, 422 for invalid items, switchable failures, a request log. For manual runs, `npm run mock-api` serves the same mock on `http://127.0.0.1:4010` (Prism, `npx @stoplight/prism-cli mock`, answers with fixed examples, so the queue would never empty).
4. **`SyncClient` (tests first).** Batching and queue removal (R-12, R-13), error table and backoff inputs (R-14), 413 halving and 422 isolation into `failedItems` (R-15), consent first (R-16), settings push and fetch with the merge rule (R-17, R-18), schema checks of sent bodies with `ajv` and `yaml` as dev dependencies (R-25). Token from an injected function.
5. **Sign-in spike, 2 h limit.** `auth.ts`: `launchWebAuthFlow` (Google, `response_type=id_token`, nonce) → `GoogleAuthProvider.credential(idToken)` → `signInWithCredential` from `firebase/auth/web-extension`; `onAuthStateChanged` sets the active account; `getIdToken(force)`; `signOut`. Runs in the service worker; the popup asks it by message. Unit tests with the identity API and SDK replaced (`vi.mock`). Then one real attempt in Chrome once the Firebase project exists. If it does not work in 2 h, write down why in the changelog and use R-20.
6. **Scheduler and manifest.** `syncScheduler.ts`: `chrome.alarms` (5 min), `onStartup`, after sign-in, a watcher on the queue (10 s combined), a Web Lock so one sync runs at a time, exponential backoff with `Retry-After`. Manifest: `identity`, `alarms`, API host permission, stable `key`; `manifest.test.ts` updated (R-19, R-21).
7. **Popup.** Sign-in screen first (R-1); account-switch warning with Keep / Delete (R-7); email and Sign out; sync status; "couldn't upload" list with view and delete (R-15). Tests with the existing React test setup.
8. **Dev test token (R-20)** and the production-build check.
9. **Docs.** Class diagram: `SyncClient.updateSettings(partial)`, `BrowserExtension.signOut()`, `ExtensionStorage.failedItems` (R-26). BAC-26 `requirement.md`: R-19 and R-21 point here, R-1 notes that sign-in now comes before the consent screen. Both changelogs and the top-level changelog.
10. **Checks.** `npm run lint`, `compile`, `test`, `build`; then the manual checks in `validation.md`.

## Risks

| Risk | Handling |
|---|---|
| `launchWebAuthFlow` + SDK does not work in the service worker, or takes too long | 2 h time-box; R-20 test token; offscreen-document fallback next sprint |
| No Firebase project or stable extension ID yet (both set up on 2026-11-03) | Steps 1 to 4 and 6 to 8 do not need them; only the real attempt in step 5 and the demo do |
| BAC-33 not ready for the demo | Run against `npm run mock-api`; real endpoints later |
| PR #11 changes before merge | Code branch is rebased on `main` after #11 is merged |
| Firebase SDK adds bundle size | Only `firebase/app` and `firebase/auth/web-extension` are imported; size noted in the changelog |
