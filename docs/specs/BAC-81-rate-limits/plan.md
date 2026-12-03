# BAC-81 – Per-user rate limits: plan

## Steps

1. `app/rate_limit.py`: `SlidingWindow` (the BAC-58 class, with idle users forgotten by time), `enforce(window, user_id)` raising `ApiError(429, "RATE_LIMITED", headers={"Retry-After": …})`, and the three windows. `ApiError` gains `headers`, which `problems.py` already passes on. (R-4, R-5)
2. Call `enforce` at the top of `upload_items`, in `search_items` after validation and only with `q`, and at the top of `export_data`. (R-1 to R-3)
3. `openapi.yaml`: `429` on `searchItems`. (R-7)
4. Tests: `tests/test_rate_limit.py`; an autouse fixture in `conftest.py` empties the windows before each test. (all)
5. Changelogs, `OVERVIEW.md`, `server/README.md`.

## Risks

| Risk | Handling |
|---|---|
| A large first sync hits the upload limit | 60 batches of 100 a minute; the extension waits for `Retry-After` and continues. |
| PR #109 adds the same file | Same class and docstring style, so the merge keeps one copy (R-6). |
