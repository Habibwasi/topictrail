# BAC-81 – Per-user rate limits: requirements

Part of BAC-63 (findings S-4, S-6, S-17). Linear: BAC-81.

## 1. Goal

One signed-in user must not be able to use up the server's CPU, memory or KMS calls for everyone else. Uploads, searches and exports are the routes where a single client can do that. `openapi.yaml` already promises `429 RATE_LIMITED` with `Retry-After` on upload and export, but nothing enforces it.

## 2. Sources

| Source | What it says |
|---|---|
| BAC-63 `findings.md` S-4, S-6, S-17 | No per-user limit on export, semantic search, upload or the summary routes. Accepted while only the team can sign in; to be fixed before anyone else gets access. Include a cap on export size or a streamed export. |
| `openapi.yaml` | `429` (`RateLimited`, with `Retry-After`) on `POST /v1/sync/items` and `GET /v1/export`. |
| Extension `lib/syncClient.ts`, `lib/syncScheduler.ts` | Uploads in batches of at most 100 items, and waits at least `Retry-After` after a `429`. |
| Dashboard `api.ts` | Shows "Too many requests. Try again in a minute." for `429`. |
| BAC-58 (PR #109) | An in-process `SlidingWindow` per user for the summary routes (its R-9, Decision 4). |
| BAC-44 R-11 | The export is built in memory, then sent in chunks. |
| `server/deploy/env` | `MAX_INSTANCES=2`. |

## 3. Requirements

- **R-1** `POST /v1/sync/items`: at most 60 requests per user per minute (starting point; one request carries up to 100 items, so 6 000 items a minute). Checked after authentication and request validation, before anything is read or written.
- **R-2** `GET /v1/items` with `q` (keyword, semantic or hybrid search): at most 30 per user per minute. Checked after the query is validated, so a rejected query isn't counted. Listing without `q` is not limited.
- **R-3** `GET /v1/export`: at most 10 per user per hour. Checked before the document is built.
- **R-4** Over a limit, the answer is `429` with code `RATE_LIMITED` and an integer `Retry-After` of at least 1 second: the time until the oldest counted request leaves the window. One user's requests never count against another's.
- **R-5** The counters are in process memory, one sliding window per route and user, holding only user IDs and times. Idle users are forgotten once more than 10 000 users are held. With `MAX_INSTANCES=2` a user can reach at most twice a limit (Decision 1).
- **R-6** The summary routes are limited by BAC-58 R-9 with the same class. Whichever of PR #109 and this one merges second keeps a single `SlidingWindow` in `app/rate_limit.py`.
- **R-7** `openapi.yaml` lists `429` on `searchItems` too.
- **R-8** The export size (S-4) stays bounded by the upload limit and the archive itself; no separate size cap (Decision 2).

## 4. Decisions (proposed; change them in review)

1. **In-process counters**, not PostgreSQL or Redis: no extra write per request and no new service. Sign-up is limited to the team (BAC-42 R-19), so twice a limit across two instances is acceptable. Revisit if `MAX_INSTANCES` is raised or sign-up opens.
2. **No export size cap.** Refusing an export would block the user's right to their data (BAC-44). The rate limit stops repeated large exports; a streamed export is left for when archives grow past what 2 GiB holds.
3. **Starting points** (R-1 to R-3) sit well above normal use: the extension sends one batch per sync, the dashboard searches only when the user submits (BAC-60 Decision 1), and each Load more is one more search, and an export is a rare action.
