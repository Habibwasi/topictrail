# BAC-88 – Stop storing the YouTube video ID in plain text: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-07 — Step 2: unused logger removed

**Who:** Samuel.

**Why:** Habib's review of #135: `log` in `app/check_video_ids.py` was never used.

**What changed:** `server/app/check_video_ids.py`: the unused `log` is gone; `logging.basicConfig` stays for the crypto modules' messages.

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

## 2026-12-05 — The count-only check (plan step 2)

**Who:** Samuel.

**Why:** Plan step 2: before any stored ID is removed, count how many differ from their address or cannot be checked.

**What changed:**
- `server/app/check_video_ids.py` (`python -m app.check_video_ids`): reads items with a stored value, decrypts their addresses with each user's key and prints `youtube=<n> differ=<m> web=<w> failed=<f>`. A key or address that cannot be opened counts as `failed`; an unreachable key service fails the job instead, so an outage never reads as bad data. The session is read-only in PostgreSQL, and it prints no ID, address or user (R-4, R-7).
- `server/deploy/deploy.sh`, `server/deploy/env`: deploys it as the Cloud Run job `topictrail-check-video-ids` with the reconciler's service account and key settings; it is never scheduled. A dedicated account with only Cloud SQL, the database secret and KMS decrypt would be narrower; the job is run once, with no more access than the API service already has, so the plan's choice stands.
- `server/tests/test_check_video_ids_pg.py`: the R-4 proof in `validation.md` (one match, one difference, one `WEB` value, one address that doesn't decrypt), that rows without a stored value are not counted, that a key that can't be opened counts as `failed`, and that an unreachable key service fails the job.

**Backup:** Git history.

## 2026-12-04 — Stop writing and reading the column (plan step 1)

**Who:** Samuel.

**Why:** Plan step 1: the video ID is kept only inside the encrypted address.

**What changed:**
- `server/app/sync/urls.py`: `youtube_video_id()` (R-2).
- `server/app/api/schemas.py`: a `YOUTUBE` upload whose address isn't the watch address of its `platformItemId` is `422`; the message names no value (R-3, R-7).
- `server/app/repo/items.py`: `NewItem` and `ItemRow` lose `platform_item_id`; new rows store `NULL` and no query reads the column (R-1). Callers in `sync_service.py` and two scripts follow.
- `server/app/services/item_crypto.py`: `platformItemId` is taken from the decrypted address for `YOUTUBE`, `null` for `WEB` (R-2).
- Tests: `test_sync_urls.py`, `test_problems.py`, `test_browse_pg.py`, `test_search_keyword_pg.py` (new); `topics_support.py` maps uploads by `client_item_id`, `test_export_pg.py` checks the column is `NULL` and the ID comes from the address.

**Backup:** Git history.

## 2026-12-04 — Spec

**Who:** Samuel.

**Why:** `content_items.platform_item_id` keeps the YouTube video ID in plain text, so the database shows which videos each user captured. Found while checking the report (BAC-69, PR #130).

**What changed:** `requirement.md` (R-1 to R-7, four decisions), `plan.md` (three steps), `validation.md`.

**Backup:** Git history.
