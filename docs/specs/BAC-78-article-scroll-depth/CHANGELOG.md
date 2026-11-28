# BAC-78 – Scroll depth per article on infinite-scroll pages: change log

Changes to this feature's spec (`requirement.md`, `plan.md`, `validation.md`) and code. Newest first. Repo-wide changes go in the top-level `CHANGELOG.md`.

---

## 2026-11-27 — Second review: adopted articles keep page-mode depth (#86, #87)

**Who:** Habib; Samuel re-reviewed both pull requests on 2026-11-26 and left one should-fix (N1) and three nits (N2 to N4).

**Why:** N1: at the first rewrite the page-mode measurement adopted the first article noted, whatever its size, and an element no taller than the window counts as fully scrolled. An infinite-scroll listing that rewrites `/articles/` to `/articles/page/2/` after 30 s would be saved with depth 1 although less than 25 % of it was scrolled.

**What changed in the spec:**
- **R-4, Decision 9:** the adopted instance keeps its page-mode depth until the user has scrolled into the element, meaning the element's top is above the window top while the window centre is still inside it. Only then does element depth apply. An adopted article must still be in the document (N3).
- **Known limitations:** an adopted card taller than half the window that the user scrolls into can still count as fully scrolled.
- **`plan.md`:** step 2 lists every DOM property read, step 3 describes the held depth, and step 4.2 names `readers: Reader[]` (N4). Step 4.5 says the URL is checked before the stale restart (N2).
- **Known limitation (accepted by Habib):** on a page that rewrites its URL, a short card that reaches the centre *after* the rewrite still counts as fully scrolled, so an infinite-scroll listing card read for 30 s is saved with depth 1 (found with harness H3). Decision 9's note says why the broader fix was not taken.
- **`validation.md`:** new probe rows for the held depth, capture rows for a removed first article and a `pushState` before a stale answer, and M10 now includes a paginated infinite-scroll listing.

**What changed in code:**
- **N1, `engagementProbe.ts`, `browserAdapter.ts`:** `resetScroll(true)` keeps reporting the page-mode depth until a measurement shows the element's top above the window top with the centre still inside it. `measure()` (adoption) uses it.
- **N2, `articleCapture.ts`:** after a stale answer the URL is checked before the restart, so a `pushState` since the last tick starts a fresh page-mode segment instead of carrying article mode and URL claims over.
- **N3, `articleCapture.ts`, `page.ts`, `article.content.ts`:** new `isInDocument` (`isConnected`). A noted first article that left the document is neither kept nor adopted.

**Tests:** 412 pass, up from 405. Four adapter tests cover the held depth: a short card, a card scrolled past, an article scrolled into, and a tall article. Two capture tests cover N2 and N3; both fail on the previous code. One `page.ts` test covers `isInDocument`. Lint, compile and build pass.

**Harness run (2026-11-27, code at `c355cf4`):** the real modules, bundled with esbuild, ran in a CDP isolated world in Chromium 1280×800 with a fake background. Reading was simulated with the mouse wheel and mouse moves.
- **H1, test page:** article mode started at the first rewrite (`scrollY` 400). Article 1's top was then 291 px above the window with the centre inside it, so it switched to its own depth at once. Three items were saved, each under its own URL and title with rule v2: article 1 with depth 1.00 under the canonical link, with a description; article 2 (2165 px) with 0.54; article 3 (3982 px) with 0.31. Article 3 reached the centre before the site switched the URL, waited, and then took its own URL.
- **H2, Smashing Magazine's article index, no rewrite:** a 285 px card at the centre for 52 s. Page mode, 4 % depth, nothing saved.
- **H3, same index with a rewrite to `/articles/page/2/` after 32 s:** the adopted card kept the page-mode depth (0.04) and wasn't saved, so N1 is fixed. With the first card scrolled past first, the page qualified at 36 % whole-page depth before the rewrite, which is correct. **But** the next card (354 px), read for 30 s after the rewrite, was saved with depth 1.00 under `/articles/page/2/` and the title "Articles — Smashing Magazine". Accepted as a known limitation (`requirement.md` section 7).

**Manual checks (2026-11-27):** M2, M5, M8, M10, M11 and M12 **passed**, as reported by Habib. He ran them in Chrome with the production build of `c355cf4` (unpacked, same extension ID) against production (`topictrail.web.app`), and judged them from the dashboard, since production builds have no console log. M10 included Smashing Magazine's article index. M9 was not run against the Docker stack: the server is unchanged, so BAC-49 M14 stands.

---

## 2026-11-25 — Review changes (#86, #87)

**Who:** Habib; Samuel reviewed both pull requests and requested changes.

**Why:** Samuel's review found two design gaps and some missing tests. (1) Any `<article>` at the centre was adopted, so a teaser card, comment or excerpt no taller than the window gave a normal page depth 1 at once, and it qualified without the 25 % that v1 needs. (2) Going back and then a `pushState` doesn't grow `history.length`, so that navigation looked like a rewrite and the old article kept collecting dwell (the same happens past 50 entries).

**What changed in the spec:**
- **Decision 9 (new), R-2 to R-4, R-12, goal:** article mode starts only when the site rewrites its URL while an `<article>` has been seen at the centre. The page-mode measurement then adopts the first article it saw. Samuel's suggestion, "only elements taller than the window", was rejected: the test page's first article is 718 px tall in an 800 px window, so it would never be adopted.
- **Decision 6, R-10:** a navigation is now a changed `navigation.currentEntry.key`, with `history.length` as the fallback.
- **R-13:** after a stale answer, article mode and each article's URL carry over.
- **R-16:** articles are held weakly.
- **R-17:** now names `parentElement`, `isConnected` and the entry key.
- **Known limitations:** no Navigation API; a site that never rewrites; a first rewrite after the reader left article 1; title set before the rewrite; retries only while current.
- **`plan.md`:** layout and step 4; pause wording, which now says the listeners are removed; risks.
- **`validation.md`:** new test rows; harness H0b and H2; manual checks M10 to M12; a definition-of-done line that says plainly what was and wasn't run.
- **BAC-49 notes:** "changed by BAC-78" notes on R-6, R-12, Decision 9 and `validation.md` row 54; the R-9 note now describes the new trigger.

**What changed in code:**
- **`page.ts`:** new `historyEntryKey`; `elementGeometry` holds the element in a `WeakRef`.
- **`articleCapture.ts`:**
  - A page-mode segment only notes the first article. `onRewrite` starts article mode, or returns false, and the rewrite is then a new page as before.
  - A navigation is detected by the entry key.
  - A stale restart keeps article mode and URL claims.
  - Readers hold their element in a `WeakRef`.
- **`article.content.ts`:** passes the entry key.

Nits not fixed, recorded as known limitations instead: the title is read while the URL is shown, and a failed send is retried only while that article is current.

**Tests:** the BAC-78 block is rewritten for the new trigger. New tests:
- a short card on a normal page;
- a rewrite in page mode, with and without an article;
- a late switch at the first rewrite;
- back-then-`pushState` with an unchanged `history.length`;
- a later article without canonical or description;
- each message carries only its own URL and title;
- article 3 waits for its URL;
- a stale answer with a late switch;
- an adapter test for a restored or script-made scroll into the article (validation row 36);
- page tests for `historyEntryKey` and for an element no longer in the document.

lint, compile, 405 tests and build pass.

**Checks on real pages (isolated world, real modules):**
- **H0b, test page:** the entry key stayed the same through the site's rewrites and a `replaceState`. It changed on `pushState`, on back, and on a `pushState` after going back, where `history.length` stayed 3.
- **H1 rerun:** article mode started at the first rewrite, 6 s in. Three items came out, each with its own URL and title, rule v2, and depths 1.00, 0.93 and 0.36.
- **H2, Smashing Magazine's article index:** a 285 px card sat at the centre for 35 s. The page stayed in page mode at 8 % depth, and nothing was saved.

**Manual checks:** the earlier run (production, before these changes) is no longer enough. The definition of done lists what must run before merge.

**Backup:** Git history.

---

## 2026-11-25 — Spec review changes (#86)

**Who:** Habib; Samuel reviewed and requested changes.

**Why:** Samuel's review found two design gaps. (1) Any `<article>` at the centre was adopted, so a short card, comment or excerpt gave a normal page depth 1 at once. (2) Going back and then a `pushState` doesn't grow `history.length`, so that navigation looked like a rewrite. The code pull request (#87), built on this spec, had meanwhile changed R-13 after running the real code on the test page. This entry brings the spec to the version the code follows, so the decisions are reviewed here.

**What changed:**
- **Decision 9 (new), R-2 to R-4, R-12, goal:** article mode starts only when the site rewrites its URL while an `<article>` has been seen at the centre. Rejected: "only elements taller than the window" (the test page's first article is 718 px tall in an 800 px window).
- **Decision 6, R-10:** a navigation is a changed `navigation.currentEntry.key`, with `history.length` as the fallback. Checked from an isolated world on the test page: the key stays the same on rewrites and changes on `pushState`, on back, and on a `pushState` after going back, where `history.length` doesn't change.
- **Decision 7, R-13 (from #87):** each article takes the first URL no other article of the segment has taken. The earlier "most active time" rule saved article 1 under article 2's URL on the test page. A stale answer keeps each article's URL.
- **Requirements:** R-15 wording; R-16, articles held weakly; R-17 now names `parentElement`, `isConnected` and the entry key.
- **Known limitations:** updated.
- **`plan.md`:**
  - layout;
  - step 4, which now uses `noteUrl` and the new trigger;
  - step 6 harness;
  - pause wording (listeners removed);
  - risks.
- **`validation.md`:**
  - test rows;
  - harness H0, H0b, H1 and H2;
  - manual checks M10 to M12;
  - the changelog checkbox.

The BAC-49 "changed by BAC-78" notes (R-6, R-9, R-12, Decision 9, validation row 54) are in #87 with the code, like the other R-19 documents.

**Backup:** Git history.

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
