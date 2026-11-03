# BAC-8 – YouTube capture and engagement detection: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and, later, to its code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-03 — Code written (steps 1–6); decisions confirmed

**Who:** Written by Claude Code at Habib's request; Habib confirmed decisions 1–5.

**Why:** Implement the plan.

**What changed:**
- `extension/lib/`: `engagement.ts` (WatchTracker, `isEngaged`, `buildVideoItem`), `urlRules.ts`, `captureRules.ts` (`isCaptureAllowed`), `captureHandler.ts` (background checks and save), `contentCaptureScript.ts`, `youtube/page.ts`. `entrypoints/youtube.content.ts`; `background.ts` routes tab messages to the capture handler only.
- Tests: `engagement`, `captureRules`, `captureHandler`, `contentCaptureScript`, `youtube/page` and the manifest test (219 tests in total pass); lint, compile and build pass. The built manifest keeps `storage`, `identity`, `alarms` and adds one content script for `https://www.youtube.com/*`.
- Found while coding, now in the spec: YouTube keeps the first page's meta tags across in-page navigation, so the description is only used when `og:url` names the same video (R-12). The URL helpers moved to a storage-free `urlRules.ts` after the first build bundled storage code into the content script (unused, but against R-18); an ESLint rule now prevents it. The background stores the ratio it computed, not the sender's (R-14), and tabs can no longer send sign-in or sync messages.
- Class diagram v3: `EngagementDetector` gains `-continuationTimeSec: int`; its note mentions the 5 s gate. BAC-32 `requirement.md` R-21 points to R-17.
- Not yet verified on real YouTube: the Shorts player selector and the `ytp-live` class (M5, M7). Still open: manual checks M1–M10, the PR.

**Backup:** Git history.

---

## 2026-11-03 — Spec first written

**Who:** Written by Claude Code at Habib's request.

**Why:** Spec-driven development: requirements, plan and validation before any code (BAC-8, sprint task 4).

**What changed:** New `requirement.md` (R-1 to R-20, five decisions to confirm), `plan.md` (7 steps) and `validation.md` (automated tests and manual checks M1–M10 on real videos). Builds on BAC-32 (PR #16) and the rules in BAC-7 (PR #12) and BAC-39 (PR #11).

**Backup:** Git history.
