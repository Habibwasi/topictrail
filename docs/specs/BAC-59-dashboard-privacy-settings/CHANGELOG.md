# BAC-59 – Dashboard privacy settings: change log

## 2026-11-24 — Review fixes: the extension must respect a dashboard withdrawal

**Who:** Habib.

**Why:** PR #61 review. Checked against the code: the server checks consent and pause before the generation, so the extension's queue was never rejected as `STALE_GENERATION` after a dashboard withdrawal; the extension never reads `GET /v1/consent`, and on a `403 CONSENT_REQUIRED` it re-sends its consent, which would undo the withdrawal; an unpushed pause choice in the extension overwrote a later change in the dashboard. Smaller gaps: `reloadItems()` lost the stale-response guard, scheme detection in `normalizeHost` was undefined, the server's `normalize_host` accepts only bare hosts and uses IDNA 2003, the singular "Deleted 1 item." wasn't specified, and the server doesn't sort excluded sites.

**What changed:**
- `requirement.md`: section 2 points 8 and 9 rewritten, point 11 added; R-2 (sites in server order), R-3 (singular), R-5 (exact parsing rules, `@` without `://` refused, non-ASCII difference stated), R-8 (queue discarded on the extension's next sync), R-10, R-11; new R-22 to R-24 (extension checks `GET /v1/consent`, applies a withdrawal made elsewhere, never re-sends a synced consent, an unpushed pause is always pushed, an unpushed resume only if the server's settings are unchanged since, compared by server `updatedAt`, never the device clock; when a pause is applied over a change made elsewhere the popup says so) and R-25 (`reloadItems` keeps the stale-response guard); Decision 10 rewritten, Decision 11 added; estimate 10 h.
- `plan.md`: new step 7 (extension, 2 h), `normalizeHost` and `reloadItems` details, three new risks.
- BAC-41 (`GET /v1/items`, `getItem`) merged on 2026-11-23 (PR #57): the "not on `main` yet" notes, the M8 wait, the BAC-41 risk and open question 3 are updated.
- `validation.md`: extension tests, `normalizeHost` tests split into server-shared and browser-only cases, singular and order tests, the account-switch test for `reloadItems`, M4 rewritten, M16 to M18 added.

**Backup:** Git history.

## 2026-11-23 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** Linear BAC-59 (pause, excluded sites, delete, export and delete account from the dashboard). Spec-driven: agreed before code. The settings, consent and delete endpoints (BAC-33, BAC-43) are merged; `GET /v1/items` (BAC-41), `GET /v1/me` and `DELETE /v1/account` (BAC-42, PR #52) and `GET /v1/export` (BAC-44) are not.

**What changed:** New `requirement.md` (R-1 to R-21, ten proposed decisions: server truth with no optimistic updates; export and account deletion shown disabled until BAC-44 and PR #52 merge, their behaviour specified then; one item at a time from the list; no count before a range delete; calendar days in the user's time zone with the end day included; typed `DELETE` only for delete-all; every change confirms, including pause and adding a site; withdrawing consent on the page, giving it in the extension; no router; excluded sites normalized in the browser too), three open questions (should pausing raise `archiveGeneration`; confirm or one-click for privacy-increasing changes; merge order with BAC-41), `plan.md` (8 steps, 8 h) and `validation.md` (Vitest tests per file, manual checks M1 to M15 against the Docker stack). No contract change: the page uses `PATCH /v1/settings`, `DELETE /v1/consent`, `DELETE /v1/items/{itemId}` and `POST /v1/items/delete` as they are in `openapi.yaml`.

**Backup:** Git history.
