# BAC-88 – Stop storing the YouTube video ID in plain text: plan

Requirements: `requirement.md`. Proof: `validation.md`.

## Step 1 – Stop writing and reading the column (one pull request)

1. `server/app/sync/urls.py`: add `youtube_video_id(normalized_url) -> str | None`, the `v` value of a normalised watch address, otherwise `None`.
2. `server/app/api/schemas.py`, `UploadItem._youtube_id`: for `YOUTUBE`, also refuse when `youtube_video_id(source_url) != platform_item_id` (R-3). The message names the fields, not their values (R-7).
3. `server/app/repo/items.py`: `NewItem` and `ItemRow` lose `platform_item_id`; `insert_item` no longer names the column, so new rows get `NULL` (R-1); the selects stop reading it. Callers that build `NewItem`: `server/app/services/sync_service.py`, `server/scripts/eval_search.py`, `server/scripts/bench_embeddings.py`.
4. `server/app/services/item_crypto.py`, `open_item`: `platform_item_id = youtube_video_id(source_url)` when the platform is `YOUTUBE`, otherwise `None` (R-2). `json_shapes.py` is unchanged. Browse, search and export all build items through `open_item`.
5. Tests that read the column directly move to the API's answer: `server/tests/topics_support.py` (maps uploads to item IDs through the column) and `server/tests/test_export_pg.py` (compares the export with the column). New tests: see `validation.md`. Changelog entries in this folder and at the top level.

## Step 2 – The check (same pull request)

6. `server/app/check_video_ids.py`, run with `python -m app.check_video_ids`: for each user with such items, unwrap the key, decrypt the addresses of items whose `platform_item_id` is not `NULL`, and count as in R-4. A row that fails to decrypt is counted in `failed`, not raised. It prints one line, `youtube=<n> differ=<m> web=<w> failed=<f>`, and writes nothing (R-4, R-7).
7. `server/deploy/deploy.sh`: deploy it as a Cloud Run job like the reconciler job, with the API's service account and the same key settings (`key_env`), since the migrate job has no key access. It is only deployed, never scheduled.

## Step 3 – Production (after the pull request merges)

8. Deploy with `server/deploy/deploy.sh`. Uploads now store `NULL`; responses take the ID from the address.
9. Run the check job and record its line in this folder's `CHANGELOG.md`.
10. If `differ=0` and `failed=0`, ask the owner once whether to remove the values (Decision 3). The next pull request is prepared as a draft while waiting and is merged only after a yes. It adds migration `009_drop_platform_item_id` (up: `UPDATE content_items SET platform_item_id = NULL`, then `ALTER TABLE content_items DROP COLUMN platform_item_id`; down: add it back as `text`, empty). Once the column is gone the check job can't run, so the same pull request removes it (`app/check_video_ids.py`, its test, its step in `deploy.sh` and its line in `deploy/env`) and the tests that read the column directly. It adds `app/vacuum_items.py`, which runs `VACUUM FULL content_items` outside a transaction (it cannot run inside the migration's). A deploy runs the migration before the new revision; the running revision already ignores the column (step 1), so nothing reads it in between. Then `gcloud run jobs execute topictrail-migrate --args=-m,app.vacuum_items --wait` runs the rewrite once with the migrate job's settings, outside a BAC-65 search session, because `VACUUM FULL` locks the table while it rewrites it, and `gcloud run jobs delete topictrail-check-video-ids` removes the job. The rewrite also tries `VACUUM FULL pg_statistic`, where ANALYZE kept the column's most common values; that needs more rights than a table owner may have, so the job prints whether it worked and the result is recorded. Rolling back: traffic may go back to a step-1 or step-2 revision (`gcloud run services update-traffic`); `deploy.sh` from an older commit stops at the migrate job, because its migrations don't include 009. To go back before step 1, first run `gcloud run jobs execute topictrail-migrate --args=-m,app.migrate,down` from this image (the column returns empty), then move traffic. Record the date; the backups holding the values expire 7 days later (R-6). Otherwise stop, record the counts, and leave the column until the cause is understood.
11. Update the data schema diagram (`docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`), the Solution and Discussion chapters of the report, and close BAC-88.
