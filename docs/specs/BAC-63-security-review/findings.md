# BAC-63 – Security review before the evaluation: findings

The result of the review that `requirement.md` asks for, carried out as `plan.md` describes. It answers R-1 to R-11. R-12 (change logs, `OVERVIEW.md`) is done in the same pull request.

Nothing in this file is a secret, token, key, e-mail address, user ID or captured content. Cloud settings are recorded as settings and outcomes only.

## 1. What was reviewed (plan step 1)

| | |
|---|---|
| Date | 2026-11-28 |
| `main` | `140a9141f48307a14da3f965fececed3af6454b1` (merge of PR #87). The review branch is the spec branch (`origin/samuel/bac-63-security-review-spec`, PR #88) with `origin/main` merged in, so it differs from `main` only by this folder. |
| PR #69 (`GET /v1/export`) | head `331f9ce92c7dcf2e381fb7c1b3158ff57f76835f` (`origin/samuel/bac-44-data-export-code`) |
| Deployed system | Google Cloud project `topictrail`, Cloud Run service `topictrail-api` (3 revisions, the latest takes 100 % of traffic), Firebase Hosting `topictrail.web.app`. Read on the same day. |
| Method | Code reading; `npm ci`, `npm audit`, `npm ls`, `npm run build` in `extension/` and `dashboard/`; `pip install` of the server into a clean Python 3.12 environment, then `pip freeze` and `pip-audit` 2.10.1; read-only `gcloud` commands, plain unauthenticated `GET`, `HEAD` and `OPTIONS` requests to the public URLs, and counted (never printed) searches of the Cloud Run logs. Section 7 lists every cloud command. |
| Not done | No request that writes or deletes anything was sent to the deployed system. No Cloud Run, IAM, SQL, KMS, Secret Manager, Firebase or billing setting was changed. |

File references are relative to the repository root, at the commit above. References into PR #69 are marked `pr69:`. Line numbers are those of the commits named here.

## 2. Threat model (R-1, R-2)

One table per trust boundary, with the STRIDE threats that apply. A mitigation names the file, test or config line that provides it, or a finding (section 8). "Covered in 7" means the mitigation is deployed configuration, whose result is in section 7.

### 2.1 Web page and content script

| Threat | Mitigation / evidence | Finding |
|---|---|---|
| S: a page script pretends to be the content script and messages the background | The manifest has no `externally_connectable` (built `manifest.json`), so a page cannot call `runtime.sendMessage` on the extension. The background drops any sender whose `sender.id` is not the extension's own (`extension/entrypoints/background.ts:128`). | – |
| T: the page controls the DOM, so it controls the title, description and URL the content script reads | Accepted by design: the captured content is the page. The background checks that an article's URL has the sender tab's origin (`extension/lib/captureHandler.ts:104,208,260`; `senderOrigin` is set at `background.ts:133`). The server normalises and length-limits every field (`server/app/api/schemas.py:63-90`). A forged title only changes the forger's own archive. | – |
| I: the content script leaks data into the page | The content scripts add `popstate` and `hashchange` listeners to `window` and nothing else (`extension/entrypoints/article.content.ts:48-49`, `extension/lib/youtube/page.ts:129`). No `postMessage` and no DOM injection (search of `extension/entrypoints` and `extension/lib`). | – |
| D: a page floods the content script | Messages are sent only by our script on its own engagement events. The cost stays in the user's own browser. | – |
| E: page code runs inside the extension | No `eval`, `new Function` or remote script in the build (5.2). The default MV3 CSP applies (5.3). | – |
| R | Not applicable: there is no user action to deny at this boundary. | – |

### 2.2 Content script and extension background

| Threat | Mitigation / evidence | Finding |
|---|---|---|
| S: a tab sends a message other than a capture message (for example `sign-in`) | Tab senders may send capture messages only (`background.ts:131-132`; `isCaptureRequest`, `captureHandler.ts:77-80`). | – |
| S: a video message from a non-YouTube tab, or an article message from YouTube | `isYouTubeSender` and `isArticleSender` (`captureHandler.ts:57-66`). | – |
| I: capture from an incognito tab | The manifest sets `"incognito": "not_allowed"` (built manifest), and the background refuses incognito senders anyway (`captureHandler.ts:46-48`). | – |
| T: a capture lands in another account, or after an account switch | A capture carries `uid` and `epoch` from the check step and is refused as stale if they changed (`captureHandler.ts:13-14,104,113`). Queues are stored per account (`extension/lib/extensionStorage.ts:40-44`). | – |
| I: queued items on the device | Captured items wait in `chrome.storage.local`, which Chrome does not encrypt. Anyone with access to the signed-in Chrome profile can read them. Accepted: the device is inside the user's own trust boundary; NFR-1 concerns the server side. | – |
| R, D, E | Not applicable: one user per browser profile, and capture is cheap. | – |

### 2.3 Extension and API

| Threat | Mitigation / evidence | Finding |
|---|---|---|
| S: a caller pretends to be a user | Every `/v1` route depends on `current_user` or `current_user_for_deletion` (`server/app/accounts.py:126-142`), which verifies the Firebase ID token with `check_revoked=True` (`server/app/auth.py:88-90`). Live: no token, and a junk token, both give 401 (7.8). | – |
| S: someone outside the team gets an account | Nothing in the code limits who may create one (`accounts.py:60-69`). The restriction would have to be deployed configuration, and Google sign-in is open (7.6). | S-5 |
| T / I in transit | The API URL must be `https`, with `http` only for localhost in a development build (`extension/lib/config.ts:26-28`). The token travels in the `Authorization` header. | – |
| I: another site reads API responses in the browser | The API has no CORS middleware, so browsers block cross-origin reads. Live: a preflight from an unrelated origin gets 405 with no `access-control-*` header (7.8). The extension reaches the API through its host permission. Bearer tokens are not cookies, so CSRF does not apply. | – |
| D / cost: one caller sends many uploads or searches | A 5 MB body limit (`server/app/problems.py:23,160,189-234`) and per-field limits (section 4). No per-user rate limit. Outer limit: at most 2 instances × 20 concurrent requests (7.1). | S-4 |
| R: a user denies an upload or delete | There is no audit log of user actions. The access log keeps method, path and status only (`server/app/access_log.py:35`). Accepted for a two-person prototype. | – |
| E: a user changes the user ID | The user ID comes only from the token. No route takes a user ID as a parameter (section 4). | – |

### 2.4 Dashboard, Firebase Hosting rewrite and API

| Threat | Mitigation / evidence | Finding |
|---|---|---|
| S | Same token check as 2.3. The dashboard calls only the same-origin `/v1/...` (`dashboard/src/api.ts:32-37`). | – |
| I: the CDN caches one user's response | `Cache-Control: private, no-store` on every `/v1` response (`server/app/no_store.py`; tests `server/tests/test_no_store.py`). Live: present on a 401 from `topictrail.web.app/v1/me` (7.8). The export sets it too (`pr69:server/app/api/privacy_routes.py:74`). | – |
| I: search text in logs | Search text travels in `?q=` (`dashboard/src/search.ts:21`). The uvicorn access log drops the query string (`access_log.py:35`; `server/tests/test_access_log.py:74`). Cloud Run request-log entries with a `?` are excluded: the exclusion `run-requests-with-query` is enabled (7.7). Firebase Hosting writes no request log that this review could read (not checked). In 30 days of Cloud Run logs, no entry had a query string. No search request appears in them either, so the exclusion has not been exercised by real search traffic. | – (BAC-55 M7 stays open) |
| T / E: script injection in the dashboard | CSP and other headers in `dashboard/firebase.json`, served as configured (6.1). No HTML injection (6.2). | – |
| D | As 2.3. | S-4 |

### 2.5 Firebase Authentication

| Threat | Mitigation / evidence | Finding |
|---|---|---|
| S: forged, expired or revoked token | The Admin SDK checks signature, expiry, issuer and audience against `FIREBASE_PROJECT_ID`, and revocation (`auth.py:73-98`). Allowed clock skew is 10 s (`auth.py:70`). | – |
| S: an account is matched by e-mail | Accounts are found by `(issuer, uid)` only (`server/app/repo/users.py:64-70`). A new account needs a verified e-mail (`accounts.py:60-61`). E-mail is never used to match. | – |
| E: anyone with a Google account signs up | Google is the only enabled provider, and sign-up is not restricted in the project settings (7.6). Whether the OAuth consent screen is still in Testing mode with two test users (BAC-54 R-19) could not be read with `gcloud`. | S-5 |
| I: tokens at rest in the clients | Kept by the Firebase SDK, in IndexedDB in the dashboard origin and in the extension origin (`extension/lib/firebaseBackend.ts:5,20`; `@firebase/auth` web-extension `getAuth`). Not in `chrome.storage.local`. | S-14 |
| R: deleting a user must really delete the Firebase user | `DELETE /v1/account` deletes the Firebase user first (`server/app/firebase_accounts.py:23-32`, `privacy_service.py:155-160`). The deployed API account lacks the permission, so this step is refused. The reconciler that would retry is not scheduled. | **S-1**, S-2 |
| D | Covered by Google (shared responsibility). | – |

### 2.6 API and Cloud SQL

| Threat | Mitigation / evidence | Finding |
|---|---|---|
| I / E: a query returns another user's rows | Every statement on user data filters by the token's `user_id` (section 4, column b). There is no row-level security, so this rests on the code alone; the table is covered by tests such as `server/tests/test_sync_pg.py`, `test_browse_pg.py` and `test_delete_pg.py`. | – |
| T: SQL injection | All values are bound parameters. The dynamic SQL joins fixed fragments only: `repo/items.py:242-259`, `repo/chunks.py:103-123`, `repo/users.py:155-166` (column names come from a fixed list). | – |
| I: a database read or backup exposes content | URL, title, description, chunk text and both embeddings are AES-256-GCM ciphertexts bound to `(user, table, row, field)` (`server/app/crypto/cipher.py:14-19`; `services/sync_service.py:98-112`; `jobs/embed_item.py:183-194`). Backups hold the same ciphertexts. | – |
| I: the database password, or a connection in clear text | The URL is in Secret Manager and mounted as a secret reference (7.1, 7.5). The instance has a public IP with no authorised networks, so only the Cloud SQL connector reaches it. The instance still accepts connections without TLS (`sslMode ALLOW_UNENCRYPTED_AND_ENCRYPTED`). | S-11 |
| I: deleted items survive in backups | 7 daily backups, no point-in-time recovery (7.4). Already stated for the notice in BAC-74. | – |
| D: pool exhaustion | Pool `max_size=10` per instance (`server/app/db.py:23`), at most 2 instances. | – |
| R | Not applicable. | – |

### 2.7 API and Cloud KMS

| Threat | Mitigation / evidence | Finding |
|---|---|---|
| T / E: a `kmsKeyName` from the database points at a key outside our ring | `check_user_key_name` runs before every KMS call (`server/app/crypto/gcp_kms.py:80-97,176,200,226`). | – |
| T: one user's wrapped key is swapped onto another user's row | The keysets are wrapped with associated data that holds the user ID (`server/app/crypto/keyring.py:59-60`), so a swapped key fails to unwrap. | – |
| E: the API account does more than it needs | The custom role `topictrailKeyUser` has exactly the five permissions BAC-47 lists, and is bound on the key ring only (7.3, 7.5). Destroy is needed for account deletion. | – |
| I: key names or KMS errors in logs | KMS failures log method and error type only (`gcp_kms.py:286-289`). Account creation logs the full key resource name when it fails (`accounts.py:44,105`). | S-15 |
| R: key destruction at deletion | Keys have a 24 h scheduled destruction, set on all keys (7.5). A key is destroyed only after the Firebase step (`privacy_service.py:155-163`), which is refused today. | **S-1** |
| D: KMS outage | 503 `UNAVAILABLE`, never treated as a deleted account (`problems.py:151-155`). | – |

### 2.8 Cloud Tasks, Cloud Scheduler and the internal job routes

| Threat | Mitigation / evidence | Finding |
|---|---|---|
| S: anyone calls `/internal/jobs/*` on the public Cloud Run URL | A Google-signed OIDC token is required, with issuer, audience, the tasks account's e-mail and `email_verified` all checked (`server/app/jobs/oidc.py:33-52`, `jobs/routes.py:26-41`). Tests: `server/tests/test_jobs_oidc.py:55,60,199,205`. Live: both routes answer 405 to a `GET`, so they are mounted, and the request log shows 401 for the calls without a valid token (7.8, 7.7). | – |
| S: the routes exist where no OIDC settings are configured | Mounted only when `TOPICTRAIL_JOB_QUEUE=cloudtasks` (`server/app/main.py:31-32`). Test: `test_routes_do_not_exist_in_local_mode` (`test_jobs_oidc.py:181`). `cloudtasks` without the settings stops start-up (`jobs/cloud_tasks.py:45-51`, `runtime.py:59-60`). | – |
| T: a task body names another user's item | The only valid caller is the tasks account. The job writes only that user's own chunks, with every query scoped by `user_id` and the item ID (`embed_item.py:117-155`). Nothing is returned. | – |
| E: other principals can mint tokens as the tasks account | The IAM policy of the tasks account lists only the API account (act as, to attach it to tasks) and one human (7.3). The API account cannot mint ID tokens. No user-managed keys exist for the tasks account. | – |
| I: IDs or text in job logs | Only job name, outcome, a fixed reason, counts and duration (`embed_item.py:99-104`, `sweep.py:55-57`). | – |
| D: the sweep or retries flood the service | Sweep `LIMIT 500` (`sweep.py:19`), hourly. The queue allows at most 5 attempts with back-off (7.2). | – |

### 2.9 API and the planned Hugging Face endpoint (design only; BAC-58)

Based on `docs/proposals/hf-endpoint-region/` (`README.md`, `REVIEW.md`) and `docs/specs/BAC-17-summarization-design/requirement.md`. The endpoint does not exist, so the gaps become requirements for BAC-58 (Decision 5).

| Threat | In the design | Gap, as a requirement for BAC-58 | Finding |
|---|---|---|---|
| S: someone else calls our endpoint | Protected mode with an access token read only by the server (BAC-17 R-15) | Use a fine-grained token that is valid for this endpoint only | S-17 |
| I: captured text outside the EU, or with no processor terms | Region AWS `eu-west-1` agreed (`REVIEW.md`, item 2). No DPA for the prototype: summaries run only for the team's own accounts, behind a switch that is off by default and an allow-list (BAC-17 R-18) | The notice and the report must state the processor as it is. Keep the allow-list until a DPA exists | – |
| I: payloads in logs | The server logs no prompt, output or text (BAC-17 R-17). Hugging Face states it stores no payloads and keeps logs for 30 days | Add a test that logs from a failing endpoint call hold status and timing only | S-17 |
| I: a private endpoint | Not possible without AWS PrivateLink | Accept protected mode and say so in the report | – |
| T: prompt injection from captured pages changes a summary | Escaping, captured text only in the user message, server-side output checks (BAC-17 R-5, R-6, R-12, R-16) | Render summaries as text only in the dashboard (it already renders React text) | – |
| D / cost: one user queues many summaries | `openapi.yaml` defines a `429` response, but no requirement says how it is enforced | A per-user limit on summary `POST` and `expand` | S-17, S-4 |

## 3. Dependency audit (R-3)

Run on 2026-11-28 against `main` `140a914`, after `npm ci`: `npm audit --json` and `npm audit --omit=dev --json` in `extension/` and `dashboard/`, then `npm ls`, `npm run build`, and a search of each build. The npm audit data is the registry's data of that day.

### 3.1 Extension (`extension/`)

`npm audit`: 4 high, 8 moderate, 0 critical. `npm audit --omit=dev`: 4 high.

| Package (path) | Advisory | Severity | Shipped? | Bundle check | Outcome |
|---|---|---|---|---|---|
| `@grpc/grpc-js@1.9.16` (`firebase@12.19.0` → `@firebase/firestore@4.17.2`; counted with it: `@firebase/firestore`, `@firebase/firestore-compat`, `firebase`) | GHSA-m9gg-hp2v-232j, GHSA-f596-whhp-79r4 | high | Dependency of a shipped package | **Not in the build.** `grep -c grpc` over `.output/` gives 0. The only `firestore` text is the name `@firebase/firestore` in the SDK's component-name list in `background.js`. The extension imports only `firebase/app` and `firebase/auth/web-extension`. | **Accepted** (S-8). The only fix npm offers is a major downgrade of `firebase` to 9.14.0. |
| `node-forge@1.4.2` (`web-ext` → `@devicefarmer/adbkit`) | GHSA-6889-vf6x-f3g5, GHSA-w4xr-hqv8-ch44, GHSA-6cv4-p8m7-4r25, GHSA-j8rw-jp99-435v | moderate | Development only (`web-ext` dev runner) | No `forge` text in `.output/` | **Upgraded** to 1.4.4 by the non-breaking `npm audit fix`, PR #96 (S-9) |
| `minimatch` (under `typescript-eslint`), `@typescript-eslint/*` (5 packages), `typescript-eslint` | GHSA-g3hv-75wg-m249 | moderate | Development only (linter) | – | **Upgraded** (`typescript-eslint` 8.72.1 → 8.74.0, `minimatch` 10.2.6 → 11.0.9), PR #96 (S-9) |

### 3.2 Dashboard (`dashboard/`)

`npm audit`: 4 high, 7 moderate, 0 critical. `npm audit --omit=dev`: 4 high.

| Package (path) | Advisory | Severity | Shipped? | Bundle check | Outcome |
|---|---|---|---|---|---|
| `@grpc/grpc-js@1.9.16` (same chain as 3.1) | GHSA-m9gg-hp2v-232j, GHSA-f596-whhp-79r4 | high | Dependency of a shipped package | **Not in the build.** `grep -c grpc` over `dist/` gives 0. `firestore` appears only as the component name in `dist/assets/index-DX8aSwm7.js`. The dashboard imports `firebase/app` and `firebase/auth`. | **Accepted** (S-8) |
| `minimatch` via `typescript-eslint` and its packages | GHSA-g3hv-75wg-m249 | moderate | Development only | – | **Upgraded**, PR #96 (S-9) |

**PR #96** contains only `package-lock.json` changes in both projects (16 lock entries each, all marked as development dependencies, found by comparing the lock files before and after). After it, `npm audit --omit=dev` gives the same four high findings as before, `npm audit` gives only those four, and `lint`, `compile` (extension), `test` and `build` pass in both projects.

### 3.3 Server (`server/`)

- Resolved on 2026-11-28 with `pip install` of `server/` (`pyproject.toml` ranges, no lock file, as the Dockerfile does) into a clean Python 3.12 environment, then `pip freeze` and `pip-audit 2.10.1 -r <freeze> --no-deps --disable-pip`: **no known vulnerabilities found** in the 71 packages.
- Resolved versions, runtime dependencies only (no `dev` extra): absl-py 2.5.1, annotated-doc 0.0.7, annotated-types 0.8.0, anyio 4.16.0, bazel_runfiles 2.5.1, CacheControl 0.15.0, certifi 2026.11.20, cffi 2.1.1, charset-normalizer 3.5.3, click 8.5.1, cryptography 50.0.2, fastapi 0.165.0, filelock 4.3.2, firebase_admin 7.8.0, flatbuffers 25.12.19, fsspec 2026.9.0, google-api-core 2.44.0, google-auth 2.63.1, google-cloud-core 2.8.0, google-cloud-firestore 2.34.1, google-cloud-kms 3.19.0, google-cloud-storage 3.17.2, google-crc32c 1.9.0, google-resumable-media 2.11.0, googleapis-common-protos 1.76.0, grpc-google-iam-v1 0.14.6, grpcio 1.85.4, grpcio-status 1.85.4, h11 0.16.0, h2 4.4.1, hf-xet 1.8.0, hpack 4.2.0, httpcore 1.0.9, httpcore2 2.16.2, httptools 0.9.0, httpx 0.28.1, httpx2 2.16.2, huggingface_hub 2.5.0, hyperframe 6.1.0, idna 3.20, msgpack 1.2.4, numpy 2.5.5, onnxruntime 1.32.0, opentelemetry-api 1.45.2, packaging 26.4, proto-plus 1.29.0, protobuf 7.36.2, psycopg 3.3.9, psycopg-binary 3.3.9, psycopg-pool 3.3.3, pyasn1 0.6.5, pyasn1_modules 0.4.2, pycparser 3.12, pydantic 2.14.4, pydantic_core 2.50.5, PyJWT 2.15.1, python-dotenv 1.2.4, PyYAML 6.0.4, requests 2.34.2, starlette 1.10.0, tink 1.16.1, tokenizers 0.23.3, tqdm 4.70.1, truststore 0.10.5, typing-inspection 0.4.5, typing_extensions 4.16.0, urllib3 2.8.0, uvicorn 0.54.0, uvloop 0.23.0, watchfiles 1.3.0, websockets 17.4.
- Nothing pins these (S-7). They are what `pip` resolves today on macOS (arm64), not a `pip freeze` of the deployed image, which would resolve at its own build time on Linux. Comparing the two needs the image.
- The development dependency `httpx2` is published by the `pydantic` organisation (PyPI project page links `github.com/pydantic/httpx2`). It is not installed in the image.

## 4. Endpoint check (R-4, R-5)

The routes come from `server/app/main.py:24-38` and the three routers (`api/routes.py`, `api/browse_routes.py`, `api/privacy_routes.py`), plus the internal job router (`jobs/routes.py`) and PR #69's export. The columns:

- **(a) Authentication:** the dependency that verifies the caller.
- **(b) User scope:** where the user ID comes from, and the SQL filter on user data.
- **(c) Errors and logs:** what error bodies and log lines carry.
- **(d) Input limits:** body, page and query limits.
- **(e) Cost and abuse:** what limits the caller.

Facts behind the table:

- **(a)** `User = Depends(current_user)` (`server/app/api/routes.py:25`, `browse_routes.py:28`, `privacy_routes.py:21`) verifies the token through `require_firebase_identity` (`auth.py:101-145`).
- **(b)** The user row is found by `(issuer, uid)` from the verified token (`users.py:64-70`). Every repo call gets `user.id`. An account marked for deletion is refused (`accounts.py:57-58`, `users.py:139-143`). Every SQL statement in `server/app/repo/*.py` that touches user data has `user_id = %s` (or `id = %s` on `users` with the token's ID); the statements were read one by one, including `bins_for_search`, whose join also matches `i.user_id = c.user_id`. The one cross-user statement is the sweep, which reads IDs only (`jobs/sweep.py:22-42`).
- **(c)** Validation errors carry the location and pydantic's rule message, never the input (`problems.py:105-131`). Our validators use fixed text (`schemas.py`, `sync/urls.py`). Unexpected errors give a bare 500 and log type and path only (`problems.py:163-186`). Every `log.*` call in `server/app` was read: none formats a URL, title, description, chunk text or query. Some log user IDs, item IDs and the KMS key name (S-15), which are not captured content. One exception to "never the input": pydantic's UUID parse message names the offending character, which affects only UUID path and body fields.
- **(d)** Every request body is capped at 5 MB before parsing (`problems.py:23,189-234`). Unknown fields are refused (`schemas.py:35-37`).
- **(e)** No route has a per-user rate limit (S-4). The outer limits are the deployed `max-instances` 2, `concurrency` 20, 2 GiB memory and a 300 s timeout (7.1).

| # | Route | (a) Authentication | (b) User scope | (c) Errors and logs | (d) Input limits | (e) Cost and abuse |
|---|---|---|---|---|---|---|
| 1 | `GET /health` | None: static `{"status":"ok"}` (`main.py:34-36`) | No user data | Fixed body | No input | Trivial |
| 2 | `GET /docs`, `/docs/oauth2-redirect`, `/redoc`, `/openapi.json` (FastAPI defaults: `FastAPI(...)` at `main.py:25` sets no `docs_url`, `redoc_url` or `openapi_url`) | None | No user data. The internal routes are hidden (`jobs/routes.py:18`; test `test_jobs_oidc.py:231`). | – | – | Live: 200 on the Cloud Run URL for `/docs`, `/redoc` and `/openapi.json`; 404 through Hosting, which rewrites only `/v1/**` (`dashboard/firebase.json:5-7`). (S-10) |
| 3 | `GET /v1/me` | `current_user` | Only the token's own row (`routes.py:59-64`) | Fixed | No input | Cheap |
| 4 | `DELETE /v1/account` | `current_user_for_deletion` (`routes.py:67-76`, `accounts.py:135-142`) | `mark_for_deletion`, `claim_marked`, `delete_user`: all `WHERE id = %s` or `user_id = %s` with the token's ID (`users.py:193-251`). The Firebase deletion uses the stored `oauth_subject`. | Logs step name, user UUID and error type (`privacy_service.py:178-182`). No content. | No body | One Firebase and one KMS call. Retried deletes are idempotent (`privacy_service.py:155-160`). **The Firebase call is refused in production (S-1); the retrying reconciler is not scheduled (S-2).** |
| 5 | `GET /v1/settings` | `current_user` | `user_settings WHERE user_id = %s` (`users.py:115-120`) | Fixed | No input | Cheap |
| 6 | `PATCH /v1/settings` | `current_user` | `lock_settings` and `update_settings ... WHERE user_id = %s`, columns from a fixed list (`users.py:123-167`) | Fixed messages. `excludedSites[i] is not a host name` gives the index, not the value (`schemas.py:111`). | `excludedSites` at most 500 × 253 characters; threshold 0–1; continuation 0–3600 s (`schemas.py:96-101`) | Cheap |
| 7 | `GET /v1/consent` | `current_user` | `consent_records WHERE user_id = %s AND revoked_at IS NULL` (`repo/consent.py:22-27`) | Fixed | No input | Cheap |
| 8 | `POST /v1/consent` | `current_user` | `lock_settings`, `revoke_active`, `insert`: all with the token's `user_id` (`privacy_service.py:44-53`, `consent.py:30-45`) | Fixed | `consentVersion` printable ASCII, 1–50; `allowedTypes` 1–2 unique enum values (`schemas.py:29,123-132`) | Cheap |
| 9 | `DELETE /v1/consent` | `current_user` | As 8, plus `pause_and_raise_generation WHERE user_id = %s` (`users.py:170-179`) | Fixed | No input | Cheap |
| 10 | `POST /v1/sync/items` | `current_user` | `lock_settings`, `existing_receipts`, `find_by_url_hash`, `insert_item`, `merge_capture`, `insert_events`, `insert_receipt`: all with the token's `user_id` (`sync_service.py:37-124`, `repo/items.py:39-159`) | Fixed reasons. The URL validator's messages are fixed (`sync/urls.py:47-57`). An enqueue failure logs the error type only (`routes.py:120-126`). | 5 MB body; 1–100 items; URL ≤ 2048, title ≤ 1000, description ≤ 5000; 1–50 events per item (`schemas.py:63-90`) | One KMS unwrap per request and one embed task per new item. No per-user limit (S-4). |
| 11 | `GET /v1/items` (list, or search with `q`) | `current_user` | List: `list_page`, `WHERE user_id = %(user)s` (`items.py:242-259`). Search: `bins_for_search` (`c.user_id = %(user)s`), `embeddings_for`, `texts_for`, `find_by_ids`, all `WHERE user_id = %s` (`repo/chunks.py:91-145`, `items.py:273-283`). The cursor holds no user ID (`browse_cursor.py:1-5`). | Fixed messages (`browse_routes.py:111-122`). A decrypt failure logs the item ID or field name; a model error logs its type (`search_service.py:103,195-209`). `q` is kept out of logs by `access_log.py:35` and the log exclusion (7.7). | `q` 1–500 characters; `limit` 1–100; `cursor` ≤ 200 characters; search offset ≤ 10 000; results capped at 100 (`browse_routes.py:100-108`, `browse_cursor.py:16,48`, `search_service.py:109`) | A semantic search reads the 1-bit embedding of every current chunk of the user, then runs one model inference (`search_service.py:224-243`), so its cost grows with the archive. No per-user limit (S-4). |
| 12 | `GET /v1/items/{itemId}` | `current_user` | `find_one ... WHERE user_id = %s AND id = %s`; 404 before any key is opened (`items.py:264-270`, `search_service.py:80-87`) | 404 `NOT_FOUND`, no detail | UUID path parameter | Cheap |
| 13 | `DELETE /v1/items/{itemId}` | `current_user` | `delete_by_ids WHERE user_id = %s AND id = ANY(%s)`; another user's ID gives a 404 (`privacy_service.py:87-99`, `items.py:162-171`) | Fixed `No such item` | UUID path parameter | Cheap. Never opens the key. |
| 14 | `POST /v1/items/delete` | `current_user` | `delete_by_ids`, `delete_by_range`, `delete_all`: all `WHERE user_id = %s` (`items.py:162-192`) | Fixed | `ids` 1–500 unique; exactly one shape (`schemas.py:135-168`) | Cheap. Never opens the key. |
| 15 | `GET /v1/export` (PR #69) | `current_user` through `_export_user` (`pr69:server/app/api/privacy_routes.py:37-44,61-66`) | No parameter selects the user. In one read-only snapshot: `get_profile WHERE id = %s`, `get_settings`, `consent.all_records`, `items.all_items`, `items.all_events`, all `WHERE user_id = %s` (`pr69:server/app/services/privacy_service.py:139-190`; `pr69:server/app/repo/items.py:229-262`; `pr69:server/app/repo/users.py:202-206`; `pr69:server/app/repo/consent.py:48-52`) | A decrypt failure logs the item ID only, then a bare 500 (`pr69:.../privacy_service.py:181`). Success logs counts, bytes and ms. `Cache-Control: private, no-store` (`pr69:.../privacy_routes.py:74`). Live: not deployed yet (404 on the Cloud Run URL). | No input. The output has no size cap: the whole document is built in memory before the first byte is sent. | One KMS unwrap. Memory grows with the archive. No per-user limit (S-4, S-6). |
| 16 | `POST /internal/jobs/embed-item` | OIDC: `require_cloud_tasks` → `oidc.check` (`jobs/routes.py:26-41,54-57`; `jobs/oidc.py:33-52`) | The user ID comes from the task body. Only the tasks account can send it, and the API creates it from the upload's own user (`routes.py:120-123`, `cloud_tasks.py:74-75`). Every query uses that `user_id` and the item ID (`embed_item.py:117-155`). | 401 and 403 with fixed text. Job logs carry no IDs or text (`embed_item.py:12-13,99-104`). | Body: exactly `userId` and `contentItemId`, unknown fields refused (`jobs/routes.py:44-48`); 5 MB cap | At most 5 attempts per task (7.2). Every call with an invalid token costs one outbound fetch of Google's public keys, bounded by the instance limits. |
| 17 | `POST /internal/jobs/sweep-embeddings` | OIDC as 16. Scheduler uses the same account and audience (7.2). | Cross-user by design: reads only `(user_id, item_id)` and queues them (`sweep.py:22-42`) | Counts only (`sweep.py:57`) | No body | `LIMIT 500` per run, hourly. Live: the request log shows 261 successful runs in 30 days. |

### R-5: internal job routes

- **OIDC check, confirmed in code:**
  - `google_signature` verifies signature and expiry (`oidc.py:24-30`).
  - `check` then requires a Google issuer (`oidc.py:47`), `aud` equal to the configured audience (49), and `email` equal to the tasks account with `email_verified is True` (51).
  - Failures give 401 or 403 with fixed text (`jobs/routes.py:38-41`).
  - The audience defaults to `TOPICTRAIL_WORKER_URL`, which must be `https://` (`cloud_tasks.py:49-52`).
- **Tests:** `test_check_refuses` and `test_check_accepts_our_tasks_account` (`test_jobs_oidc.py:55,60`); `test_callers_other_than_cloud_tasks_are_refused` (199); `test_invalid_token_is_401` (205); `test_bad_body_is_422_without_echo` (219).
- **Conditional mounting, confirmed:** `main.py:31-32` and `test_routes_do_not_exist_in_local_mode` (`test_jobs_oidc.py:181`). The deployed service has `TOPICTRAIL_JOB_QUEUE` set, and the routes answer 405 to a `GET`, so they are mounted there (7.1, 7.8).
- **Who else can mint tokens as the tasks account:** no one beyond one human with act-as rights and the API account's act-as (7.3). The tasks account has no project-level role and no user-managed key.

## 5. Extension (R-6)

The production build was made with `npm run build` (`wxt build`, then `scripts/check-production-build.mjs`, which reported no test-token code). There is no `.env` in the review checkout, so that build had no `WXT_API_BASE_URL`. A second build with `WXT_API_BASE_URL=https://api.example.test` was used to read the host permission.

### 5.1 Permissions in the built `.output/chrome-mv3/manifest.json`

| Entry | Value | What Chrome's install dialog says | Matches the spec? |
|---|---|---|---|
| `permissions` | `storage`, `identity`, `alarms` | None of the three shows a warning (`identity` without `identity.email` does not) | Yes, BAC-32 R-21 |
| `host_permissions` | Only the API origin: `["https://api.example.test/*"]` when the variable is set, absent when it is not (`extension/wxt.config.ts:5-12,29,36`) | Covered by the content-script warning below | Yes, BAC-32 R-21 |
| `content_scripts[0]` | `article.js` on `http://*/*` and `https://*/*`, excluding `*://*.youtube.com/*`; `all_frames: false`; `document_idle` | "Read and change all your data on all websites" | Yes, BAC-49 (the expected install warning) |
| `content_scripts[1]` | `youtube.js` on `https://www.youtube.com/*` | Covered by the warning above | Yes, BAC-8 |
| `incognito` | `not_allowed` | Incognito cannot be enabled | Yes, BAC-49 R-5 |
| `externally_connectable`, `web_accessible_resources`, `content_security_policy` | Absent | – | Pages cannot message the extension or load its files; the default MV3 CSP applies |

An out-of-date comment in `extension/wxt.config.ts:33` still says "No tabs, no content scripts" (S-16).

### 5.2 Remote code

- No `eval(`, `new Function` or `Function(` in `.output/` (search of every built file).
- No `<script src="http…">`, and no `import(` or `importScripts(` of an `http(s)` URL.
- The `http(s)://` strings in `background.js` are the API origin, `https://www.youtube.com/watch` (URL pattern), `https://accounts.google.com/o/oauth2/v2/auth` (the sign-in URL opened with `launchWebAuthFlow`), `http://localhost`, and two documentation links. None is loaded as a script. The `createElement('script')` calls are inside React DOM, not our code.

### 5.3 CSP

The manifest has no `content_security_policy` key, so Chrome's MV3 default applies and nothing loosens it.

### 5.4 Messages

- The sender's `id` must be our extension's ID (`background.ts:128`).
- Tab senders may send capture messages only, from the matching origin type (`background.ts:131-132`, `captureHandler.ts:57-75`).
- Incognito tabs are refused (`captureHandler.ts:46-48`).
- Non-tab senders (popup, privacy page) reach `handle()` (`background.ts:138`). Only the extension's own pages can be non-tab senders, because the manifest has no `externally_connectable`.

### 5.5 Storage

- Queues, settings, consent and sync state are kept per account under `local:acct:<uid>:…` (`extensionStorage.ts:28-44`) and removed per account on sign-out (`extensionStorage.ts:372`).
- The Firebase session (refresh token) is **not** in `chrome.storage.local`. `getAuth` from `firebase/auth/web-extension` uses `indexedDBLocalPersistence` (`node_modules/@firebase/auth/dist/web-extension-esm/index.js:38-40`; called at `extension/lib/firebaseBackend.ts:20`), so it lives in the extension origin's IndexedDB. Only the extension can read it. This does not match R-6's wording (S-14).

## 6. Dashboard (R-7)

### 6.1 Headers, served and as configured

`curl -sI https://topictrail.web.app/` on 2026-11-28. Each of the four configured headers in `dashboard/firebase.json:8-17` is served with a value identical to the configured one (compared as strings):

- `Content-Security-Policy`: `default-src 'none'`; `script-src 'self' https://apis.google.com`; `style-src 'self'`; `img-src 'self' data:`; `font-src 'self'`; `connect-src 'self'` plus the Identity Toolkit, Secure Token and `www.googleapis.com` endpoints; `frame-src https://*.firebaseapp.com https://accounts.google.com`; `frame-ancestors 'none'`; `object-src 'none'`; `base-uri 'self'`; `form-action 'self'`; `upgrade-insecure-requests`.
- `X-Content-Type-Options: nosniff`.
- `Referrer-Policy: strict-origin-when-cross-origin`.
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`.
- Also served by Hosting: `Strict-Transport-Security: max-age=31556926; includeSubDomains; preload`.

`dashboard/src/hostingConfig.test.ts` pins the rewrite and the headers. The build loads no remote script except Google's sign-in helper on `https://apis.google.com`, which the CSP allows. The reCAPTCHA URLs in the bundle belong to Firebase Auth flows the dashboard does not use (`signInWithPopup` with Google only, `dashboard/src/firebase.ts`); the CSP would block them.

### 6.2 Injection

- No `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval(` or `new Function` in `dashboard/src` or in `dist/`.
- Item titles, URLs and snippets are rendered as React text.

### 6.3 Links

The only link to captured content is `<a href={item.sourceUrl} target="_blank" rel="noreferrer">`, rendered only when `isWebUrl` accepts `http:` or `https:` (`dashboard/src/App.tsx:298,331-338`). A `javascript:` or `data:` URL is never linked.

### 6.4 Storage and URL

- No `localStorage`, `sessionStorage`, `indexedDB` or `document.cookie` in `dashboard/src` outside a test that checks they stay empty (`App.test.tsx:373-375`). No `history` or `location` writes either.
- The token is held by the Firebase SDK only and sent per request (`api.ts:32`).
- Search text goes only into the `fetch` query string (`search.ts:21`), never into the page URL. This matches BAC-60 R-8.

## 7. Deployed configuration (R-8)

Read-only. The account was the project member's own `gcloud` login. Output was filtered by small scripts that print settings only. Member e-mail addresses, the billing account ID, environment variable values and all log lines stayed out of this file and out of the repository.

### 7.1 Cloud Run

Commands: `gcloud run services describe topictrail-api --region=europe-west1`, `gcloud run services get-iam-policy topictrail-api`, `gcloud run revisions list --service=topictrail-api`, `gcloud run services list` (this region and all regions).

| Item | Outcome |
|---|---|
| Services | Only `topictrail-api`, in `europe-west1` |
| Ingress | `all` (public) |
| `--allow-unauthenticated` | `roles/run.invoker` is held by `allUsers`. Needed because Hosting and the extension call the service publicly; each route checks the Firebase token itself (`deploy.sh:57-61`). Live check in 7.8: no token and a junk token give 401. |
| Service account | The dedicated `topictrail-api`, not the default Compute account |
| Instances | `min` not set (0), `max` 2 |
| Concurrency, timeout | 20 and 300 s; 1 CPU, 2 GiB, CPU boost on |
| Environment | Seven plain variables, all configuration and resource names (`FIREBASE_PROJECT_ID`, `TOPICTRAIL_KEK_BACKEND`, `TOPICTRAIL_KMS_KEY_RING`, `TOPICTRAIL_JOB_QUEUE`, `TOPICTRAIL_TASKS_QUEUE`, `TOPICTRAIL_WORKER_URL`, `TOPICTRAIL_TASKS_SERVICE_ACCOUNT`), and `DATABASE_URL` as a Secret Manager reference. No secret in plain text. `TOPICTRAIL_IDENTITY_PEPPER` is not set (S-3). |
| Cloud SQL | Attached through the connector |

### 7.2 Cloud Tasks, Scheduler and the migration job

Commands: `gcloud tasks queues describe`, `gcloud tasks queues get-iam-policy`, `gcloud scheduler jobs list`, `gcloud run jobs describe topictrail-migrate`.

- Queue `topictrail-jobs` is running, with `maxAttempts` 5 and back-off 10 s to 300 s. Only `topictrail-api` holds `cloudtasks.enqueuer` on it.
- One Scheduler job, `topictrail-sweep` (hourly, `POST /internal/jobs/sweep-embeddings`), signs as `topictrail-tasks` with the service URL as audience. There is no job for the account-deletion reconciler (S-2).
- The migration job runs as `topictrail-api` and holds only `DATABASE_URL` (as an environment variable name).

### 7.3 IAM

Commands: `gcloud projects get-iam-policy`, `gcloud iam service-accounts list`, `gcloud iam service-accounts get-iam-policy` (both service accounts), `gcloud iam service-accounts keys list --managed-by=user` (all four service accounts), `gcloud iam roles describe` (`topictrailKeyUser`, `roles/firebaseauth.viewer`, `roles/firebaseauth.admin`, `roles/editor`, `roles/viewer`), `gcloud iam list-testable-permissions`.

| Account | What it holds | Verdict |
|---|---|---|
| `topictrail-api` | Project level: `roles/cloudsql.client`, `roles/firebaseauth.viewer` only. On the KMS ring: `topictrailKeyUser`. On the database secret: `secretmanager.secretAccessor`. On the queue: `cloudtasks.enqueuer`. Act-as on `topictrail-tasks`. | As BAC-54 R-4 describes. **`firebaseauth.viewer` holds `firebaseauth.users.get` only; deleting a Firebase user needs `firebaseauth.users.delete` (S-1).** No Editor or Owner. |
| `topictrail-tasks` | No project-level role. Act-as is held by `topictrail-api` and one human. | As R-12 |
| Firebase Admin SDK account (`firebase-adminsdk-fbsvc`) | `firebaseauth.admin`, `iam.serviceAccountTokenCreator`, the SDK service-agent role | Created by Firebase; not used by the Cloud Run service |
| Default Compute account | `roles/editor` | Not used by the service. Cloud Build runs as it (server README). S-12 |
| Humans | 3 users with `roles/owner`, 1 each with Viewer, Cloud Run Developer, Cloud Build Editor, Artifact Registry Writer, Cloud Scheduler Admin, Firebase Hosting Admin, Storage Object Admin, Service Usage Consumer | The owner and Editor roles can reach the data and keys (S-12) |

- No user-managed key exists on any of the four service accounts.
- `topictrailKeyUser` has exactly: `cloudkms.cryptoKeys.create`, `cryptoKeyVersions.list`, `.destroy`, `.useToEncrypt`, `.useToDecrypt`.
- The predefined `roles/editor` and `roles/viewer` hold no `cryptoKeyVersions.destroy`, no `useToDecrypt` and no `secretmanager.versions.access`.
- `gcloud policy-troubleshoot iam` was tried to test `firebaseauth.users.delete` for the API account directly, but the Policy Troubleshooter API is disabled in the project and was not enabled. S-1 therefore rests on the policy and the role definitions, not on a live call.

### 7.4 Cloud SQL

Commands: `gcloud sql instances describe topictrail-db`, `gcloud sql users list --instance=topictrail-db`.

- PostgreSQL 16, Enterprise, `db-f1-micro`, `europe-west1`, zonal, running. Deletion protection on.
- Public IP on, with **no authorised networks**, so only the Cloud SQL connector can connect. Private network not used.
- `sslMode` is `ALLOW_UNENCRYPTED_AND_ENCRYPTED` and `requireSsl` is false (S-11). The connector always encrypts, so the running service is not affected.
- Daily backups on at 02:00, 7 kept, point-in-time recovery off. Storage uses Google-managed encryption (no customer key).
- Two database users, both built in: `postgres` and `topictrail_app`. IAM database authentication is not used. Database flags: none.

### 7.5 Cloud KMS and Secret Manager

Commands: `gcloud kms keyrings describe topictrail-users`, `gcloud kms keys list`, `gcloud kms keyrings get-iam-policy`, `gcloud secrets list`, `gcloud secrets get-iam-policy topictrail-database-url`.

- Key ring in `europe-west1`. Two keys (the two users), `ENCRYPT_DECRYPT`, protection level `SOFTWARE`, `destroyScheduledDuration` 86400 s on both, no rotation set.
- Ring IAM: only `topictrail-api`, with `topictrailKeyUser`. Who can destroy keys: that account (needed for deletion) and project owners. Editor and Viewer cannot (7.3).
- One secret, `topictrail-database-url`, replicated only to `europe-west1`. Its IAM policy has one binding: `secretAccessor` for `topictrail-api`. (Owners could also grant themselves access; no one has been granted it.)

### 7.6 Firebase Authentication

Command: `GET https://identitytoolkit.googleapis.com/admin/v2/projects/topictrail/config` and `.../defaultSupportedIdpConfigs`, with the member's `gcloud` token (the `firebase` CLI was not used; both are plain reads).

- Authorised domains: `localhost`, `topictrail.firebaseapp.com`, `topictrail.web.app` (S-19 for `localhost`).
- Enabled provider: `google.com` only. E-mail, anonymous and phone sign-in are not enabled.
- Sign-up is not restricted (`client.permissions` empty), no blocking functions, multi-factor authentication off, improved e-mail privacy on (S-5).
- The OAuth consent screen's publishing status (Testing, with two test users, BAC-54 R-19 and M16) is not readable with `gcloud` and was **not checked**.

### 7.7 Logs

Commands: `gcloud logging sinks describe _Default`, `gcloud logging read` with `--freshness=7d` and `--freshness=30d` (all Cloud Run service and job logs, up to 20 000 entries). Each result was read by a script that printed only counts. No log line was printed or saved.

- The `_Default` sink has the exclusion `run-requests-with-query`, enabled, with the filter from `setup.sh:148` (Cloud Run request-log entries whose URL contains `?`).
- **7 days:** 4 939 entries (service stdout 2 073, stderr 833, requests 1 799, system 213, other 21). 0 entries with a query string in the request URL. 0 matches for `youtube.com`, for `?q=`/`?v=`/`cursor=`/`from=`/`to=`, for an e-mail address (other than service accounts), for `sourceUrl`/`title`/`description`/`snippet`/chunk text, and for a bearer-token pattern. 104 non-request entries contain a URL, and in all 104 every host is Google, Cloud Run, Hugging Face or localhost infrastructure (start-up and library messages in stderr).
- **30 days:** 6 925 entries (about the whole life of the deployment). Same result: all the counts above are 0, and the same infrastructure-only URLs (164 entries). 0 `possible orphaned key` lines. 0 `account deletion step … failed` lines, and 0 `account deleted` lines.
- Two tracebacks in 30 days. The one in the 7-day window comes from `migrate.py` (`ValueError`, the migration job); neither shows request content.
- A count of request-log entries by route (30 days, IDs masked, paths only): `GET /v1/settings` 1 472, `GET /v1/consent` 529, `POST /v1/sync/items` 30, `PATCH /v1/settings` 29, `POST /v1/consent` 6, `DELETE /v1/consent` 2, `POST /v1/items/delete` 2, `DELETE /v1/items/{id}` 2, 45 successful embed jobs and 261 successful sweeps. No `DELETE /v1/account`, no `GET /v1/export` that was not a 404, and no `GET /v1/items` that was not a 401. So account deletion and search have not been exercised in production.

### 7.8 Public endpoints and Hosting

Plain unauthenticated requests: `curl -sI https://topictrail.web.app/`, and `GET`, `HEAD` or `OPTIONS` on `topictrail.web.app` and on the Cloud Run service URL. No request carried a valid token, and none changed anything.

| Request | Result |
|---|---|
| Hosting response headers | As in 6.1 |
| `GET topictrail.web.app/v1/me`, no token | 401 `application/problem+json`, `Cache-Control: private, no-store` |
| `GET topictrail.web.app/health`, `/docs`, `/openapi.json` | 404 (only `/v1/**` is rewritten) |
| Cloud Run URL: `GET /health` | 200 |
| Cloud Run URL: `GET /docs`, `/redoc`, `/openapi.json` | 200 (S-10) |
| Cloud Run URL: `GET /v1/me`, no token; with a junk bearer token | 401 both times; `Cache-Control: private, no-store` |
| Cloud Run URL: `GET /v1/export` | 404 (PR #69 not deployed) |
| Cloud Run URL: `GET /internal/jobs/embed-item`, `/internal/jobs/sweep-embeddings` | 405: mounted, `GET` not allowed. No `POST` was sent. The request log shows 401 for three earlier `POST`s without a valid token. |
| `OPTIONS /v1/me` with `Origin: https://evil.example` | 405, no `access-control-*` headers |

### 7.9 Other

- **Storage buckets:** two, both Cloud Build source staging. One is in `EUROPE-WEST1`, one in `US`. Neither is public (no `allUsers` or `allAuthenticatedUsers` in its IAM policy). They hold the server's source code, not user data (S-18).
- **Budget alert:** **not checked.** `gcloud billing budgets list` is refused for this account: the trial billing account belongs to a second Google account (BAC-54 requirement, "Google Cloud state"). Billing is linked to the project. BAC-54 M14 stays the check for the budget (S-13); it passed on 2026-12-09 (status list above).
- **Not checked:** the image's layers (BAC-54 M15), the Python versions inside the deployed image, whether Firebase Hosting keeps its own request log, and the OAuth consent screen state (7.6).

## 8. Findings (R-9)

Severity: **blocking** means it could expose one user's captured content or keys to anyone else, or makes a privacy claim in the notice or report untrue. Anything else is rated `should-fix`, `low` or `nit`.

Only **S-1** meets the blocking test. Every query on user data is scoped to the token's user, content is encrypted per user and per field, and errors and logs carry no captured content. S-5 and S-4 depend on each other: S-4 is accepted only while S-5's restriction holds.

**Status on 2026-12-09** (the table below keeps the outcomes as first written; this list overrides them). Production runs `main` `fcc5320` (deployed 2026-12-03; revision `topictrail-api-00009-hzd` since, same image):
- **S-1 (blocking):** PR #95 merged. `setup.sh` ran against `topictrail` on 2026-12-03: the custom role `topictrailAuthDelete` exists and `topictrail-api` holds it. **Closed on 2026-12-09:** check M18 passed. BAC-18 test cases TC-J01 to J03 (PR #147) deleted two test accounts in production (08:51 and 08:54 UTC). Both `DELETE /v1/account` calls returned `202` and logged `account deleted`, with no failed step. Both users' KMS key versions are `DESTROY_SCHEDULED` for 2026-12-10 (`gcloud kms keys versions list`). Signing in again gave a new Firebase UID and an empty account (TC-J02), so the Firebase user was gone. `account deleted` is logged only after the user row is deleted (`privacy_service.py`).
- **S-2:** fixed. BAC-79, PR #110 merged and deployed: the reconciler job runs hourly; a manual run finished with 0 deletions and 0 failures (BAC-54 M19).
- **S-3:** code merged (BAC-80, PRs #120, #121). It is not in the deployed image, and production keeps the development pepper until the secret exists and the next deploy (BAC-80 plan step 3). **Fixed on 2027-01-01:** the secret `topictrail-identity-pepper` exists and revision `topictrail-api-00014-2t8` and the reconciler job read it (BAC-80 `CHANGELOG.md`).
- **S-4, S-6:** fixed. BAC-81, PR #112 merged and deployed: per-user limits on upload, search and export. This replaces the accepted risk.
- **S-5:** fixed. BAC-82, PRs #111 and #113 merged and deployed; the sign-up allow-list secret holds the team's four accounts.
- **S-7:** fixed. BAC-83, PR #107 merged: the image installs from a hashed lock file and CI runs `pip-audit` on it.
- **S-9:** fixed. PR #96 merged.
- **S-11:** fixed. BAC-84: the production instance requires TLS since 2026-12-03; PRs #118 and #119 merged.
- **S-12:** BAC-85: Editor removed from the Compute account on 2026-12-07 and a build succeeded; the three owners are listed for Habib to confirm.
- **S-13:** confirmed (BAC-86, BAC-54 M14). On 2026-12-09 the billing account's owner read the budgets (`gcloud billing budgets list`, nothing changed): budget `topictrail` exists, 186 DKK a month, project `topictrail` only, thresholds at 50, 90 and 100 % of actual spend, sent to the billing account's admins and users (the default recipients). A second budget, `TopicTrail`, covers the whole billing account with 1,500 DKK a month and the same thresholds. Two limits stay: both budgets count credits against spend, so while the trial credits last an alert may not fire; and the delivery of the alert email was not tested.
- **S-17:** BAC-87 done: the requirements are in BAC-58.

| ID | Area | Finding | Evidence | Severity | Outcome |
|---|---|---|---|---|---|
| **S-1** | IAM, account deletion (2.5, 2.7) | `topictrail-api` cannot delete Firebase users. `DELETE /v1/account` deletes the Firebase user as its first step. Firebase Authentication Viewer holds `firebaseauth.users.get` only. In production the step is refused, the row stays marked for deletion, the user's KMS key is not destroyed and the data stays in the database. The deletion claim (NFR-8; the notice's deletion sentence, which BAC-47 says to use "once account deletion is built and tested") would be untrue. Nobody has deleted an account in production yet, so nothing is stuck. | 7.3; `server/deploy/setup.sh:58-63`; `server/app/firebase_accounts.py:23-32`; `privacy_service.py:155-160`; `gcloud iam roles describe roles/firebaseauth.viewer` and `roles/firebaseauth.admin`; no `DELETE /v1/account` in 30 days of logs (7.7) | **blocking** | **Fix in PR #95** (custom role `topictrailAuthDelete` with only `firebaseauth.users.delete`, granted to `topictrail-api` in `setup.sh`, with a test and the BAC-54 spec updated). **Open until** PR #95 is merged, the owner has run `bash server/deploy/setup.sh` once, and BAC-54 check M18 (delete a throwaway account end to end) passes. The review changed no IAM. |
| S-2 | Account deletion, scheduling (2.5) | The reconciler that finishes half-done deletions (`python -m app.reconcile`) is not scheduled. BAC-42 left it to BAC-54, and the deployment has only the sweep job. If any step of a deletion fails (Firebase, KMS, database), the account is already unusable but its rows and key stay until someone runs the command by hand. No failed deletion appears in 30 days of logs. | 7.2; `docs/specs/BAC-42-account-endpoints/requirement.md` (R-6, R-8, "BAC-54" row of the out-of-scope table); `server/README.md` | should-fix | Linear issue (section 9). Until then: the owner runs `python -m app.reconcile` after any log line `account deletion step … failed`, which `server/README.md` already describes. |
| S-3 | Config, tombstones (2.5) | `TOPICTRAIL_IDENTITY_PEPPER` is not set on the service, so the deleted-identity tombstone uses the development pepper that is in the source code. Anyone who can read the `deleted_identities` table and knows a Firebase UID can test whether that identity was deleted. UIDs are long random strings, so guessing them is not practical, and the table holds no content. The server README says to set the pepper in every deployment. | 7.1; `server/app/config.py:82-90`; `server/README.md` (Tombstones); `server/deploy/deploy.sh:44-48` does not set it | should-fix | Linear issue: add a Secret Manager secret and `--set-secrets` in `deploy.sh`. Needs the owner's approval, because it creates a secret. Changing the pepper later only reopens the 24 h race window once. |
| S-4 | API, abuse and cost (2.3, 2.4, 2.9) | No per-user rate limit on any route. The expensive ones: semantic search reads every chunk's embedding and runs the model on each call; export builds the whole archive; upload queues one embed task per new item. | No limiter in `server/app`; `search_service.py:224-243`; `pr69:server/app/services/privacy_service.py:139-190`; `routes.py:105-117`. Outer limit: `max-instances` 2 × concurrency 20, 2 GiB (7.1) | should-fix | **Fixed later** by BAC-81 (PR #112), see the status list. First outcome: accepted per Decision 4 while only the two of us can sign in, **provided** S-5's restriction holds. Linear issue (section 9) for the trigger: a per-user limit on export, search, upload and the future summary route before anyone else gets access. |
| S-5 | Firebase Authentication, accounts (2.3, 2.5) | Nothing in the code or in the project settings limits who gets an account: Google is enabled for everyone and sign-up is open. Any Google identity with a verified e-mail gets a `users` row and its own KMS key on its first request. The intended restriction (OAuth consent screen in Testing mode with two test users, BAC-54 R-19) could not be verified. A stranger reaches only their own empty account, but it costs a KMS key and API load. | 7.6; `accounts.py:55-69`; BAC-54 R-19 and M16 | should-fix | Linear issue: check the consent screen's publishing status and the test-user list (M16), and decide whether to add a server-side allow-list of permitted UIDs in `get_or_create_user`. Not blocking: no path exposes another user's content. |
| S-6 | API, export memory (PR #69) | `GET /v1/export` holds the encrypted rows, the plaintext items and the encoded body in memory at once, with no size cap. Concurrent exports on a 2 GiB instance with concurrency 20 could exhaust its memory and fail other requests. | `pr69:server/app/services/privacy_service.py:139-190`; `pr69:server/app/api/privacy_routes.py:61-77`; 7.1 | low | **Accepted** for the evaluation: two users and small archives, and PR #69 records its peak memory. Covered by S-4's per-user limit. Revisit if an archive grows past what PR #69 measured. |
| S-7 | Server dependencies (R-3) | Python dependencies are ranges with no lock file, so every image build may resolve versions different from the audited ones. | `server/pyproject.toml`; `server/Dockerfile` (`RUN pip install --no-cache-dir .`); 3.3 | should-fix | **Fixed in PR #107** (BAC-83, merged; open question 1 answered with the fix): a hashed `uv pip compile` lock installed in the Dockerfile with `--require-hashes`, checked and `pip-audit`ed in CI. Until it merges, the versions in 3.3, which audit clean today, are the audited set. |
| S-8 | Client dependencies (R-3) | `@grpc/grpc-js@1.9.16` (GHSA-m9gg-hp2v-232j, GHSA-f596-whhp-79r4; high) under `firebase` → `@firebase/firestore`, in both clients. | `npm ls @grpc/grpc-js`; no `grpc` text in `extension/.output/` or `dashboard/dist/` (3.1, 3.2) | low | **Accepted:** not in either production build, neither client imports Firestore, and the only npm fix is a major downgrade of `firebase`. Re-check on each Firebase upgrade. |
| S-9 | Client dev dependencies (R-3) | Moderate advisories in development-only packages: `minimatch` via `typescript-eslint` (both projects) and `node-forge` via `web-ext` (extension). | `npm audit --json` (`fixAvailable: true`) | low | **Fixed in PR #96** (`npm audit fix`, lock files only, development dependencies only; CI checks pass locally). |
| S-10 | API, public docs routes (R-4) | FastAPI's default `/docs`, `/redoc` and `/openapi.json` are served without authentication on the Cloud Run URL. They show only the public contract, which is in the repository, and the internal routes are hidden. | `server/app/main.py:25`; 7.8 | low | **Accepted:** no secret and no user data in them; the contract is already in `docs/design/api/openapi.yaml`. A one-line change (`docs_url=None`, `redoc_url=None`, `openapi_url=None` when `TOPICTRAIL_JOB_QUEUE=cloudtasks`) removes them if that ever changes. |
| S-11 | Cloud SQL, transport (2.6) | The instance accepts connections without TLS (`sslMode ALLOW_UNENCRYPTED_AND_ENCRYPTED`). Only the connector can reach it today (no authorised networks), and the connector always encrypts, so no unencrypted connection is in use. A later authorised network or a mistaken change could allow one. | 7.4; `server/deploy/setup.sh` (`sql instances create` sets no `--ssl-mode`) | should-fix | Linear issue: set `--ssl-mode=ENCRYPTED_ONLY` in `setup.sh` and on the instance. Changing the instance needs the owner's approval, so the review did not do it. |
| S-12 | Project IAM (7.3) | Three people hold `roles/owner`, and the default Compute service account holds `roles/editor` (inherited default; Cloud Build runs as it). Owners can read the data and the keys by design. | 7.3 | low | Linear issue: confirm the three owners are all intended, and replace Editor on the Compute account with the Cloud Build roles it needs. Owner decision; no change made. |
| S-13 | Billing (7.9) | The budget alert (BAC-54 R-21) could not be checked: the billing account is owned by a second Google account. | 7.9 | low | Not checked. Linear issue (or one line from the billing account's owner): confirm the budget with its 50, 90 and 100 % thresholds (BAC-54 M14). |
| S-14 | Extension, token storage (R-6) | The Firebase session is kept in the extension origin's IndexedDB by the SDK, not in `chrome.storage.local` per account as R-6 says. Only the extension can read it, and sign-out clears it. | `extension/lib/firebaseBackend.ts:5,20`; `@firebase/auth` web-extension `getAuth` | low | **Accepted.** Correct R-6's wording to: captured items in `chrome.storage.local` per account; the session kept by the Firebase SDK in extension storage. |
| S-15 | API and KMS logs (2.7) | When account creation fails, the log line holds the full KMS key resource name (project, ring, user UUID). Deletion logs hold the user UUID. No captured content and no key material. Cloud Logging is readable by project members only. | `server/app/accounts.py:44,105`; `privacy_service.py:167,178-182` | low | **Accepted:** the name is needed to reconcile orphaned keys. |
| S-16 | Extension, comment (R-6) | An out-of-date comment says the extension has no content scripts. | `extension/wxt.config.ts:33` | nit | **Accepted;** fix the comment with the next change to that file. |
| S-17 | API and Hugging Face (2.9) | Requirements missing for BAC-58, on top of BAC-17 and the region proposal: a fine-grained token valid for the endpoint only, a test that failing endpoint calls log status and timing only, and a per-user limit on summary `POST` and `expand` (the contract already defines a `429`). | 2.9; `docs/specs/BAC-17-summarization-design/requirement.md`; `docs/proposals/hf-endpoint-region/REVIEW.md` | should-fix (becomes **blocking** for BAC-58 if summaries run on real data of anyone other than the team before these hold) | Linear issue: add the three requirements to BAC-58. No fix now: the endpoint does not exist. |
| S-18 | Cloud Build staging bucket (7.9) | One of the two Cloud Build source buckets is in the `US` multi-region. It holds the server's source code, not user data. | 7.9 | low | **Accepted:** no personal data; the code is in the repository. |
| S-19 | Firebase authorised domains (7.6) | The authorised domains include `localhost`, which lets a page on a local web server complete the Firebase sign-in popup. | 7.6 | low | **Accepted:** the Firebase default, used for local development; the sign-in result goes to the user's own machine. Remove it once local sign-in is no longer needed. |

## 9. Outcomes and Linear issues (plan step 7)

**Fixed or in a pull request:**

| Finding | Pull request | State |
|---|---|---|
| S-1 (blocking) | PR #95, `samuel/bac-63-fix-firebase-delete-role` | Merged; `setup.sh` ran on 2026-12-03. BAC-54 check M18 passed on 2026-12-09 (status list above). |
| S-9 | PR #96, `samuel/bac-63-fix-npm-dev-audit` | Merged |

**Linear issues opened** (2026-11-28, assigned to Samuel; each description says it is part of BAC-63). Each line is the issue, its title, then its description.

1. BAC-79: **Schedule the account-deletion reconciler** (S-2). Add a Cloud Run job that runs `python -m app.reconcile` with the API account and the database secret, and a Scheduler job that runs it (for example hourly). Done when a deletion whose key step was made to fail is finished by the next run. Update BAC-54's spec and `deploy/`.
2. BAC-80: **Set `TOPICTRAIL_IDENTITY_PEPPER` in production** (S-3). Create a random secret in Secret Manager (europe-west1), grant `secretAccessor` to `topictrail-api`, add it to `deploy.sh` with `--set-secrets`, and drop the "development pepper" warning from the logs. Needs the owner's approval.
3. BAC-81: **Per-user rate limit before anyone else gets access** (S-4, S-6, S-17). Limit export, semantic search, upload and the summary routes per user (a small table or in-process counters; `429` with `Retry-After`, as `openapi.yaml` defines). Trigger: before any account other than ours is allowed. Include a cap on export size or a streamed export.
4. BAC-82: **Restrict who can sign up** (S-5). Check the OAuth consent screen's publishing status and test-user list (BAC-54 M16). Decide on an allow-list of permitted UIDs in `get_or_create_user` as a second barrier. Done when a Google account outside the list cannot get an account, shown by a test.
5. BAC-83: **Pin the server's Python dependencies** (S-7). Add a lock file with hashes (`uv` or `pip-compile`), install from it in the `Dockerfile`, and run `pip-audit` on the lock in CI. Done in PR #107, merged (open question 1 of BAC-63).
6. BAC-84: **Require TLS on the Cloud SQL instance** (S-11). Set `--ssl-mode=ENCRYPTED_ONLY` in `setup.sh` and on the instance (`gcloud sql instances patch`), then check that the service and the migration job still connect. Needs the owner's approval.
7. BAC-85: **Tidy project IAM** (S-12). Confirm the three owners are intended; replace Editor on the default Compute account with the roles Cloud Build needs (`roles/cloudbuild.builds.builder` is already granted to the Cloud Build account). Needs the owner's approval.
8. BAC-86: **Confirm the budget alert** (S-13). From the billing account's owner: the budget `topictrail` exists with 50, 90 and 100 % thresholds on project `topictrail` (BAC-54 M14).
9. BAC-87: **Add these requirements to BAC-58** (S-17). A fine-grained endpoint token; a test that failing endpoint calls log status and timing only; a per-user limit on summary `POST` and `expand` returning `429`.

**Accepted risks** (with reasons in section 8): S-8, S-10, S-14, S-15, S-16, S-18, S-19.

## 10. Summary for the report (R-11)

Before the evaluation put real browsing history into the deployed system, we reviewed it: a STRIDE model over nine trust boundaries, an audit of the extension, dashboard and server dependencies, a check of every API route including the export, the built extension and dashboard, and a read-only look at the Google Cloud and Firebase settings and 30 days of logs. Every query on user data is scoped to the token's user, content is encrypted per user and field, and neither the logs nor the error bodies held captured content. One of 19 findings was blocking: the API's service account could not delete Firebase users, so account deletion would have stopped at its first step. A narrow role that can delete them was granted on 3 December; an end-to-end deletion check closes the finding. The review also led to per-user rate limits, a sign-up allow-list, an hourly deletion reconciler, a hashed lock file for the server's dependencies, TLS required on the database and narrower project IAM. The four high npm findings sit in a Firestore library that neither client uses and that is absent from both builds, so we accept them. A production secret for the identity pepper and the budget alert are still open.
