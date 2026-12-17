# BAC-94 – Extension redesign: validation

How to prove each requirement in `requirement.md`. Vitest (jsdom, WXT's fake browser) covers components and pages. Manual checks in Chrome cover the real popup, the toolbar and the network.

## 1. Commands (same as CI)

```
cd extension
npm run lint
npm run compile
npm test
npm run build
```

`build` also runs `scripts/check-production-build.mjs`.

## 2. Automated tests

### Existing tests

Every existing test in `App.test.tsx`, `ExcludeCurrentSite.test.tsx`, `PrivacyPage.test.tsx` and `badge.test.ts` passes. The only changes are those in Decision 3, and each PR that makes one says so. (R-8, R-10, R-11, R-14, R-15, R-19, R-22)

### `lib/ui/Monogram.test.tsx`

| Test | Requirement |
|---|---|
| The letter is the upper-case first letter of the host without `www.`; an empty host gives "?" | R-5 |
| The same host gives the same colour twice; the element is `aria-hidden` | R-5 |
| White on every palette colour has contrast ≥ 4.5:1 (computed in the test) | R-5 |

### `entrypoints/popup/App.test.tsx` (new)

| Test | Requirement |
|---|---|
| The account button is named "Account menu" with `aria-expanded="false"`; clicking it shows the email, Privacy settings, Sign out and Withdraw consent and sets `aria-expanded="true"` | R-6, R-7 |
| Escape closes the menu and focuses the account button; a click outside closes it | R-7 |
| Tabbing past the last menu item closes the menu (`aria-expanded="false"`) | R-7 |
| Sign out in the menu sends `sign-out`; Privacy settings opens `privacy.html` | R-7 |
| The main screen has exactly one `h1` | R-4 |
| Open my library opens `dashboardUrl()` in a tab when it is set, and is absent when it isn't | R-12 |
| With `lastError` set, the waiting sentence is in a `strong` and the problem text follows it | R-9 |
| The could-not-upload list is an open `details` and still has the `h2` | R-11 |
| Signed out: the `h1` is "Your trail of videos and pages, sorted by topic." and the three steps are listed | R-13 |
| Consent: each checkbox's name is exactly `Videos` / `Articles and web pages` and its description is "YouTube videos you watch" / "Pages you read for a while" | R-14 |
| Switch account and withdraw are `alertdialog`s with an `h1` and the existing focus | R-15 |

### `entrypoints/popup/ExcludeCurrentSite.test.tsx` (new)

| Test | Requirement |
|---|---|
| The card shows the host and "May be captured while tracking is on." when tracking is on, "Tracking is paused." when paused | R-10 |

### `lib/config.test.ts` (new)

| Test | Requirement |
|---|---|
| `dashboardUrl()` keeps today's behaviour: http(s) only, `null` when unset or invalid | R-12 |

### `entrypoints/privacy/PrivacyPage.test.tsx` (new)

| Test | Requirement |
|---|---|
| The section nav has a link to each section `id`, in order | R-16 |
| The email appears once, in the app bar, with "Signed in as" | R-16, R-17 |
| The `h2` list is unchanged (existing test) | R-18 |

### `lib/badge.test.ts`

| Test | Requirement |
|---|---|
| Tracking on: `setIcon` with `/icon/` paths and badge colour `#17694F` | R-21 |
| Paused, no consent and signed out: `setIcon` with `/icon-paused/` paths and no badge text | R-21 |
| A `setIcon` that throws doesn't stop the badge text | R-21 |
| Every icon path exists in `public/` | R-20 |

## 3. Manual checks

Done in Chrome with `npm run dev` (development build) before each PR is marked ready.

| # | Steps | Expected | Requirements |
|---|---|---|---|
| M1 | `npm run build` on the spec branch and on PR 1; compare `.output/chrome-mv3` size. | Growth is the font files (about 100 KB `woff2` plus fallbacks) and a few KB of JS and CSS. | R-2 |
| M2 | Open the popup and the privacy page with DevTools' Network panel open; use every control. | No request to a new host; no font or image request outside the extension. | R-2, R-5 |
| M3 | Sign in, consent, toggle tracking, open the account menu with the keyboard (Tab, Enter, Escape), exclude a site, withdraw and cancel. | Everything works as before; focus is always visible; Escape returns focus to the account button. | R-4, R-7, R-22 |
| M4 | Toggle tracking and watch the toolbar. | Green mark with "ON" while tracking; grey mark without a badge when paused, without consent or signed out. | R-20, R-21 |
| M5 | Fill the could-not-upload list and set an upload problem (offline). | The popup stays within 600 px; the content scrolls under the header. | R-3, R-9, R-11 |
| M6 | Open the privacy page at 1280 px and at 600 px. | Nav beside the content at 1280, above it at 600; no horizontal scroll; the video-rule inputs in one column at 600. | R-16, R-18 |
| M7 | Compare `manifest.json` in `.output/chrome-mv3` with `main`'s. | Same permissions and host permissions. | R-22 |

## 4. Evidence in the PRs (R-23)

Each code PR embeds screenshots rendered from the real components with sample data (no real account), committed under `docs/specs/BAC-94-extension-redesign/screenshots/`: the popup at 360 px; the privacy page at 1280 and 600 px.

## 5. Traceability

| Requirement | Proven by |
|---|---|
| R-1, R-2 | M1, M2; code review |
| R-3 | M5 |
| R-4 | App test (one `h1`), M3 |
| R-5 | Monogram tests, M2 |
| R-6, R-7 | App tests (menu), M3 |
| R-8, R-9 | Existing App tests, new problem-box test |
| R-10 | Existing ExcludeCurrentSite tests, new sub-line test |
| R-11 | Existing could-not-upload test, new details test |
| R-12 | App and config tests |
| R-13 to R-15 | Existing App tests, new screen tests |
| R-16 to R-19 | Existing PrivacyPage tests, new nav and email tests, M6 |
| R-20, R-21 | Badge tests, M4 |
| R-22 | All existing tests, M3, M7 |
| R-23 | The PR descriptions |
