# BAC-94 – Extension redesign (popup, privacy page, toolbar icon): requirements

Linear: BAC-94 (Extension: popup, privacy page and toolbar icon redesign; assignee Habib, created 2026-12-15). Spec drafted by Habib from the design handoff in `docs/proposals/extension-redesign/README.md`. Samuel reviews it in the pull request before any code is merged.
Builds on: BAC-26 (extension skeleton, badge R-11, withdraw R-26), BAC-32 (sign-in, account switch, upload status, could-not-upload list), BAC-48 (privacy page, "Don't capture <host>", reminders), BAC-49 (own origins, Decision 10).
Companion: BAC-93 (dashboard redesign) uses the same tokens and fonts, so the extension and the dashboard look like one product.
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

## 1. Goal

The popup and the privacy settings page use the TopicTrail look (option A, approved by Habib on 2026-12-15) instead of browser-default styles, and the toolbar shows the TopicTrail mark instead of the WXT puzzle piece. The approved look is in `docs/proposals/extension-redesign/images/`.

This is a **presentation change**. What is captured, when, and how it is stored, synced and deleted stays as BAC-26, BAC-32, BAC-48 and BAC-49 specify.

Must never happen:
- A new permission, host permission or network request. Fonts are bundled; site icons are monograms, not favicons.
- A captured title, URL or host goes to the console, a URL, a notification or storage it didn't go to before.
- An existing sentence, accessible name or role changes, except the deliberate changes listed in "What the handoff missed" and Decision 3.
- Withdraw consent or Delete runs without its existing warning.
- A control can only be reached with a mouse, or loses its visible focus ring.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-94 | Why (browser-default styles, placeholder icon), scope, rules, four PRs, "done when". |
| `docs/proposals/extension-redesign/README.md` | The handoff: screens (§1), tokens (§2), constraints (§3), popup (§4), privacy page (§5), toolbar icon (§6), accessibility (§7), files (§8), delivery (§9), done when (§10). Where this spec differs, the spec wins. |
| `docs/proposals/extension-redesign/mockups/*.html` | Exact sizes, colours and spacing. Not runnable pages. |
| `extension/entrypoints/popup/App.test.tsx`, `ExcludeCurrentSite.test.tsx`, `entrypoints/privacy/PrivacyPage.test.tsx`, `lib/badge.test.ts` | The names, texts and roles the tests query (see "What the handoff missed"). |
| BAC-93 PR #162 (`dashboard/src/index.css`) | The same token values; the same `@fontsource` packages and weights. |

### What the handoff missed

Checked against `main` at `26296fe` (2026-12-15).

1. **Withdraw consent moves into the account menu, so five test lines can't find it.** `App.test.tsx` lines 110, 120, 126, 133 and 144 click `button 'Withdraw consent'` on the main screen. With the menu closed it isn't in the page. These tests open "Account menu" first (Decision 3).
2. **The email is no longer visible text in the popup.** It moves into the closed account menu. `App.test.tsx` line 182 (consent screen) and line 213 (main screen) use `getByText(ALICE.email)`, and line 183 looks for `Sign out` on the consent screen, which has no footer. These tests open the menu first.
3. **The privacy page would show the email twice.** The app bar shows the email, and the intro starts "Signed in as **email**". `PrivacyPage.test.tsx` line 73 uses `getByText(ALICE.email)`, which fails on two matches. R-17 moves "Signed in as" into the app bar (the words stay, visually hidden) and the intro keeps its other sentences unchanged.
4. **The consent sentences are matched one by one.** The mockup merges the consent date and two sentences into one paragraph, but `PrivacyPage.test.tsx` line 110 matches "Only while tracking is on, and never on excluded sites or pages listed below." exactly. Each sentence keeps its own element inside the paragraph (R-18).
5. **`setIcon` isn't in the fake browser.** WXT's fake throws "not mocked" for `action.setIcon`, so every test that reaches `updateBadge` would fail. R-21 sets the icon last and never lets it fail the badge update; the existing badge tests then pass unchanged, and the new icon tests give the fake a `setIcon` to watch.
6. **There is no `extension/CHANGELOG.md`.** The handoff says to use it "if the folder has one". It doesn't, so code changes are logged in this folder's `CHANGELOG.md` and the top-level one.
7. **Which `h1`?** The mockups use the wordmark as `h1` on the main screen but a screen title as `h1` elsewhere. R-4 makes the wordmark the `h1` only on the main screen, so every screen has exactly one `h1`.
8. **The popup can be taller than 600 px.** With an upload problem, a could-not-upload list and the site card, the main screen can exceed Chrome's popup limit. R-3 lets the content scroll under a fixed header.

## 3. In scope

Popup (all screens), the withdraw warning (popup and privacy page), the privacy settings page, the toolbar icon and its paused version, tokens and bundled fonts.

## 4. Out of scope

A dark theme. An orange "!" badge for sign-in or upload problems (the canvas's "Needs you"): it changes BAC-26 R-11 and needs its own requirement. Favicons. Any change to capture, sync, storage, consent or reminders.

## 5. Requirements

### Foundation

- **R-1 Tokens.** `extension/lib/ui/tokens.css` defines the handoff §2 tokens as custom properties on `:root` (the same values as the dashboard's BAC-93 tokens). Both entrypoints import it. Every new style uses the tokens.
- **R-2 Fonts.** Inter (400, 500, 600) and Space Grotesk (600, 700) are bundled from `@fontsource/inter` and `@fontsource/space-grotesk`, Latin subset only, imported in each entrypoint's `main.tsx`. No font URL on another host; `system-ui` is the fallback.
- **R-3 Popup frame.** `body` is 360 px wide on `--bg`, `color-scheme: light`. The header stays put and the content below it scrolls when the popup would be taller than 600 px.
- **R-4 Focus, motion and headings.** Every interactive element shows `outline: 2px solid var(--accent); outline-offset: 2px` on `:focus-visible`. Popup main actions are at least 44 px tall, privacy page controls at least 40 px. Under `prefers-reduced-motion` only colours change. Each popup screen has exactly one `h1`.
- **R-5 Icons and monograms.** Small inline SVG icons in `lib/ui/icons.tsx`, `aria-hidden="true"`. `lib/ui/Monogram.tsx` shows the first letter of a host on a colour picked from a fixed palette by a hash of the host; the same host always gets the same colour. White text on every palette colour has contrast ≥ 4.5:1.

### Popup

- **R-6 Header.** White, bottom border: the 26 px mark (`mark.svg`) and "TopicTrail" (Space Grotesk 17/700). On signed-in screens, an account button on the right: a 36 px `--ink` circle with the email's first letter, `aria-label="Account menu"`, `aria-expanded`, `aria-controls`. The signed-out and switch-account screens have no account button.
- **R-7 Account menu.** A disclosure (not an ARIA `menu`), so its items stay buttons. Panel under the button, width 250: "Signed in as" and the email, a divider, **Privacy settings** and **Sign out** (the existing actions), a divider, **Withdraw consent** in `--danger` (the existing warning). Escape, a click outside and focus moving out of it (Tab past the last item) close it, so the open panel never covers the focused control; on close by Escape, focus returns to the account button.
- **R-8 Status card.** A 40 px status tile (on: tint with an accent dot; paused: grey with a pause glyph), the title `Tracking is on` / `Tracking is paused` (16/600, still the `aria-live="polite"` element), the subtitle `Captures: …` from `scopeWords()`, and the switch: the existing `input type="checkbox" role="switch"` drawn as a 48×28 track and knob, with the visually hidden label "Track what I watch and read". Under a divider, the upload row: a check icon and `syncStatusText(...)` (`aria-live="polite"`).
- **R-9 Upload problem.** When `syncState.lastError` is set, the upload row becomes an amber box (`--warn-bg`, `--warn-ink`, a round `--warn-icon` "!") with the full `syncStatusText(...)`, the waiting-count sentence in 600 weight.
- **R-10 "This site" card.** Shown only when `ExcludeCurrentSite` has a host: the label "This site", a 28 px monogram, the host, and the sub-line "May be captured while tracking is on." (tracking on) or "Tracking is paused." (paused). Below, a full-width secondary button with a block icon, `Don't capture <host>`. The covered, at-limit, result and error texts stay as they are and show inside the card. The tab is still read once, through `activeTab`.
- **R-11 Could not upload.** `FailedItems` shows as `<details open>` inside the status card. The `summary` holds the level-2 heading `Could not upload (n)`, as a span with `role="heading" aria-level="2"` (an `h2` inside `summary` can be hidden from heading navigation by the summary's button role); the explanation sentence stays; each row shows `title (host)` on one line with an ellipsis and a `--danger` text button `Delete` with the existing `aria-label`; **Delete all** stays as a secondary button.
- **R-12 Footer.** At the bottom of the main screen: a primary **Open my library** link-button with an external-link icon, opening the dashboard with `browser.tabs.create({ url })`. `dashboardUrl()` moves from `PrivacyPage.tsx` to `lib/config.ts` unchanged; if it returns `null`, the button is hidden. Under it, **Privacy settings** (shield icon) on the left and **Sign out** (`--muted`) on the right, both quiet buttons with the existing actions. "Add a test item" stays, only when `import.meta.env.DEV`, as a small dashed button.
- **R-13 Signed out.** `h1` "Your trail of videos and pages, sorted by topic." (Space Grotesk 24/700), `You are signed out.` (`aria-live`), the existing notices in an amber `role="status"` box, a numbered list of three steps ("Sign in with Google", "Choose what may be captured", "Turn tracking on when you're ready") and "TopicTrail captures nothing until all three are done." Then the primary **Sign in with Google** button with a white "G" circle, `disabled={busy}` as today, and the error under it with `role="alert"`. The old explanation sentence is replaced by the list and the last line (Decision 2).
- **R-14 Consent.** `h1` "What may TopicTrail capture?" (20/700), `CONSENT_TEXT` unchanged, the fieldset with the legend "Allow capturing" as the small uppercase label, and two cards. Each checkbox's accessible name stays exactly `Videos` / `Articles and web pages`; the descriptions "YouTube videos you watch" and "Pages you read for a while" are separate elements linked with `aria-describedby`. The whole card is clickable through the label; a checked card has a 2 px accent border. **Agree** at the bottom, disabled until something is chosen.
- **R-15 Switch account and withdraw.** Both are full-popup `alertdialog`s: a 40 px amber tile with an icon (swap arrows / alert), the `h1`, the existing paragraphs unchanged (the second one `--muted`), and full-width stacked buttons. Switch: **Keep them** (primary, `autoFocus`), **Delete them** (secondary, `--danger` text), **Cancel** (quiet). Withdraw: **Cancel** (primary, focused), **Withdraw and delete** (secondary, `--danger` text); Escape cancels.

### Privacy settings page

- **R-16 Page chrome.** A white app bar with the mark, the wordmark and, on the right, "Signed in as" (visually hidden) and the email (13, `--muted`). Below it a `max-width: 1040px` row that wraps: a section nav (`nav aria-label="Sections"`) with in-page links to each section, and the content. The nav stacks above the content on narrow windows and is not sticky; the current section is highlighted with `--accent-tint` only if an `IntersectionObserver` is available.
- **R-17 Content.** `h1` "Privacy settings" (Space Grotesk 34/700) and the intro without its "Signed in as …" opening (moved to the app bar, What the handoff missed 3); the other intro sentences are unchanged. The `role="status"` and `role="alert"` lines stay in the DOM and take no space when empty.
- **R-18 Section cards.** One white card per section (radius 14, padding 20/22, 16 gap), in today's order and with today's `h2`s: Tracking (text left, switch right); What TopicTrail may capture (types as chips, the date and the two sentences in one `--muted` paragraph with one element per sentence, the outlined `--danger` **Withdraw consent** button, the inline warning); Excluded sites (a bordered list with the host, "Excluded by default" and "On this device only…" pills and a `Remove` text button; the remove `alertdialog` as an inline amber box; the add form with the label above a 40 px input and **Add site** beside it; the at-limit and fixed-paths sentences); When a video counts (a two-column grid of inputs, one column when narrow; **Save** primary, **Back to defaults** secondary); Reminders (text left, the select right, the hint under it); Your data in your account (text left, a secondary link-button "Open the TopicTrail dashboard" right, only when `dashboardUrl()` is set).
- **R-19 Sentences.** Apart from R-17's moved "Signed in as", every sentence, label and accessible name on the page stays exactly as today.

### Toolbar icon

- **R-20 Icon files.** `public/icon/{16,32,48,96,128}.png` are replaced by the green TopicTrail mark from the proposal; the grey version is added as `public/icon-paused/*.png`. The manifest still lists only `public/icon/`; no config change.
- **R-21 Icon by state.** `updateBadge` sets the green icon when tracking is on and the grey icon when it is paused, which `refreshBadge` already uses for no consent and signed out. The icon is set after the badge text and colour, and a failure to set it never stops the badge update. The "ON" badge text and the tooltip stay as BAC-26 R-11 and BAC-48 R-7 say; only the badge colour changes from `#1a7f37` to `#17694F`.

### Cross-cutting

- **R-22 Behaviour unchanged.** `App.tsx`'s screen order, `useExtensionState`, every `sendToBackground` call, `ExtensionStorage`, `ConsentManager`, `setTracking`, `ExcludeCurrentSite`'s logic and the `FailedItems` actions are unchanged. Only markup, styles and the additions above change.
- **R-23 Evidence.** Each code PR shows screenshots of every screen and state it changes, rendered from the real components with sample data: the popup at 360 px, the privacy page at 1280 and 600 px. No real account data.

## 6. Decisions

1. **Four code PRs, stacked on this spec** (handoff §9): (1) tokens, fonts, header, account menu, main screen, paused and problem states, could-not-upload; (2) sign-in, consent, switch-account and withdraw screens; (3) the privacy page; (4) the toolbar icon.
2. **New copy on the signed-out screen.** The `h1` and the three steps are new words, as the handoff allows. The old sentence ("Sign in to start. TopicTrail captures nothing until…") is replaced by the list and "TopicTrail captures nothing until all three are done." No test queries it.
3. **The deliberate test changes** are exactly those in "What the handoff missed" 1 and 2, plus the two below: open "Account menu" before Withdraw consent (5 lines), before reading the email (2) and before Sign out on the consent screen (1); on the main screen, close the menu again (Escape) after reading the email, so the test still clicks the footer's Sign out; on the privacy page, the "no dashboard address" test looks for no *dashboard* link instead of no link at all, because the section nav (R-16) always has in-page links. Every other existing test, including the badge tests (What the handoff missed 5), passes unchanged.
4. **The withdraw warning stays in the popup's menu and on the privacy page only.** It deletes data, so it doesn't sit next to everyday buttons (handoff §4.2).

## 7. Open questions

1. Does Samuel agree to four code PRs stacked on this spec (Decision 1)? Habib builds them and Samuel reviews.
2. The new signed-out copy (Decision 2): keep it, or change the words?
