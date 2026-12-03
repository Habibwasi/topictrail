# BAC-81 – Per-user rate limits: change log

Newest entries at the top.

## 2026-12-03 — Review fix (PR #112)

**Who:** Samuel.

**Why:** Habib's review: Decision 3 said the dashboard searches as the user types, but it searches only on submit (BAC-60 Decision 1).

**What changed:** `requirement.md` Decision 3: searches happen on submit, and each Load more counts as one search.

**Backup:** Git history.

## 2026-11-29 — Spec and code

**Who:** Samuel.

**Why:** BAC-63 findings S-4 and S-6: one signed-in user could use up the server's CPU, memory and KMS calls with uploads, searches or exports. `openapi.yaml` promised `429` on upload and export, but nothing enforced it.

**What changed:**
- New `docs/specs/BAC-81-rate-limits/` (`requirement.md` R-1 to R-8, `plan.md`, `validation.md`, `CHANGELOG.md`).
- `server/app/rate_limit.py`: an in-process sliding window per user (the same class as BAC-58's), `enforce()`, and limits of 60 uploads a minute, 30 searches a minute and 10 exports an hour. `ApiError` takes `headers` for `Retry-After`.
- `api/routes.py`, `api/browse_routes.py`, `api/privacy_routes.py`: the checks. Listing without `q` is not limited.
- After BAC-58 merged: its two summary windows live in `rate_limit.py` beside these (all five in `ALL`, so tests reset them together), and `api/summary_routes.py` uses `enforce()` instead of its own copy of the same check.
- `openapi.yaml`: `429` on `searchItems`.
- `tests/test_rate_limit.py`; `conftest.py` empties the windows before each test.
- `OVERVIEW.md`: the specs list; `server/README.md`: the limits.

**Backup:** Git history.

