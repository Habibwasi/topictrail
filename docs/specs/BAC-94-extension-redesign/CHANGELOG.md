# BAC-94 – Extension redesign: change log

## 2026-12-16 — PR 1 review fixes: account menu focus, failed-items heading

**Who:** Habib.

**Why:** Samuel's review on #166: tabbing past the last item in the account menu left the panel open over the control that then had focus (WCAG 2.4.11, M3), and an `h2` inside `<summary>` can be hidden from heading navigation in Chrome with NVDA.

**What changed:**
- `AccountMenu.tsx`: the menu closes when focus moves to a control outside it. New App test: tab out of the open menu and `aria-expanded` is `false`.
- `FailedItems.tsx`: the heading is a span with `role="heading" aria-level={2}`; `style.css` follows. The existing heading tests pass unchanged.
- `requirement.md` R-7 and R-11 and `validation.md` say so.

## 2026-12-15 — PR 4: toolbar icon

**Who:** Habib.

**Why:** BAC-94 plan, PR 4 (R-20, R-21).

**What changed:** `extension/public/icon/*.png` replaced by the green TopicTrail mark; grey version added as `public/icon-paused/*.png`. `lib/badge.ts` sets the icon by state, last and never fatal, and uses the brand badge colour `#17694F`. `requirement.md` (What the handoff missed 5, R-21, Decision 3), `plan.md` and `validation.md` now say the existing badge tests stay unchanged: WXT's fake browser has no `setIcon`, so the code tolerates a failing icon instead of every test mocking it. Screenshot in `screenshots/pr4-icons.png`.

**Backup:** Git history.

## 2026-12-15 — PR 3: privacy settings page

**Who:** Habib.

**Why:** BAC-94 plan, PR 3 (R-16 to R-19).

**What changed:** `entrypoints/privacy/PrivacyPage.tsx` (app bar, section nav, one card per section; logic unchanged), new `privacy.css`, fonts and tokens in the privacy `main.tsx`. "Signed in as" and the email moved to the app bar; every other sentence is unchanged. One deliberate test change: the "no dashboard address" test now looks for no *dashboard* link, since the section nav always has in-page links; `requirement.md` Decision 3 lists it. Screenshots in `screenshots/pr3-*.png`.

**Backup:** Git history.

## 2026-12-15 — PR 2: sign-in, consent, switch-account and withdraw screens

**Who:** Habib.

**Why:** BAC-94 plan, PR 2 (R-13 to R-15).

**What changed:** `SignInScreen.tsx` (new title and three steps, Decision 2), `ConsentScreen.tsx` (choice cards; the descriptions are linked with `aria-describedby`, so the checkbox names stay), `AccountSwitchWarning.tsx` and `components/WithdrawWarning.tsx` (tile, title, stacked buttons; same props, texts and focus). No existing test changed. Screenshots in `screenshots/pr2-*.png`.

**Backup:** Git history.

## 2026-12-15 — PR 1: tokens, fonts, header, account menu and main screen

**Who:** Habib.

**Why:** BAC-94 plan, PR 1 (R-1 to R-12, R-22).

**What changed:** New `extension/lib/ui/` (tokens, icons, monogram). The popup has the new header, the account menu (replaces `AccountBar.tsx`), the status card with the switch, upload row, problem box and could-not-upload list, the "This site" card and the footer with Open my library. `dashboardUrl()` moved from `PrivacyPage.tsx` to `lib/config.ts`. Fonts bundled from `@fontsource` (Latin only). Deliberate test changes (Decision 3): eight `App.test.tsx` lines open the account menu first, and one closes it again before the footer's Sign out. Screenshots in `screenshots/pr1-*.png`.

**Backup:** Git history.

## 2026-12-15 — Spec drafted from the design handoff

**Who:** Habib.

**Why:** BAC-94: the popup and the privacy page use browser-default styles and the toolbar shows the WXT puzzle piece. Option A of the extension redesign was approved on 2026-12-15 and handed over in `docs/proposals/extension-redesign/`.

**What changed:** New `requirement.md` (R-1 to R-23, four decisions, two open questions), `plan.md` (four code PRs) and `validation.md`. Checked against `main` at `26296fe`: the handoff missed that Withdraw consent, the email and Sign out move out of tests' reach into the account menu, that the privacy page would show the email twice, that the consent sentences are matched one by one, and that the badge tests need a `setIcon` mock.

**Backup:** Git history.
