# BAC-49 – Article capture with the BAC-9 rule: change log

## 2026-11-24 — Code: the Firebase auth domain is an own origin

**Who:** Habib.

**Why:** Decision 10 as confirmed in #59: `topictrail.firebaseapp.com` (Firebase's second Hosting domain, which also serves the sign-in pages) must never be captured.

**What changed:** `extension/lib/config.ts`: new `authDomainUrl()`; `ownOrigins()` also returns `https://` + `WXT_FIREBASE_AUTH_DOMAIN`. Tests in `config.test.ts` and `urlRules.test.ts`; `extension/README.md` and `.env.example` mention it.

**Backup:** Git history.

## 2026-11-24 — Review: decisions confirmed, references and BAC-41 status fixed

**Who:** Habib.

**Why:** Spec review in pull request #59, so the code (PR #67) can follow.

**What changed:**
- `requirement.md`: the ten decisions are confirmed (section 6 heading). The three open questions are answered: `WXT_DASHBOARD_URL` yes; search pages in the contract's never-captured list stay a follow-up; the 5 s re-check stays. Decision 10: the own origins now also include `https://` + `WXT_FIREBASE_AUTH_DOMAIN`, so `topictrail.firebaseapp.com` (Firebase's second Hosting domain and the sign-in pages) is never captured, next to `topictrail.web.app` (dashboard and API). New *Known limitation*: search terms can still reach a title on search pages outside the R-3 list. R-2 now cites Decision 6 (YouTube) and Decision 7 (search pages) instead of 5 and 6. Out of scope: BAC-41 is merged.
- `plan.md`: decisions marked confirmed; `ownOrigins()` also reads `WXT_FIREBASE_AUTH_DOMAIN`; the BAC-41 risk row now uses `GET /v1/items` and the dashboard list.
- `validation.md`: manual checks use `GET /v1/items` and the dashboard list (BAC-41 merged); M1 also expects the article in the dashboard list; a test for the auth-domain origin and an auth-domain page in M10; the "decisions confirmed" item is ticked.

**Backup:** Git history.

## 2026-11-23 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** Linear BAC-49 (articles captured in the extension using the BAC-9 rule). Spec-driven: agreed before code.

**What changed:** New `requirement.md` (R-1 to R-25, ten proposed decisions: any qualifying page is an `ARTICLE`; canonical URL only same-origin and before in-page navigation; once per URL per page load; a stale answer discards the measurement; no incognito; all of `*.youtube.com` excluded; search-result pages never captured; the "all websites" install warning accepted with a BAC-30 follow-up; BAC-7 values as they are and no title means no capture; the extension's own dashboard and API never captured), `plan.md` (7 steps, 8 h) and `validation.md` (vitest unit tests, `captureHandler` tests extended to `ARTICLE`, manual checks M1 to M15 against the Docker stack). No contract change: `WEB`, `ARTICLE`, `DWELL` and `SCROLL_DEPTH` already exist in `openapi.yaml`.

**Backup:** Git history.
