# BAC-7 – Engagement thresholds: change log

Changes to this feature's spec. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-18 — A test for idle pages after scrolling (BAC-91)

**Who:** Samuel.

**Why:** TC-C04 in the BAC-18 run expected an idle page not to qualify, which R-6 does not say. Nothing in the tests showed what R-6 means for a page that is scrolled and then left idle.

**What changed:** `extension/lib/webpage/engagementProbe.test.ts`: scrolling to the middle in 8 s and then no input for 2 minutes qualifies 23 s after the last scroll and ends with 37 s of active dwell. No rule or code change.

## 2026-11-09 — Updated with what BAC-8 found; brought up to date

**Who:** Habib (with Claude Code).

**Why:** BAC-8 implemented the video rule and tested it in real Chrome (checks M1–M10, PR #20), and PR #20's review found that the last stretch before a pause was dropped. The branch also conflicted with its base (#11).

**What changed:** R-1: the stretch that ends in a pause or the end of the video counts. R-5: a live stream can report a finite length (M7), so it is recognised from the player. Decision 3: the ad check is confirmed (M6). `validation.md` gains the matching cases. Merged the updated BAC-39 branch (#11, which now includes `main`). The web values (R-6 to R-8) are unchanged and still proposed.

**Backup:** Git history.

---

## 2026-10-31 — First draft of the spec

**Who:** Habib (drafted with Claude Code); review by Samuel pending.

**Why:** BAC-8 and BAC-9 need concrete thresholds to build and test against.

**What changed:** New `requirement.md`, `plan.md`, `validation.md`. Video rule uses the existing 0.1 ratio and the 5 s checkpoint from BAC-39; web values (30 s dwell, 25% depth, 30 s idle cutoff) are proposed and unvalidated.

**Backup:** Git history.
