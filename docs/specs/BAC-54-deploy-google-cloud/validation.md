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

### `server/tests/test_access_log.py`

| Test | Requirement |
|---|---|
| `GET /v1/items?q=secret+topic&limit=5` → one access line containing `GET /v1/items` and `200`; it contains no `secret`, `topic`, `limit` or `?` | R-15 |
| `POST /v1/sync/items` with a title in the body → the access line has path and status only; the title is absent | R-15 |
| A request with an `Authorization: Bearer abc` header → `abc` is absent from all log output | R-15 |
| `logging.json` loads with `logging.config.dictConfig` and routes access lines through the new formatter | R-15 |

### `server/tests/test_cors.py`

| Test | Requirement |
|---|---|
| `TOPICTRAIL_CORS_ORIGINS=https://topictrail.web.app`: `GET /v1/me` with `Origin: https://topictrail.web.app` → `Access-Control-Allow-Origin: https://topictrail.web.app`, no `Allow-Credentials` | R-13a |
| Same, with `Origin: https://evil.example` → no `Access-Control-Allow-Origin` | R-13a |
| Preflight `OPTIONS /v1/items` with an allowed origin and `Authorization` header → 200 with that header allowed | R-13a |
| `POST /internal/jobs/embed-item` with an allowed origin → no CORS headers | R-13a |
| Variable unset → no CORS headers for any origin; `TOPICTRAIL_CORS_ORIGINS=*` or `http://example.com` → start-up refused | R-13a |
| Any `/v1` response → `Cache-Control: private, no-store`; `/health` → not set | R-6a |

### Dashboard tests

| Test | Requirement |
|---|---|
| API client with `VITE_API_BASE_URL` unset → requests `/v1/items`; set to `https://api.example` → requests `https://api.example/v1/items` | R-13 |
| `firebase.json`: `connect-src` contains the Firebase Auth hosts and at most one `https://*.run.app` origin with no wildcard; the rest of the BAC-27 CSP is unchanged; no rewrites | R-14 |

### Static checks

| Check | Requirement |
|---|---|
| `shellcheck` passes on `server/deploy/*.sh` | R-22, R-24 |
| `server/deploy/env` contains no key named `*PASSWORD*`, `*SECRET*` or `*KEY` with a value (grep in CI) | R-20 |

## 3. Manual checks (deployed project; `gcloud` signed in with project access)

| # | Do this | Expected | Requirement |
|---|---|---|---|
| M1 | Run `setup.sh` twice | The second run creates nothing and exits 0 | R-22 |
| M2 | `gcloud run services describe`, `sql instances describe`, `tasks queues describe`, `kms keyrings describe`, `artifacts repositories describe`, `secrets describe` (replication) | Every location is the agreed EU region | R-1 |
| M3 | Clean Chrome profile: open `https://topictrail.web.app`, sign in with Google | Signed in; the item list loads from the Cloud Run URL; no CSP or CORS errors in the console; `curl -I` shows CSP, `nosniff`, referrer and permissions headers | R-4, R-13, R-13a, R-14, R-19 |
| M4 | Load the production extension unpacked, sign in, watch a YouTube video past the threshold | The item appears in the deployed dashboard (BAC-34 flow) | R-5, R-18 |
| M5 | After M4, check the item's `content_chunks` (log line `embed-item DONE`, or a SQL count through Cloud SQL Studio) | Chunks exist for the item; the job ran through Cloud Tasks | R-11, R-12 |
| M6 | Query the database for the user's row | `kmsKeyName` points at the `topictrail-users` ring; a KMS key exists for the user | R-5 |
| M7 | Search the dashboard for a distinctive word (e.g. `zebrafinchtest`), capture a page titled with another distinctive word, then search Logs Explorer for both words over the last hour | No results. A request without a query string (`/health`) is still in the request log | R-15, R-16, R-17 |
| M8 | `curl -X POST https://<run-url>/internal/jobs/embed-item` with no token, then with a Firebase ID token | 401 both times | R-12 |
| M9 | After 20 min idle, time `GET /v1/me` from the dashboard | Response under 20 s; record the cold-start time | R-6 |
| M10 | `curl -i -H "Origin: https://evil.example" <run-url>/v1/me`, then with `Origin: https://topictrail.web.app` | First: no `Access-Control-Allow-Origin`. Second: it echoes the dashboard origin. Both: 401 JSON with `Cache-Control: private, no-store` | R-6a, R-13a |
| M11 | `gcloud projects get-iam-policy` for both projects, filtered to `topictrail-api` | Only the roles in R-4; in `topictrail` only Firebase Authentication Viewer; no Editor or Owner. `kms keyrings create` as that account is denied | R-4 |
| M12 | Samuel, on his laptop, follows the README: deploys a trivial change, then rolls back | Both succeed without help; anything unclear is fixed in the guide | R-23 |
| M13 | Break a migration on a throwaway branch and run `deploy.sh` | The migrate job fails, and the service keeps the previous revision | R-9 |
| M14 | Billing → Budgets | The budget exists with 50/90/100 % thresholds and both of us as recipients | R-21 |
| M15 | `docker history` on the deployed image; Cloud Run service YAML | No password or `.env` values in layers or plain env vars; `DATABASE_URL` is a secret reference | R-8, R-20 |
| M16 | Firebase console → Authentication → Settings | Hosting domains in authorised domains; consent screen still Testing with two test users | R-19 |

## 4. Definition of done

- [x] Decisions in `requirement.md` confirmed (2026-11-17)
- [ ] Service redeployed from a `main` commit after #48 and #53 merge (Decision 6)
- [ ] All automated tests in section 2 written and passing
- [ ] Manual checks M1 to M16 run and recorded in `CHANGELOG.md`
- [ ] Deploy guide in `server/README.md` and `dashboard/README.md`; `extension/README.md` and `OVERVIEW.md` updated
- [ ] Feature and top-level `CHANGELOG.md` entries written
- [ ] CI green
