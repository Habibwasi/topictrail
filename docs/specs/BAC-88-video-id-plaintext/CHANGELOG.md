# BAC-88 – Stop storing the YouTube video ID in plain text: change log

Changes to this feature's spec and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-12-14 — Step 3 deployed: the column is gone; diagram and report updated (plan steps 10 and 11)

**Who:** Habib.

**Why:** Plan step 10 (removal, after the check and the owner's yes) and step 11 (documents).

**What changed:**
- Deployed `main` at `287fa89959df` (#135): the migrate job applied 009, which cleared and dropped `content_items.platform_item_id`; revision `topictrail-api-00011-96f` serves all traffic and `/health` answers.
- Ran the rewrite once (`topictrail-migrate` execution `topictrail-migrate-n97mf`). Its line: `content_items rewritten; pg_statistic rewritten: yes`, so the old values are out of the table's live files and of the column statistics.
- Deleted the Cloud Run job `topictrail-check-video-ids`.
- R-6: removal date 2026-12-14. The newest backup holding the values is the automated one of 2026-12-14 02:00 UTC; with 7 daily backups kept it is gone after the backup of 2026-12-21, so the values are gone everywhere on 2026-12-21 (`gcloud sql backups list --instance=topictrail-db`).
- `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`: `platformItemId` removed from `content_items`; `docs/report/Images/data-schema.pdf` re-exported.
- Report: Abstract, Introduction, Project Background, Solution, Implementation, SE, Discussion and Conclusion no longer say the ID is stored in plain text; they say it was until 2026-12-14, is read from the encrypted address, and leaves the backups within seven days. Solution and Project Background no longer list it among the unencrypted fields; Implementation no longer mentions the check job.

**Backup:** Git history.

## 2026-12-14 — Step 2 deployed; the check found no difference (plan steps 8 and 9)

**Who:** Habib.

**Why:** Plan step 9: migration 009 removes the stored IDs for good, so the check's line is recorded here before it is merged. `deploy.sh` refuses to deploy 009 without it.

**What changed:**
- Deployed `main` at `af8bb5068793` (with step 1 and 2, #132): revision `topictrail-api-00010-hf8` serves all traffic, and the job `topictrail-check-video-ids` was created.
- Ran the check job once (execution `topictrail-check-video-ids-c9wwn`). Its line:

  `youtube=72 differ=0 web=0 failed=0`

  Every stored ID matches the one in its encrypted address, no web page has a stored value, and every address could be decrypted. The owner's yes (Decision 3) was already given, so the removal (#135) can be merged.

**Backup:** Git history.

## 2026-12-09 — Step 3: the order is enforced; two smaller fixes

**Who:** Samuel.

**Why:** Review of the stack before the owner's yes is used: the drop's order (deploy step 2, run the check, then 009) was only written in `plan.md`, so merging the stack and deploying once would drop the column under the old revision without a check.

**What changed:**
- `server/deploy/deploy.sh`: refuses to deploy while migration 009 is in the tree and the committed version of this change log (`git grep` on `HEAD`, so an uncommitted edit doesn't count) records no check line with `differ=0` and `failed=0`. A test runs the guard against a throwaway repository in six cases.
- `server/app/vacuum_items.py`: a lock timeout on `pg_statistic` is reported as "no" instead of failing the job after `content_items` was already rewritten.
- `plan.md` step 10: says so, and the rollback before step 1 first points the migrate job back at this image (with `--region` and `--project`). `validation.md` R-5 names the two new tests in `server/tests/test_migrations.py`.

**Backup:** Git history.

## 2026-12-07 — Step 2: unused logger removed

**Who:** Samuel.

**Why:** Habib's review of #135: `log` in `app/check_video_ids.py` was never used.

**What changed:** `server/app/check_video_ids.py`: the unused `log` is gone; `logging.basicConfig` stays for the crypto modules' messages.

## 2026-12-07 — Plan step 3: rewrite outside a search session

**Who:** Samuel.

**Why:** Habib's review of #135: `VACUUM FULL content_items` locks the table while it rewrites it.

**What changed:** `plan.md` step 10: the rewrite runs outside a BAC-65 search session.


**Backup:** Git history.

## 2026-12-05 — Removal prepared (plan step 3, merged only after the owner's yes)

**Who:** Samuel.

**Why:** Plan step 10: with the check's counts and the owner's yes, the stored IDs are removed. Prepared as a draft so it is ready.

**What changed:**
- `server/migrations/009_drop_platform_item_id.{up,down}.sql`: up takes the table lock first (at most 5 s), clears every stored value and drops the column; down adds it back as `text`, empty (R-5).
- `server/app/vacuum_items.py` (`python -m app.vacuum_items`): `VACUUM FULL content_items` and `ANALYZE` on an autocommit connection, each waiting at most 5 s for its lock, run once after the deploy with `gcloud run jobs execute topictrail-migrate --args=-m,app.vacuum_items --wait`. It then tries `VACUUM FULL pg_statistic`, where earlier ANALYZE runs left the column's common values, and prints whether that worked; it needs more rights than a table owner may have, and the result is recorded here.
- The check job is retired with the column: `server/app/check_video_ids.py`, its test, its step in `server/deploy/deploy.sh` and its line in `server/deploy/env` are removed. The Cloud Run job itself is deleted after the run (`gcloud run jobs delete topictrail-check-video-ids`).
- Tests: `test_migrations.py` covers 009 up (a stored value, then no column), down (the column back, every value `NULL`) and up again; in the production order (stored value, ANALYZE, 009 up, rewrite) the table gets a new file and keeps its rows; the rewrite refuses a transaction. That the `UPDATE` cleared the old bytes can't be read through SQL; the new file is the evidence. `test_browse_pg.py` checks that the column doesn't exist; `test_export_pg.py` no longer reads it.

**Backup:** Git history. The removed values stay in the daily Cloud SQL backups for 7 days after the migration (R-6).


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
