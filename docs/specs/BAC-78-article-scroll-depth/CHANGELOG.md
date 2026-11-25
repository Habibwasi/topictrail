# BAC-78 – Scroll depth per article on infinite-scroll pages: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-25 — Code; R-13 changed after the real-page run

**Who:** Habib; Samuel reviews in the pull request.

**Why:** Build the spec. Habib asked to start the code before the spec pull request (#86) was reviewed, so if review changes a decision, the code follows.

**Plan step 1 (browser assumptions), from a CDP isolated world on the test page:** `history.length` stayed 2 through every site rewrite and rose to 3 on a `pushState`; going back fired `popstate`, and the isolated world received it. The centre lookup returned articles #1 (top 109 px, 718 px tall), #2, #3, … in turn, skipping sidebar and nested cards, with one short gap between articles. Both assumptions hold.

**What changed in code:** `lib/webpage/page.ts`: `readingElement`, `elementGeometry`. `lib/webpage/browserAdapter.ts`: a geometry source (page by default), `pause`, `resume`, `measure`. `lib/webpage/engagementProbe.ts`: `resetScroll`; rule `web-dwell-scroll-v2`. `lib/articleCapture.ts`: segments (from load or a navigation) with one measurement per article, rewrite vs. navigation by `history.length` and `popstate`, URL per article (R-13), at most 20 measurements. `entrypoints/article.content.ts`: wiring, `popstate` and `scroll` listeners. Tests: 13 new capture-script cases (including both real URL-switch orders), 4 adapter, 6 page; tests naming v1 now expect v2, and the background test sends v1 to show it is ignored. lint, compile, 398 tests and build pass.

**Harness run on the test page (validation H1):** the real modules, bundled with esbuild, ran in an isolated world with a fake background. The first version of R-13 ("URL with the most active time") **failed**. A reader parked on article 1 just past the site's early URL switch spent all 30 s under article 2's URL. Article 1 was saved under article 2's URL and title, and article 2 was then never captured. R-13 and Decision 7 were changed to "each article takes the first URL it is seen with that no other article of the segment has taken". Rerun with three articles (article 1 past the early switch; article 3 reached before its URL switch): three items, each with its own URL and title, rule v2, depths 1.00 / 0.95 / 0.36, each within its own article.

**Documents (R-19):** BAC-7 R-7, BAC-9 R3 and PoC README, BAC-49 R-9 (pointer to this spec), `extension/README.md`, class diagram note (rule v2). In this spec: R-13, R-15, R-16, R-17 wording, Decision 7, a known limitation for URL-less `<article>` elements; plan step 4 and 6; validation section 2 and the new harness section with H0 and H1.

**Manual checks (2026-11-25):** run by Habib in Chrome with the production build of this branch (unpacked, same extension ID) against production (`topictrail.web.app`) instead of the Docker stack, chosen by Habib because BAC-78 changes no server code. M1 (three articles on the test page), M3 (switching back and forth), M4 (a real link navigation), M6 (Wikipedia, single article) and M7 (Vite docs, in-page navigation): **passed**, as reported by Habib from the dashboard. The data export was not shared, so rule version and depths were not checked from stored events; they are covered by harness H1. M5 (overlay) and M8 (performance) not run. M9: production API logs are in Cloud Logging and were not checked; the server is unchanged, so BAC-49 M14 stands.

**Backup:** Git history.

---

## 2026-11-25 — Spec written

**Who:** Habib; Samuel reviews in the pull request.

**Why:** Testing `https://www.iranintl.com/fa/202611232692` in Chrome (Playwright, mouse-wheel scrolling) showed that BAC-49 can't capture articles on infinite-scroll news pages. The site rewrites the URL with `history.replaceState` for each article, so the article the user opened lost its measurement after 400 px, and later articles reached 25 % depth after one scroll because depth was measured against the whole page. `document.title` follows the URL; `og:title` and the canonical link stay on the first article; the page has 20 `<article>` elements, including sidebar and nested cards.

**What changed:** New `requirement.md` (R-1 to R-20, eight decisions, known limitations), `plan.md` and `validation.md`. Option A (depth per article element) and rule version `web-dwell-scroll-v2` chosen by Habib on 2026-11-25. No code, API or schema change yet.

**Backup:** Git history.
