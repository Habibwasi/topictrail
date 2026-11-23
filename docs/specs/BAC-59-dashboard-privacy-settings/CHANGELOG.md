# BAC-59 – Dashboard privacy settings: change log

## 2026-11-23 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** Linear BAC-59 (pause, excluded sites, delete, export and delete account from the dashboard). Spec-driven: agreed before code. The settings, consent and delete endpoints (BAC-33, BAC-43) are merged; `GET /v1/items` (BAC-41), `GET /v1/me` and `DELETE /v1/account` (BAC-42, PR #52) and `GET /v1/export` (BAC-44) are not.

**What changed:** New `requirement.md` (R-1 to R-21, ten proposed decisions: server truth with no optimistic updates; export and account deletion shown disabled until BAC-44 and PR #52 merge, their behaviour specified then; one item at a time from the list; no count before a range delete; calendar days in the user's time zone with the end day included; typed `DELETE` only for delete-all; every change confirms, including pause and adding a site; withdrawing consent on the page, giving it in the extension; no router; excluded sites normalized in the browser too), three open questions (should pausing raise `archiveGeneration`; confirm or one-click for privacy-increasing changes; merge order with BAC-41), `plan.md` (8 steps, 8 h) and `validation.md` (Vitest tests per file, manual checks M1 to M15 against the Docker stack). No contract change: the page uses `PATCH /v1/settings`, `DELETE /v1/consent`, `DELETE /v1/items/{itemId}` and `POST /v1/items/delete` as they are in `openapi.yaml`.

**Backup:** Git history.
