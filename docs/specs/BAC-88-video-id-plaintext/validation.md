# BAC-88 – Stop storing the YouTube video ID in plain text: validation

Requirements: `requirement.md`. Plan: `plan.md`.

| Requirement | Proof |
|---|---|
| R-1 | Integration test: upload a `YOUTUBE` item; `SELECT platform_item_id` for that row is `NULL`. |
| R-2 | Integration tests: after that upload, `GET /v1/items`, a search that finds the item and the export each return `platformItemId` equal to the uploaded ID. A `WEB` item returns `null`, including one whose address is a YouTube watch address. The existing contract test against `openapi.yaml` still passes. |
| R-3 | Unit tests on `UploadItem`: a `YOUTUBE` item whose `sourceUrl` has a different `v`, or is not a watch address (for example `/shorts/<id>`), is refused; the matching case is accepted. Integration test: the request gets `422 VALIDATION_FAILED` and stores nothing. |
| R-4 | Integration test of the check: with stored values written directly in the test database for one matching `YOUTUBE` item, one differing `YOUTUBE` item, one `WEB` item and one `YOUTUBE` item whose address can't be decrypted, it prints exactly `youtube=3 differ=1 web=1 failed=1`, writes nothing, and its output contains no ID or address. The production run's line is recorded in `CHANGELOG.md`. |
| R-5 | Migration test (the later pull request): up, down, up succeeds on the test database; up clears a stored value and removes the column, after down it exists and every value is `NULL`. A test runs `app.vacuum_items` in the production order (stored value, 009 up, rewrite) and checks that the table gets a new file; that the old bytes are gone can't be read through SQL. Whether `pg_statistic` was rewritten in production is recorded from the job's output. The production `VACUUM FULL` run is recorded in `CHANGELOG.md`. A test runs `deploy.sh`'s guard against a throwaway repository and checks that it refuses 009 unless a check line with `differ=0` and `failed=0` is committed in this folder's `CHANGELOG.md` (not only in the working tree), and one that a lock timeout on `pg_statistic` is reported as "no". |
| R-6 | The change-log entry for the migration gives its date and the date the last backup holding the values expires (7 days later), checked against `gcloud sql backups list`. |
| R-7 | The R-3 unit tests assert the error message contains neither the ID nor the address; the R-4 test asserts the same for the check's output. |
