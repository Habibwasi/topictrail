# BAC-59 – Dashboard privacy settings: change log

## 2026-11-24 — Export, account details and account deletion specified

**Who:** Samuel; Habib reviews in the pull request.

**Why:** Decision 2 said the export and account controls are specified once their endpoints exist. BAC-42 (`GET /v1/me`, `DELETE /v1/account`) merged on 2026-11-24 (#52), and the export response is fixed by the BAC-44 spec (#69).

**What changed:** `requirement.md`: new R-26 (export download through a `Blob`, never shown or stored), R-27 (`/me` details), R-28 to R-30 (account deletion: typed email fixed when the dialog opens, a fresh token before the request, `202` or a later `401` both end in sign-out, wording that matches the contract's scheduled key destruction, what stays in the extension), R-31 (which constants turn on when, and the export contract arriving with #69); R-13, R-14 and Decision 6 point to them; open question 4 (extension data after account deletion). `plan.md`: step 10 (2 h). `validation.md`: export and account tests, manual checks M19 to M25.

**Backup:** Git history.

## 2026-11-24 — Code review fixes (PR #68): extension changes, host rule, withdrawal state

**Who:** Habib.

**Why:** PR #68 review. The code had no extension changes (R-22 to R-24), so a dashboard withdrawal could still be undone by the extension. `normalizeHost` read `user@bank.com` and `mailto:x@bank.com` as `bank.com` and accepted `ftp://` URLs (R-5). If `DELETE /v1/consent` worked but the consent reload failed, the page kept showing an active consent. `loadItems` showed new messages for `422` and `429` (R-20).

**What changed:**
- Extension (plan step 7): `syncAll` checks `GET /v1/consent` when the local consent is active and synced, and `withdrawnElsewhere()` applies a withdrawal locally in one locked step (consent revoked and synced, paused without a push, queue and "couldn't upload" list emptied) (R-22). A `403 CONSENT_REQUIRED` on upload or settings push runs that check instead of marking the consent unsynced, and `sendConsent` never sends a synced consent (R-23). An unpushed pause choice is decided after `GET /v1/settings`: a pause is always pushed, a resume only when the server's `updatedAt` equals the one stored with the choice; the popup shows the R-24 notice with a Close button. After a local withdrawal is sent, the server's pause counts as the push, so no false notice appears.
- `requirement.md` R-24, `plan.md` step 7, `validation.md`: a choice made before the device's first settings fetch has nothing to order against and is pushed (the first-run consent-then-resume flow needs this); any server settings change counts, including a delete's generation raise.
- Dashboard: `normalizeHost` follows R-5 exactly; the withdrawal shows no consent as soon as the `DELETE` succeeded; `loadItems` keeps its earlier messages.
- Tests: R-22 to R-24 cases from `validation.md` in `syncClient.test.ts`, the popup notice, the refused host inputs, the failed consent reload, `loadItems` for `422`/`429`/`500`. The mock API now raises `updatedAt` on every settings change, as the server does.
- BAC-32 `requirement.md` R-14, R-16, R-17 point to R-22 to R-24 here.

**Backup:** Git history.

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
