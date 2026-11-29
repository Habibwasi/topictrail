# BAC-81 – Per-user rate limits: validation

## 1. Commands

`ruff check`, `ruff format --check`, `pytest` in `server/` (CI `server` job); Redocly lint (CI `api-spec`).

## 2. Automated tests (`tests/test_rate_limit.py`)

| Test | Requirement |
|---|---|
| A window allows `limit` hits, then returns the seconds until the oldest leaves (rounded up, at least 1); another user is unaffected; after the window, hits are allowed again | R-4, R-5 |
| More than 10 000 users: users idle for longer than the window are dropped | R-5 |
| Upload over the limit → `429 RATE_LIMITED` with `Retry-After`, nothing stored; another user still uploads | R-1, R-4 |
| Search over the limit → `429`; listing without `q` is still allowed; a query rejected with `422` is not counted | R-2 |
| Export over the limit → `429` | R-3 |
| `test_api_contract.py`: `429` (`RateLimited`, with `Retry-After`) is documented on upload, `searchItems` and export | R-4, R-7 |

## 3. Manual check

| Check | Requirement |
|---|---|
| Docker Compose: 31 searches in a minute from the dashboard (or `curl` with a token) → the 31st answers `429` with `Retry-After`; the dashboard shows "Too many requests" | R-2, R-4 |

## 4. Definition of done

- [ ] Section 2 green in CI; section 3 done.
- [ ] `CHANGELOG.md` (top level and this folder), `OVERVIEW.md`, `server/README.md` updated.
