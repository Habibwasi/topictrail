# BAC-72 – YouTube description after in-app navigation: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-18 — BAC-97: no description when YouTube shows its placeholder

**Who:** Habib.

**Why:** On a video without a description, YouTube keeps the previous video's text in the hidden description box, and that text was saved.

**What changed:** R-2 says the box is not read while `#description-placeholder` is shown. Code and tests: see `docs/specs/BAC-97-wrong-youtube-description/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-23 — Definition of done complete

**Who:** Habib (with Claude Code).

**Why:** The last two items in `validation.md` section 5 were still unticked after PR #58 was approved and merged.

**What changed:** `validation.md` section 5: ticked "Decisions 1–3 confirmed" (Samuel approved PR #58) and "CI green" (all 5 jobs passed; PR merged 2026-11-23; BAC-72 moved to Done). Manual checks M1–M5 were already recorded on 2026-11-18 below.

**Backup:** Git history.

---

## 2026-11-18 — Manual checks M1–M5

**Who:** Checks run by Habib in real Chrome (`npm run dev`, local API off so items stayed queued); results recorded by Claude Code.

**Why:** Validation section 3.

**What changed:** Results, from the queued items (11 in total):
- Normal videos (5): `7CZenGLM2ds` (177 characters), `JgDNFQ2RaLQ` (54), `bV0RAcuG2Ao` (188), `O5HQ1sZseKg` (119), `JniWCb8nuyE` (135). Each has **its own** description, matching its title; none has another video's. The rows were not mapped one by one to M1–M4, but they include a direct load and in-app navigation. **M1–M4 passed** on the R-2/R-3 rule.
- Shorts (6): `sYI1ptyUPY0`, `mJwOhP_CW8Y`, `jFfewBEezlU`, `JDebiVn65xc`, `WSnbNrMQ96o`, `GGzvPN-knyI`: no description, as expected. **M5 passed.**
- **Known limitation (R-4):** `JgDNFQ2RaLQ` got only its first line (54 characters), although its full description is much longer. The collapsed snippet appears to hold only the start of the description; `#expanded` is empty until "…more" is clicked, and the extension does not click. In-app videos can therefore get less text than a direct load. Not yet measured how much; a follow-up check (snippet length before and after "…more") is suggested in the PR.

**Backup:** Git history.

---

## 2026-11-18 — Description box fallback implemented

**Who:** Habib (with Claude Code).

**Why:** Plan steps 1–4. The console check on a video reached by clicking a recommendation confirmed the cause: `og:url` still named the first video.

**What changed:**
- `extension/lib/youtube/page.ts`: `readDescription` keeps the meta description when `og:url` names the video; otherwise, on a `/watch` page, it reads the description box (`#expanded` text once "…more" was clicked, else `#attributed-snippet-text`) only when `ytd-watch-flexy[video-id]` names the video and the heading equals the cleaned page title. Otherwise no description. Spaces collapsed, line breaks kept, cut to 5000. Same signature, so the capture code is unchanged.
- `page.test.ts`: 9 new tests (direct load, stale meta tags, expanded text, whitespace and 5000 cut, half-redrawn page, wrong `video-id`, bare "YouTube" title, missing box, Shorts). 269 extension tests pass; lint, compile and build pass.
- Selectors confirmed by Habib in real Chrome on 2026-11-18 (plan step 1).
- BAC-8 `requirement.md` R-12 and decision 3, `plan.md` and `validation.md` note the new rule.

**Backup:** Git history.

---

## 2026-11-18 — Spec drafted

**Who:** Habib (with Claude Code).

**Why:** BAC-45 manual checks (2026-11-16) showed videos reached by in-app navigation are uploaded without a description, because BAC-8 R-12 only trusts the meta tags when `og:url` names the same video.

**What changed:** `requirement.md`, `plan.md`, `validation.md` drafted: keep the meta description on direct load, fall back to the watch page's description box when `video-id` and the heading both match the current video, otherwise send none. Three decisions to confirm. Note: the Linear issue says to update the BAC-26 spec, but R-12 is in the BAC-8 spec, so BAC-8 is the one to update.

**Backup:** Git history.
