# BAC-94 – Extension redesign: plan

Requirements: `requirement.md` (R-1 … R-23). Proof: `validation.md`. Design: `docs/proposals/extension-redesign/`.
Spec branch `habib/bac-94-spec`. Code in four PRs stacked on it (Decision 1), each on its own branch, each with an entry in this folder's `CHANGELOG.md` and the top-level `CHANGELOG.md` (there is no `extension/CHANGELOG.md`).
Every step ends with `npm run lint && npm run compile && npm test && npm run build` green in `extension/`. The only new dependencies are the two `@fontsource` packages.

## 1. Target layout

```
extension/
  lib/ui/tokens.css             new: tokens, base styles, .visually-hidden, focus ring, buttons, cards (R-1, R-3, R-4)
  lib/ui/icons.tsx              new: mark, check, alert, pause, shield, external-link, block, swap (R-5)
  lib/ui/Monogram.tsx (+ test)  new: host monogram and hash colour (R-5)
  lib/config.ts                 dashboardUrl() moved here from PrivacyPage.tsx (R-12)
  lib/badge.ts (+ test)         setIcon by state, brand badge colour (R-21)
  entrypoints/popup/
    main.tsx                    font and token imports (R-2)
    style.css                   popup component styles
    Header.tsx                  new: mark, wordmark, account button slot (R-6)
    AccountMenu.tsx             new: disclosure, replaces AccountBar.tsx (R-7)
    StatusCard.tsx              new: tile, title, switch, upload row, problem box (R-8, R-9)
    MainScreen.tsx              cards and footer (R-10 to R-12)
    ExcludeCurrentSite.tsx      card markup, trackingPaused prop for the sub-line (R-10)
    FailedItems.tsx             details/summary inside the status card (R-11)
    SignInScreen.tsx, ConsentScreen.tsx, AccountSwitchWarning.tsx (R-13 to R-15)
  components/WithdrawWarning.tsx  restyled; same props (R-15)
  entrypoints/privacy/
    main.tsx                    font and token imports (R-2)
    privacy.css                 new: page styles (R-16 to R-18)
    PrivacyPage.tsx             chrome, nav, cards; dashboardUrl from config (R-16 to R-19)
  public/icon/*.png             replaced (R-20)
  public/icon-paused/*.png      new (R-20)
```

## 2. Steps

### PR 1: foundation and main screen (R-1 to R-12, R-22), about 4 h
1. Add `@fontsource/inter` and `@fontsource/space-grotesk`; import the Latin files for 400/500/600 and 600/700 in the popup's `main.tsx` (the privacy page gets them in PR 3). Record the `.output/chrome-mv3` size before and after (validation M1).
2. `lib/ui/tokens.css`, `icons.tsx`, `Monogram.tsx` with tests.
3. `Header.tsx` and `AccountMenu.tsx` (state in the header; Escape and outside click close; focus back to the button on Escape). Delete `AccountBar.tsx`; the consent screen uses the header with the menu.
4. `StatusCard.tsx`; `MainScreen.tsx` with the site card, `FailedItems` inside the status card, and the footer. Move `dashboardUrl()` to `lib/config.ts` and import it in `PrivacyPage.tsx` (no other privacy change yet).
5. `ExcludeCurrentSite` gets `trackingPaused` for its sub-line and card markup; its texts and logic stay.
6. Deliberate test changes (Decision 3): open "Account menu" before Withdraw consent (5 lines), before the email (2) and before Sign out on the consent screen (1). New tests for the menu and the card.
7. Screenshots: main (on), paused with a problem and a could-not-upload item, the menu open, the site card excluded, the consent screen's header and menu.

### PR 2: the other popup screens (R-13 to R-15), about 2 h
1. `SignInScreen.tsx`: header without account button, the new `h1`, steps and button.
2. `ConsentScreen.tsx`: cards with `aria-describedby` descriptions and the label overlay.
3. `AccountSwitchWarning.tsx` and `WithdrawWarning.tsx`: tile, `h1`/`h2`, stacked buttons (the privacy page's inline version sits side by side via its own CSS in PR 3).
4. New tests: checkbox names and descriptions, the signed-out copy.
5. Screenshots: signed out (plain and with the session-expired notice), consent (empty and one chosen), switch account, withdraw warning.

### PR 3: privacy page (R-16 to R-19), about 3 h
1. Fonts and tokens in the privacy `main.tsx`; `privacy.css`.
2. `PrivacyPage.tsx`: app bar, section ids and nav (with an optional `IntersectionObserver` highlight), cards, chips, pills, inline amber boxes. Every sentence stays; "Signed in as" moves to the app bar.
3. Screenshots at 1280 and 600 px: full page, the remove confirmation, the withdraw warning, no consent, signed out.

### PR 4: toolbar icon (R-20, R-21), about 1 h
1. Copy the proposal's `icons/on/*.png` over `public/icon/*.png` and `icons/paused/*.png` to `public/icon-paused/`.
2. `updateBadge`: `setIcon` with the on or paused paths, last and inside a `try` (What the handoff missed 5); badge colour `#17694F`.
3. Badge tests: new tests for the on, paused, no-consent and signed-out icons, a failing `setIcon`, and that the paths exist in `public/`.
4. Screenshot: the icon files at their sizes, and the toolbar in Chrome (manual check M4).

## 3. Risks

- **Popup height.** Chrome cuts popups at 600 px. The content area scrolls under the header (R-3); PR 1's screenshot of the paused-with-problem state checks the tallest common case.
- **Fonts in the bundle.** About 100 KB of `woff2` in the extension package. It doesn't download anything, so the cost is install size only.
- **Stacked PRs.** Merging the stack follows the repository's notes: retarget each PR to `main` after the one below merges; never delete a branch that a PR is based on.
