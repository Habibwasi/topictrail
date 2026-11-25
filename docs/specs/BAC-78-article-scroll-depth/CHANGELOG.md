# BAC-78 – Scroll depth per article on infinite-scroll pages: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-25 — Spec written

**Who:** Habib; Samuel reviews in the pull request.

**Why:** Testing `https://www.iranintl.com/fa/202611232692` in Chrome (Playwright, mouse-wheel scrolling) showed that BAC-49 can't capture articles on infinite-scroll news pages. The site rewrites the URL with `history.replaceState` for each article, so the article the user opened lost its measurement after 400 px, and later articles reached 25 % depth after one scroll because depth was measured against the whole page. `document.title` follows the URL; `og:title` and the canonical link stay on the first article; the page has 20 `<article>` elements, including sidebar and nested cards.

**What changed:** New `requirement.md` (R-1 to R-20, eight decisions, known limitations), `plan.md` and `validation.md`. Option A (depth per article element) and rule version `web-dwell-scroll-v2` chosen by Habib on 2026-11-25. No code, API or schema change yet.

**Backup:** Git history.
