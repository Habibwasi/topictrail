# BAC-88 – Stop storing the YouTube video ID in plain text: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-07 — Plan step 3: rewrite outside a search session

**Who:** Samuel.

**Why:** Habib's review of #135: `VACUUM FULL content_items` locks the table while it rewrites it.

**What changed:** `plan.md` step 10: the rewrite runs outside a BAC-65 search session.

**Backup:** Git history.

## 2026-12-05 — Plan step 3: statistics and rollback

**Who:** Samuel.

**Why:** Review of the prepared removal: ANALYZE keeps a column's common values in `pg_statistic`, which `VACUUM FULL content_items` doesn't rewrite, and the plan had no rollback order.

**What changed:** `plan.md` step 10: the rewrite also tries `pg_statistic` and its result is recorded; how to roll back (traffic to a step-1 or step-2 revision, or the down migration first). `validation.md` R-5: the rewrite test follows the production order and says what SQL can't show.

**Backup:** Git history.

## 2026-12-05 — Plan step 3: what the removal pull request also changes

**Who:** Samuel.

**Why:** While preparing the migration: once the column is dropped, the check job and three tests that read it directly would fail, and the plan didn't say how `VACUUM FULL` runs as a job.

**What changed:** `plan.md` step 10: the removal pull request is prepared as a draft and merged only after the owner's yes. It also removes the check job (module, test, deploy step, env line) and the tests' direct reads of the column, and adds `app/vacuum_items.py`, run once with `gcloud run jobs execute topictrail-migrate --args=-m,app.vacuum_items`. The deploy order (migration before revision) is safe because the running code already ignores the column. `validation.md` R-5: a test also covers the rewrite module.

**Backup:** Git history.

## 2026-12-04 — Spec

**Who:** Samuel.

**Why:** `content_items.platform_item_id` keeps the YouTube video ID in plain text, so the database shows which videos each user captured. Found while checking the report (BAC-69, PR #130).

**What changed:** `requirement.md` (R-1 to R-7, four decisions), `plan.md` (three steps), `validation.md`.

**Backup:** Git history.
