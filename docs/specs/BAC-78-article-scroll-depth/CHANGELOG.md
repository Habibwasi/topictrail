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

## 2026-11-25 — Spec written

**Who:** Habib; Samuel reviews in the pull request.

**Why:** Testing `https://www.iranintl.com/fa/202611232692` in Chrome (Playwright, mouse-wheel scrolling) showed that BAC-49 can't capture articles on infinite-scroll news pages. The site rewrites the URL with `history.replaceState` for each article, so the article the user opened lost its measurement after 400 px, and later articles reached 25 % depth after one scroll because depth was measured against the whole page. `document.title` follows the URL; `og:title` and the canonical link stay on the first article; the page has 20 `<article>` elements, including sidebar and nested cards.

**What changed:** New `requirement.md` (R-1 to R-20, eight decisions, known limitations), `plan.md` and `validation.md`. Option A (depth per article element) and rule version `web-dwell-scroll-v2` chosen by Habib on 2026-11-25. No code, API or schema change yet.

**Backup:** Git history.
