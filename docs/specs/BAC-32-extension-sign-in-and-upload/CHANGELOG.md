# BAC-32 – Extension sign-in and upload: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-10-31 — First draft of the spec

**Who:** Habib (drafted with Claude Code); review by Samuel pending.

**Why:** Spec-driven rule: the spec is written and agreed before the code. BAC-32 is in progress and its API dependencies are now decided (BAC-39).

**What changed:** New `requirement.md`, `plan.md`, `validation.md`. Upload client first, sign-in as a 2-hour spike with a test-token fallback. Findings that go beyond the Linear text: the extension must push `trackingPaused` to the server (R-15, the server starts users paused); the permissions grow beyond `storage` (R-19, replaces BAC-26 R-21); a different account signing in clears the queue (R-5). The class diagram changes (`SyncClient.updateSettings`, `BrowserExtension.signOut`) are planned with the code, not made now.

**Backup:** Git history.
