# BAC-88 – Stop storing the YouTube video ID in plain text: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-04 — Spec

**Who:** Samuel.

**Why:** `content_items.platform_item_id` keeps the YouTube video ID in plain text, so the database shows which videos each user captured. Found while checking the report (BAC-69, PR #130).

**What changed:** `requirement.md` (R-1 to R-7, four decisions), `plan.md` (three steps), `validation.md`.

**Backup:** Git history.
