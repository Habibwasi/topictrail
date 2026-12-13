# BAC-93 – Dashboard redesign: plan

Requirements: `requirement.md` (R-1 … R-50). Proof: `validation.md`.
Estimate: 51 h. One branch, `samuel/dashboard-redesign` from `main`; the spec, the prototype and the code are commits on it, and it becomes one pull request at the end (R-50). No interim pull requests.
Each code step ends with `npm run lint && npm run compile && npm test` green in `dashboard/`. No router package, state library, UI kit, icon package or web font (R-37).

## 1. Target layout

```
docs/specs/BAC-93-dashboard-redesign/
  requirement.md, plan.md, validation.md, CHANGELOG.md
  prototype/             step 3: index.html (clickable, synthetic data) and frames/NN-name-{desktop,mobile}-{light,dark}.png
  references/            step 2: screenshots of public pages of shipped products, with a README naming each source
  baseline/              step 1: the audit, its screenshots and numbers for main at af8bb50

dashboard/harness/       dev-only, never part of the build
  vite.harness.config.ts   swaps ./firebase for a fake signed-in user, answers /v1/* with synthetic JSON
  fake-firebase.ts, data.mjs
  shoot.mjs              every state as a screenshot at both sizes and themes, axe-core scan, layout numbers
  measure.mjs            row counts, timings, layout shift
  size.mjs               build size against R-37
  flow.mjs               the real-flow script (step 12)

dashboard/src/
  index.css              tokens, both themes, focus styles, phone layout (R-32 to R-36, R-42 to R-45)
  theme.ts               new: read, apply and store the theme choice (R-35)
  view.ts                new: view name from and to location.hash (R-11), page title (R-12)
  App.tsx                top bar, account control, hash views, list paging, filter, topic names (R-10 to R-23)
  AccountMenu.tsx        new: email, theme choice, Sign out (R-10, R-35)
  SearchForm.tsx         one field, Clear, Escape, "/" (R-14); mode switch shown during a search (R-15)
  ItemRow.tsx            row with title link, meta line, delete control (R-17, R-18, R-22, R-23)
  items.ts               loadItems(idToken, { cursor, contentType }) → { items, nextCursor }; optional
                         contentType, engagementScore, topicIds in the guard (R-18, R-20, R-21)
  days.ts                new: day heading for a capture time (R-19)
  TopicsPage.tsx         topic rows, two-column topic page, Summary and Items switch (R-24, R-25)
  SummaryPanel.tsx       notice first, one status line, sources once (R-26, R-27)
  PrivacyPage.tsx        settings layout, danger buttons, default sites folded (R-29 to R-31)
  ConfirmDialog.tsx      danger style for a destructive confirm button (R-30)
  icons.tsx              new: six inline SVG glyphs (R-34)
  *.test.ts(x)           updated and new cases (validation.md section 2)
dashboard/index.html     icon link (R-12)
dashboard/README.md      rewritten sections for navigation, library, search, topics, privacy, theme, harness
dashboard/CHANGELOG.md   entry
```

## 2. Steps

1. **Baseline into the repo (2 h).** Copy the harness used for the audit into `dashboard/harness/` and the audit with its screenshots and numbers into `baseline/`. Add `playwright` and `axe-core` as `devDependencies`. Exclude `harness/` from the production build and keep it inside lint. Re-run `shoot.mjs` and `measure.mjs` on `main`'s code once from the repo so the baseline numbers in `requirement.md` are reproducible (R-37, R-39, R-40).
2. **Reference capture (1 h).** Save screenshots of public pages of two shipped products that do the same job (find a saved thing again) at 1440x900 and 390x844 into `references/`, no sign-in: Raindrop.io (home page and its "Search" help page) and Readwise Reader (product page). `references/README.md` records for each what was looked at, what is adopted and what is rejected. Captured on 2026-12-13; this step moves them into the repo.
3. **Clickable prototype (10 h).** One local HTML page with React and the harness's synthetic data, no real account and no network. It implements R-10 to R-36 as proposed in `requirement.md` section 6. Every state of `validation.md` section 3 is a numbered, named frame that can be opened directly (`index.html#frame=07-search-results`) and is saved as a PNG at both sizes in both themes. Nothing planned for later appears in it (Decision 7). All visible text goes through the wording rules of R-6: existing texts unchanged, new ones short and plain. Before it goes to Samuel: the screenshot gate of step 13 on every frame, one pass against the reject list, and the fixes from both.
4. **Samuel locks a revision (Samuel; no build time).** Samuel answers the seven decisions and reviews the frames. Changes go in as new prototype revisions. The revision he approves gets a tag (`bac-93-prototype-rN`) and an entry in this spec's change log; decisions that differ from the proposal are recorded in `requirement.md` section 6 as dated revisions with the old wording struck through, and R-numbers, this plan and `validation.md` are updated together. No code before this (R-49).
5. **Spec from the locked revision (2 h).** Dump the computed styles of the locked frames (font, size, colour, padding, radius, box) into `prototype/SPEC.md`. If a token differs from R-32 or R-33, update the requirement with a dated note. This file is what the implementation is compared with.
6. **Slice 1, tokens and page frame (5 h).** `index.css` tokens for both themes, focus styles, phone breakpoints; `theme.ts`; `view.ts` with `location.hash` and `hashchange` (no `pushState`); the top bar and `AccountMenu`; page titles; the icon link; the signed-out page. Tests: hash to view and back, unknown hash, back and forward, sign-out resets the hash, page title per view, theme stored and removed, no other storage key, the marker-query leak test extended to the hash and the title (R-1, R-10 to R-13, R-35).
7. **Slice 2, rows and library list (7 h).** `ItemRow` with the title link, meta line and delete control; `days.ts` and day headings; `loadItems` with `cursor` and `contentType`; "Load more" and the filter in `App`; topic names from `GET /v1/topics` after the list. The request counter that guards late answers covers the new requests. Tests: row with and without each optional field, non-web URL as text, long title, day headings across midnight and a year change (fixed time zone as in `vitest.config.ts`), paging with a duplicate id and a `422`, each filter value, filtered empty text, topic request failing, `null` topic name, account switch dropping topic names (R-17 to R-23).
8. **Slice 3, search (3 h).** `SearchForm` with the hidden label, one Clear, `Escape` and `/`; the mode group shown only during a search; re-run on mode change. Every BAC-60 test still passes with the selectors it needs changed (R-14 to R-16).
9. **Slice 4, topics and summary (6 h).** Topic rows; the two-column page and the phone switch; notice first, one status line, sources once. Every BAC-61 test for the notice, sources, Expand, Generate and polling still passes (R-24 to R-28, R-4).
10. **Slice 5, privacy page (4 h).** Settings layout; danger style in the page and in `ConfirmDialog`; default sites folded; Sign out removed from the Account section. Every BAC-59 test still passes with the selectors it needs changed (R-29 to R-31, R-5).
11. **Render matrix and comparison (3 h).** After each slice, `shoot.mjs` renders every state at both sizes in both themes. Differences from the locked frames are listed in `prototype/COMPARISON.md` as blocker, major or minor with the file and line that causes each; blockers and majors are fixed, deliberate differences are kept with a reason. `measure.mjs` and `size.mjs` run on the production build (R-37 to R-40, R-47, R-49).
12. **Real-flow script (2 h).** `flow.mjs` drives the built app in a browser against the synthetic API: sign in, scan the list, load more, filter, search, change mode, open a topic from a row, read the summary, expand it, open Privacy, add a site, cancel and confirm a dialog, delete an item, switch theme, go back and forward, sign out. It fails on any console error, any request to another origin, any hash other than the three view names, any storage key other than `topictrail-theme`, or a page title that contains the marker query or a topic name. Then the manual checks of `validation.md` section 5 on the local Docker stack with the real API.
13. **Screenshot gate and blind review (3 h).** The gate checks every frame for sideways scroll, controls past the screen edge, script errors, text under AA contrast, controls under 24px and missing text alternatives, and warns on touch targets under 44px, more than six font sizes, more than three radii and motion without a reduced-motion branch. Then a blind review: reviewers who did not build the page score unlabelled screenshots of the new screens, the baseline screens and the reference products side by side on hierarchy, type, colour and contrast, spacing, states, consistency, task fit and distinctiveness. Fixes that two reviewers agree on, or any concrete defect, are applied and the round repeated, at most three rounds. A request to add something is first answered by removing something if that solves the same complaint. Scores and fixes per round go into `prototype/REVIEW.md`.
14. **Docs (2 h).** `dashboard/README.md`; `dashboard/CHANGELOG.md`; the top-level `CHANGELOG.md`; dated notes in the BAC-59 (R-9, R-13), BAC-60 (R-1, R-4), BAC-61 (R-2, R-6, R-9, Decision 4) and BAC-65 (Decision 2) specs, each pointing here; `OVERVIEW.md` if files moved; `validation.md` section 6 filled in.
15. **One pull request (Habib's review).** `gh pr create` from `samuel/dashboard-redesign` into `main` with what changed and why, the before and after screenshots, the size and timing table and the list of rules changed in other specs. CI (lint, tests, build for all three folders) must be green. Habib runs his check and merges; the branch is deleted.
16. **Deploy (1 h).** After the merge, from `main`: `npm ci`, `npm run build` with the `topictrail` web config, `firebase deploy --only hosting` (`dashboard/README.md`, "Deploying"). Check the response headers and the API 404 as that section says, sign in on `https://topictrail.web.app`, and run manual checks M1 to M4 there. This also puts the backup note of BAC-59 R-32 online and closes BAC-90. Rollback: Firebase console, Hosting, release history.

## 3. Risks

| Risk | Handling |
|---|---|
| Samuel's answers differ from the proposed decisions after the prototype is built | Each decision maps to named requirements; the prototype is cheap to change and no code exists before step 4 |
| Tests find elements by role and name, and many names move (Topics button to a link, "Delete" to "Delete <title>", "Open source" gone) | Change selectors slice by slice; a test is rewritten only where this spec changes its rule (R-48); the count of tests per earlier requirement is compared before and after |
| The hash or the page title leaks content by accident (a topic id in a hash, a topic name in a title) | The marker-query test covers hash, title and storage (step 6); `flow.mjs` fails on any hash outside the three names (step 12) |
| `location.hash` adds history entries that the BAC-60 test treats as a leak | The test checks for the marker and for `pushState`/`replaceState` calls; hash changes call neither and never carry the marker. The test's wording in BAC-60 `validation.md` gets a dated note |
| The second request (`/v1/topics`) slows the first view or fails | Sent after the list, never awaited by it; failure shows rows without a topic (R-22); R-39 measures it |
| Two themes double the states to check | The render matrix is scripted; axe-core and the contrast check run on both themes (R-41, R-42) |
| The CSS grows past the budget | `size.mjs` runs after every slice (R-37) |
| Playwright in `devDependencies` slows CI's `npm ci` | The browser download is not part of `npm ci`; CI does not run the harness. If install time grows by more than a minute, move the harness's packages to `dashboard/harness/package.json` |
| One large pull request is hard to review | Commits follow the slices; the pull request text lists them, and the before and after frames show each screen |
| A stored theme value is tampered with | Any value other than `light` or `dark` is treated as "System" and removed (R-35) |

## 4. Settled questions

None yet. The seven decisions in `requirement.md` section 6 are proposed and wait for Samuel's answer.
