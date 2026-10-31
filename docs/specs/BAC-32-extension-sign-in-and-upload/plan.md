# BAC-32 – plan

Order: the upload client first, because it has no Firebase dependency and holds most of the value; sign-in last and time-boxed. Tests are written before the code they cover.

## Files (all in `extension/`)

```
lib/
  config.ts            # API base URL, Firebase key, OAuth client ID from env (R-20)
  auth.ts              # signIn, signOut, getIdToken, current user (R-2 to R-5)
  syncClient.ts        # uploadPending, fetchSettings, sendConsent, updateSettings (R-7 to R-16)
  syncScheduler.ts     # triggers, backoff, single-flight lock (R-12, R-17)
  syncState.ts         # unpushed-settings flag, backoff state, last result (storage items)
  *.test.ts
test/
  mockApi.ts           # in-memory fake of the API, built from openapi.yaml (see below)
entrypoints/
  background.ts        # starts the scheduler, alarms, onStartup
  popup/MainScreen.tsx # sign-in / sign-out and sync status
.env.example
```

## Steps

1. **Config and types.** `config.ts` and the response types from the spec (`UploadResponse`, `Problem`, `UserSettings`). Tests for the https-only rule (R-7, R-20).
2. **Mock API (`test/mockApi.ts`).** A fake `fetch` that follows the spec: bearer check (401), consent and pause checks (403, 409), `acceptedIds` / `rejected`, idempotent `clientItemId`, 413 over a size limit, 422 for invalid bodies, switchable failures. For manual runs, also document `npx @stoplight/prism-cli mock docs/design/api/openapi.yaml` (a ready-made mock from the spec, with fixed example responses).
3. **`SyncClient` (tests first).** Upload batching and queue removal (R-10, R-11), error table (R-12, R-13), consent first (R-14), settings push and fetch with the merge rule (R-15, R-16), schema checks of sent bodies with `ajv` and `yaml` as dev dependencies (R-23). Token comes from an injected function, so no sign-in is needed yet.
4. **Sign-in spike, 2 h limit.** `auth.ts` with `launchWebAuthFlow` + Identity Toolkit REST + Secure Token refresh, tested with a fake identity API and fake `fetch`; then one real attempt in Chrome. If it does not work in 2 h, write down why in the changelog and use R-18.
5. **Scheduler and manifest.** `syncScheduler.ts` with `chrome.alarms`, `onStartup`, a watcher on the queue (10 s combined), a lock across contexts (same Web Lock approach as `ExtensionStorage`), exponential backoff. Update the manifest (`identity`, `alarms`, host permissions, stable `key`) and `manifest.test.ts` (R-19).
6. **Popup.** Signed-out / signed-in / sync-problem states, accessible names, tests with the existing React test setup (R-1, R-6).
7. **Different-account rule** (R-5) and the dev-only test token (R-18), with the production-build check.
8. **Docs.** Class diagram: add `SyncClient.updateSettings(partial)` and `BrowserExtension.signOut()` (R-24). Update BAC-26 `requirement.md` R-21 to point to R-19 here, and both changelogs.
9. **Checks.** `npm run lint`, `compile`, `test`, `build`; then the manual checks in `validation.md`.

## Risks

| Risk | Handling |
|---|---|
| `launchWebAuthFlow` + REST exchange does not work or takes too long | 2 h time-box; R-18 test token; offscreen-document fallback next sprint |
| No Firebase project or stable extension ID yet | Steps 1 to 3 and 5 to 6 do not need them; only step 4 and the demo do |
| BAC-33 not ready for the demo | Run against the Prism mock; real endpoints later |
| Merge conflicts with the BAC-39 changes (`description`, default 5) | Start code after PR #11 is merged |
