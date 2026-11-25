# BAC-78 – Scroll depth per article on infinite-scroll pages: requirements

Linear: BAC-78 "Extension: article scroll depth per article on infinite-scroll pages (rule web-dwell-scroll-v2)" (assignee Habib). Samuel reviews this spec in the pull request before any code is written.
Builds on: BAC-7 (rule `web-dwell-scroll-v1`), BAC-9 (engagement probe), BAC-49 (article capture script), all merged.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

On a page that shows several articles one below the other (infinite scroll), each article is measured on its own: active dwell while the user is reading it, and scroll depth through that article rather than through the whole page. Each article is saved under its own URL and title. Pages with one article, or without any `<article>` element, keep working as they do today.

Must never happen: one article's reading time or depth credited to another article; an article saved under the URL or title of a neighbour; page body text read or sent; anything that BAC-49 forbids (its R-1 to R-5, R-8, R-16, R-22 stay in force).

## 2. The problem (tested 2026-11-25)

Test page: `https://www.iranintl.com/fa/202611232692`, in Chrome 1280×800, scrolled with the mouse wheel (Playwright scripts, see `CHANGELOG.md`).

| Observation | Effect on BAC-49 |
|---|---|
| The page appends the next articles while scrolling; `scrollHeight` grew from 16,478 to 23,751 to 33,364 px. | None by itself: the probe measures against the largest height seen, so depth never drops. |
| The site rewrites the URL with `history.replaceState` for each article (`history.length` stays 2). The first article (718 px tall) loses its URL at `scrollY` 400, while the middle of the screen is still inside it. | BAC-49 R-9 treats every new URL as a new page instance and drops the measurement, so **the article the user opened is never captured**. |
| Depth is `scrollY ÷ (page height − window height)`. The fourth article starts 46 % of the way down the page. | A new instance for it reaches **48 % depth after one wheel turn**: the 25 % minimum means nothing for any article after the first. |
| `document.title` follows the URL; `og:title`, `og:description` and `link[rel=canonical]` keep describing the first article. | Dwell spent finishing one article counts for the next URL, and with it the next title. |
| The page has 20 `<article>` elements: the real articles, teaser cards in the sidebar, and cards nested inside articles. | A fix can't take "the `<article>`"; it must pick the one being read. |

## 3. In scope

- Finding the article being read (the reading element) and measuring dwell and depth per reading element.
- Telling the site's own URL rewrites (`replaceState`) apart from navigation (`pushState`, back/forward).
- Choosing the URL and title saved for each article.
- Rule version `web-dwell-scroll-v2` and the documents that state the depth definition (BAC-7 R-7, class diagram, READMEs).

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Infinite-scroll pages without `<article>` elements | Known limitation (section 7); they behave as today |
| Infinite-scroll sites that use `pushState` for each article | Known limitation (section 7) |
| Changing the thresholds (30 s, 25 %, 30 s idle) | A later rule version after BAC-9's real-article checks |
| Viewport-centre attention weighting (FR-E) | Future work (BAC-7) |
| Server, API contract or schema changes | None needed: `ruleVersion` is a free string (max 50) |

## 5. Requirements

### The reading element

- **R-1** The reading element is the outermost `<article>` element that contains the point at the centre of the window (`elementFromPoint(innerWidth / 2, innerHeight / 2)`, then the outermost `article` among that element and its ancestors). If there is no element at that point or no `article` above it, there is no reading element at that moment.
- **R-2** The reading element is looked up on each 1 s tick and on each scroll the user makes, at most once per 250 ms.

### Instances

- **R-3** A page instance starts with no reading element. As long as it has none, it is measured as today (whole-page depth, BAC-49 R-9 for URL changes). This is **page mode**.
- **R-4** When a reading element is first found, the current instance adopts it and keeps its dwell so far; its depth is measured from then on against the element (R-6). This is **article mode**.
- **R-5** In article mode, when the reading element is a different element from the current instance's, the current instance is paused and the instance for that element becomes current: the one already kept for it, or a new one from zero. When there is no reading element (a gap, an advert, an overlay at the centre), the current instance stays current.

### Measuring (rule `web-dwell-scroll-v2`)

- **R-6** In article mode, the probe gets the element's geometry instead of the page's: position `max(0, −rect.top)`, window height, and height `rect.height` (`rect` = `getBoundingClientRect()`). The probe's own rules stay unchanged: only scrolls the user made raise the depth; depth is measured against the largest height seen; an element no taller than the window counts as 1 (BAC-7 R-7 applied to the article). In page mode the depth is computed as in `web-dwell-scroll-v1`.
- **R-7** Only the current instance accumulates active dwell. A paused instance counts as hidden (BAC-7 R-6): it adds nothing until it is current again.
- **R-8** An instance qualifies, and is sent, as in BAC-49 R-7 and R-10 to R-12: `activeDwellSeconds ≥ 30` and `scrollDepthRatio ≥ 0.25`; at most once per normalized URL per page load. A paused instance can't qualify (its values don't change).
- **R-9** All article events made after this change carry `ruleVersion = web-dwell-scroll-v2`, in both modes. The thresholds stay 30 and 0.25. Events already stored keep `web-dwell-scroll-v1`. The background sets the version itself and ignores the sender's (BAC-49 R-18), so it stores v2 from this version on.

### Navigation

- **R-10** A URL change is either a **rewrite** or a **navigation**. It is a navigation when `popstate` fired, or when `history.length` grew since the last check (`pushState`). Otherwise (same `history.length`, no `popstate`) it is a rewrite (`replaceState`). A `hashchange` that leaves the normalized URL the same changes nothing (as today).
- **R-11** A navigation ends every instance of the page (paused or current), drops their measurements, and starts a new instance in page mode, as BAC-49 R-9 does. It also counts as "after navigation" for the meta tags (BAC-49 R-13 to R-15).
- **R-12** In article mode, a rewrite ends nothing: the URL is noted for the current instance (R-13). In page mode, a rewrite to a different normalized URL starts a new instance, as today.

### What is saved for an article

- **R-13** Each instance takes the **first URL it is seen with that no other instance of the same segment has taken**: when it starts or becomes current, on each rewrite while it is current, and when it qualifies. While that URL is shown, the instance keeps the `document.title` shown with it. An instance without a URL of its own keeps measuring but is not sent until it gets one. The two orders seen on the test page:
  - The site switches to article 2's URL while article 1 is still being read: article 1 already has its URL from the start, and article 2 takes the new one when it becomes current.
  - Article 3 reaches the centre while the URL still shows article 2's, which article 2 has: article 3 waits and takes its own URL when the site switches about 250 px later.
- **R-14** The meta tags (`link[rel=canonical]`, `og:title`, `og:description`, `meta[name=description]`) are used only for the instance whose saved URL is the URL the page was loaded with, and only before any navigation (R-11). Every other instance uses `document.title` from R-13 and no description. BAC-49 R-13 to R-15 otherwise apply unchanged (normalization, lengths, no title means no capture).
- **R-15** A URL is sent at most once per page load (BAC-49 R-10): an instance whose URL was already sent, for example after a new segment, is not sent again.

### Memory and privacy

- **R-16** At most 20 instances are kept per segment; when a 21st is needed, the instance that was current longest ago is dropped with its measurement. Each instance's scroll samples are released with it (BAC-49 R-8). The URL and title noted under R-13 live only in the content script's memory and leave it only in the one capture message.
- **R-17** Besides what BAC-49 R-16 allows, the content script may read: `document.elementFromPoint` at the window centre, the `tagName` of that element and its ancestors, `getBoundingClientRect()` of the reading element, `history.length`, and `document.title` whenever R-13 notes a URL. It still reads no text inside the page (`textContent`, `innerText`, `innerHTML` and the rest of the BAC-49 R-16 list stay forbidden). Reading the reading element lives in `lib/webpage/page.ts` (BAC-49 R-20).
- **R-18** Development logs (BAC-49 R-23) may say which mode is active and when the reading element changes ("article 3 current"), never its URL or title.

### Documents and checks

- **R-19** Every place that states the depth definition or the rule version is updated: BAC-7 `requirement.md` R-7 (a note that v2 measures the article, v1 stays defined for old events), the class diagram's `EngagementDetector` rule if it names v1, `extension/README.md`, the BAC-9 PoC README if it states the rule. Changelogs in this folder and at the top level.
- **R-20** `npm run lint`, `compile`, `test` and `build` pass in `extension/` (CI).

## 6. Decisions (proposed; to be confirmed by Samuel in the pull request)

1. **Option A: depth per article element** (chosen by Habib, 2026-11-25). Rejected: B, measure from where the new URL began (no end point, so no depth ratio); C, ignore rewrites (later articles would never be captured).
2. **New rule version `web-dwell-scroll-v2`** (chosen by Habib, 2026-11-25). The depth definition changes, which BAC-49 Decision 9 says is a new version. Thresholds unchanged. Rejected: keep v1 as a "bug fix" (events before and after would mean different things under one name).
3. **The outermost `<article>` at the window centre** (R-1). The centre point skips sidebar cards; "outermost" skips cards nested inside an article. `<article>` is the HTML element for a self-contained composition and is what news sites and blogs use. Rejected: the tallest `<article>` on the page (a long article further down would win); text-length heuristics like Readability (they read page text, forbidden by BAC-39); a list of known sites (doesn't scale).
4. **The article is treated as the page** (R-6). Feeding the element's geometry into the unchanged probe keeps one depth formula and BAC-9's tested rules (user scrolls only, largest height, short content counts as 1). Rejected: "share of the article that has been on screen" (a second formula; the 20 % visible at load would count without any scroll).
5. **Switching articles pauses, it doesn't drop** (R-5, R-7). Scrolling back up to finish an article resumes its measurement. A limit of 20 keeps memory small (R-16).
6. **`history.length` tells a rewrite from a navigation** (R-10). It is readable from the content script without touching the page's own scripts (BAC-49 R-9), and `replaceState` doesn't change it. Rejected: the Navigation API's `navigationType` (cleaner, but whether its events reach a content script's isolated world for page-made `pushState` would need a spike; it can replace R-10 later without changing the other requirements).
7. **Each article takes the first free URL** (R-13; changed 2026-11-25 during implementation). The test site switches the URL a little *before* the user leaves one article and a little *after* the next article reaches the centre. Rejected: "the URL with the most active time", the first version of this decision. Running the real code on the test page showed that a reader who finishes article 1 after the early switch spends most of the time under article 2's URL, so article 1 was saved under article 2's URL and title, and article 2 was then never captured. Also rejected: "the URL when the article became current" (fails the late switch) and "the URL when it qualified" (fails the early switch). One URL per article on a segment means a measurement is never sent under a neighbour's URL. At worst it is not sent.
8. **Page mode stays as today** (R-3, R-12), only under the v2 name. Pages without `<article>` lose nothing.

## 7. Known limitations

- Infinite-scroll sites without `<article>` elements behave as today: the article the user opened is lost on the first rewrite and later articles get whole-page depth.
- Sites that use `pushState` for each article: every switch counts as a navigation (R-11), so measurements are dropped as today. Depth is still per article, so no article qualifies on fake depth.
- `history.length` stops growing at 50 entries in Chrome; after that, a `pushState` looks like a rewrite. In article mode this keeps measuring the element at the centre; in page mode a new URL still starts a new instance.
- A fixed overlay at the window centre (cookie banner, sticky video) hides the reading element; the current instance just stays current (R-5).
- R-13 assumes one URL per article. An `<article>` the site gives no URL of its own (for example an advert styled as an article that reaches the centre after an early switch) can take the next article's URL. That article then waits for a URL that never comes and is not captured. It is never captured under a wrong URL.
