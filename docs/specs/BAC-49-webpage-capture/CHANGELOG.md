# BAC-49 – Article capture with the BAC-9 rule: change log

## 2026-11-23 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** Linear BAC-49 (articles captured in the extension using the BAC-9 rule). Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-25, ten proposed decisions: any qualifying page is an `ARTICLE`; canonical URL only same-origin and before in-page navigation; once per URL per page load; a stale answer discards the measurement; no incognito; all of `*.youtube.com` excluded; search-result pages never captured; the "all websites" install warning accepted with a BAC-30 follow-up; BAC-7 values as they are and no title means no capture; the extension's own dashboard and API never captured), `plan.md` (7 steps, 8 h) and `validation.md` (vitest unit tests, `captureHandler` tests extended to `ARTICLE`, manual checks M1 to M15 against the Docker stack). No contract change: `WEB`, `ARTICLE`, `DWELL` and `SCROLL_DEPTH` already exist in `openapi.yaml`.

**Backup:** Git history.
