# BAC-32 – Extension sign-in and upload: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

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
