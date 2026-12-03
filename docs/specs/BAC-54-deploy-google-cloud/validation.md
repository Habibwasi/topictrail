# BAC-54 – Deploy to Google Cloud (EU): validation

How to prove each requirement in `requirement.md`. Automated tests cover only the code changes (access log, rewrite config, scripts' static checks). Everything about the cloud resources is proven by manual checks against the deployed project, with the observed output recorded in `CHANGELOG.md`.

## 1. Commands (same as CI)

```
npx --yes @redocly/cli@2.72.1 lint docs/design/api/openapi.yaml
cd server && ruff check . && ruff format --check . && pytest    # against postgres:16
cd dashboard && npm run lint && npm test && npm run build
cd extension && npm run lint && npm run compile && npm test && npm run build
shellcheck --shell=bash server/deploy/*.sh                       # new CI step (R-24)
```

## 2. Automated tests

### `server/tests/test_access_log.py` (written, passing: step 1)

| Test | Requirement |
|---|---|
| Real uvicorn started with `logging.json` (subprocess): `GET /v1/items?q=zebrafinch+secret&limit=5` with `Authorization: Bearer tok123`, then `POST /v1/sync/items` with body `{"title": "Private diary entry"}` → the access lines are exactly `INFO:     GET /v1/items 200` and `INFO:     POST /v1/sync/items 200`; the output contains none of `zebrafinch`, `secret`, `limit`, `?`, `tok123`, `Private diary`, `127.0.0.1` | R-15 |
| Formatter on a uvicorn record `("10.0.0.1:5000", "GET", "/v1/items?q=x", "1.1", 404)` → `INFO:     GET /v1/items 404` | R-15 |
| Formatter on a record with 2 arguments, one containing `?q=leak` → the fixed line `access line in an unexpected format (not logged)` | R-15 |
| After formatting, the original record's arguments are unchanged (other handlers unaffected) | R-15 |

### `server/tests/test_no_store.py` (written, passing: step 2)

| Test | Requirement |
|---|---|
| `GET /v1/settings` without a token (refused) → `Cache-Control: private, no-store` | R-14a |
| `POST /v1/sync/items` with `{"items": "not a list"}` (signed-in user faked) → 422 with `private, no-store` | R-14a |
| `GET /v1/does-not-exist` → 404 with `private, no-store` | R-14a |
| `GET /health` and `GET /v1x` → no `Cache-Control` header | R-14a |

### `dashboard/src/hostingConfig.test.ts` (written, passing: step 3)

| Test | Requirement |
|---|---|
| `rewrites` is exactly `[{ source: '/v1/**', run: { serviceId: 'topictrail-api', region: 'europe-west1' } }]` | R-1, R-13 |
| No rewrite has a `destination` (such as `/index.html`) or a `**` / `/**` source that would catch `/v1` | R-13 |
| The CSP string is exactly the BAC-27 value, and the `**` headers are CSP, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` | R-14 |

### Postgres 16 (step 4)

| Check | Requirement |
|---|---|
| Full server suite against a `postgres:16` container with `BAC28_TEST_DATABASE_URL` set, as CI runs it | R-7, Decision 4 |
| CI `server` and `compose-smoke` jobs green on `postgres:16` | R-7, Decision 4 |

### Static checks

| Check | Requirement |
|---|---|
| `shellcheck --shell=bash -x setup.sh deploy.sh lib.sh env` passes (a CI step in the `server` job; run locally with the `koalaman/shellcheck:stable` image): **passed 2026-11-17** | R-22, R-24 |
| Every gcloud flag the scripts use exists in this gcloud version (`--help` of each command; Cloud SDK 593.0.0): **passed 2026-11-17** after removing `--no-dry-run` | R-22 |
| R-3a, CI: `pip install --require-hashes -r requirements.lock` succeeds before the tests; the regenerated lock equals the committed one; `pip-audit` reports no known vulnerability (2026-11-29: none in the 85 locked packages nor in `requirements-nodeps.txt`, pip-audit 2.10.1) | R-3a |
| `gcloud meta list-files-for-upload server` lists only `app/`, `migrations/`, `scripts/`, `Dockerfile`, `logging.json`, `pyproject.toml`, `README.md`; no `.venv`, `tests`, `.keys`, `deploy`: **passed 2026-11-17** | R-3, R-20 |
| `server/deploy/env` holds only resource names and sizes; the database password is generated in `setup.sh`, never printed, and written only to Secret Manager (review) | R-8, R-20 |

## 3. Manual checks (deployed project; `gcloud` signed in with project access)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Run `setup.sh` twice | The second run creates nothing and exits 0 | R-22 |
| M2 | `gcloud run services describe`, `sql instances describe`, `tasks queues describe`, `kms keyrings describe`, `artifacts repositories describe`, `secrets describe` (replication) | Every location is the agreed EU region | R-1 |
| M3 | Clean Chrome profile: open `https://topictrail.web.app`, sign in with Google | Signed in; the item list loads through `/v1`; no CSP errors in the console; `curl -I` shows CSP, `nosniff`, referrer and permissions headers | R-4, R-13, R-14, R-19 |
| M4 | Load the production extension unpacked, sign in, watch a YouTube video past the threshold | The item appears in the deployed dashboard (BAC-34 flow) | R-5, R-13, R-18 |
| M5 | After M4, check the item's `content_chunks` (log line `embed-item DONE`, or a SQL count through Cloud SQL Studio) | Chunks exist for the item; the job ran through Cloud Tasks | R-11, R-12 |
| M6 | Query the database for the user's row | `kmsKeyName` points at the `topictrail-users` ring; a KMS key exists for the user | R-5 |
| M7 | Search the dashboard for a distinctive word (e.g. `zebrafinchtest`), capture a page titled with another distinctive word, then search Logs Explorer for both words over the last hour | No results. A request without a query string (`/health`) is still in the request log | R-15, R-16, R-17 |
| M8 | `curl -X POST https://<run-url>/internal/jobs/embed-item` with no token, then with a Firebase ID token | 401 both times | R-12 |
| M9 | After 20 min idle, time `GET /v1/me` through Hosting | Response under 20 s; record the cold-start time | R-6 |
| M10 | `curl -i https://topictrail.web.app/v1/does-not-exist` | JSON 404 from the API, not HTML; `Cache-Control: private, no-store` | R-13, R-14a |
| M11 | `gcloud projects get-iam-policy topictrail`, filtered to `topictrail-api` | Only the roles in R-4; no Editor or Owner. `kms keyrings create` as that account is denied | R-4 |
| M12 | Samuel, on his laptop, follows the README: deploys a trivial change, then rolls back | Both succeed without help; anything unclear is fixed in the guide | R-23 |
| M13 | Break a migration on a throwaway branch and run `deploy.sh` | The migrate job fails, and the service keeps the previous revision | R-9 |
| M14 | Billing → Budgets | The budget exists, filtered to `topictrail`, with 50/90/100 % thresholds | R-21 |
| M18 | After `setup.sh` has added `topictrailAuthDelete`: with a throwaway Google account, sign in to the dashboard, then `DELETE /v1/account` | `202`; the Firebase user is gone; the user's KMS key is scheduled for destruction; the user row is gone; the log shows `account deleted` and no `account deletion step … failed` line. Before the role is added, the log shows `step firebase failed` and the row stays marked | R-4 |
| M17 | Cloud Scheduler → `topictrail-sweep` → Force run | Logs show `job=sweep outcome=done` and the run status is success (no 401/403) | R-12a |
| M19 | Mark a test account for deletion with the KMS step made to fail (for example by removing `topictrailKeyUser` from `topictrail-api` for the test, then restoring it), then Cloud Scheduler → `topictrail-reconcile` → Force run | A new execution of the job `topictrail-reconcile` appears; its log shows `reconcile: 1 deletions finished, 0 failed`; the `users` row is gone. `gcloud run jobs get-iam-policy topictrail-reconcile` lists only `topictrail-tasks` as invoker | R-12b |
| M15 | `docker history` on the deployed image; Cloud Run service YAML | No password or `.env` values in layers or plain env vars; `DATABASE_URL` is a secret reference | R-8, R-20 |
| M16 | Firebase console → Authentication → Settings | Hosting domains in authorised domains; consent screen still Testing with two test users | R-19 |

## 4. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-17)
- [ ] Service redeployed from a `main` commit after #48 and #53 merge (Decision 6)
- [ ] All automated tests in section 2 written and passing
- [ ] Manual checks M1 to M17 and M19 run and recorded in `CHANGELOG.md`
- [ ] Deploy guide in `server/README.md` and `dashboard/README.md`; `extension/README.md` and `OVERVIEW.md` updated
- [ ] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
