# Extension redesign (popup, privacy page, toolbar icon): handoff for the coding agent

**Who:** Habib (option A chosen 2026-12-15).
**Status:** proposal, approved by Habib. Put this folder at `docs/proposals/extension-redesign/` and work spec-driven as `AGENTS.md` says (see §9).
**Scope:** `extension/` only. This is a **visual redesign**: no change to what is captured, when, or how it is stored and uploaded. No new permissions and no new network requests.
**Companion:** `docs/proposals/library-redesign/` (the dashboard). Both use the same design tokens, so the extension and the dashboard look like one product.

---

## 1. What we are building

| Screen | File today | Picture |
|---|---|---|
| Popup, tracking on (main) | `entrypoints/popup/MainScreen.tsx` | `images/A-popup-main.png` |
| Popup, paused / upload problem / could-not-upload list | same | `images/A-popup-paused-problem.png` |
| Popup, account menu open | `AccountBar.tsx` → new `AccountMenu.tsx` | `images/A-popup-account-menu.png` |
| Popup, signed out | `SignInScreen.tsx` | `images/A-popup-signed-out.png` |
| Popup, choose what to capture | `ConsentScreen.tsx` | `images/A-popup-consent.png` |
| Popup, switch account | `AccountSwitchWarning.tsx` | `images/A-popup-switch-account.png` |
| Withdraw warning (popup and privacy page) | `components/WithdrawWarning.tsx` | styled like the switch-account screen, §4.6 |
| Privacy settings page | `entrypoints/privacy/PrivacyPage.tsx` | `images/A-privacy-page.png` |
| Toolbar icon (last PR, optional) | `public/icon/*.png`, `lib/badge.ts` | `images/toolbar-icon.png`, `icons/` |

Live canvas (the source of truth for how it looks): https://claude.ai/artifact/NFh7UqE4PtnZZmCgRvyLwM. Only the **"Option A"** row, the A artboard and the toolbar icon artboard apply. B and C are rejected options.

**Today, for comparison.** `images/current-popup-approx.png` is a re-creation of what `MainScreen` renders now (browser-default styles), and `images/current-toolbar-icon.png` is the WXT placeholder puzzle piece shipped in `public/icon/`.

**Main popup (A)**
![A main](images/A-popup-main.png)

**Paused, with an upload problem and a could-not-upload item**
![A paused](images/A-popup-paused-problem.png)

**Account menu open**
![A menu](images/A-popup-account-menu.png)

**Signed out / choose what to capture / switch account**
![signed out](images/A-popup-signed-out.png) ![consent](images/A-popup-consent.png) ![switch](images/A-popup-switch-account.png)

**Privacy settings page**
![privacy](images/A-privacy-page.png)

**Toolbar icon**
![icon](images/toolbar-icon.png)

`mockups/*.html` hold the exact markup and inline styles behind each picture. **They are not runnable pages** (they need the design canvas runtime). Read them for sizes, colours and spacing. Don't copy them into the extension.

### Read the mockups correctly: words win over pictures

Some words in the pictures are shorthand. **Keep the existing strings wherever a test or a spec uses them** (§3). In particular:

- Main card title: render **"Tracking is on"** / **"Tracking is paused"** (the existing `aria-live` text), not "Capturing" / "Paused". Subtitle: **"Captures: …"** from `scopeWords()`, not "Videos and web pages".
- Upload row: render `syncStatusText(pendingCount, syncState)` exactly ("Nothing is waiting to be uploaded." and so on), not "All uploaded · 0 waiting".
- "This site" card sub-line: "May be captured while tracking is on." when tracking is on, and "Tracking is paused." when paused. The mockup's "Captured once you've watched a while" is not accurate for web pages.
- Item counts, emails, dates and site names are sample data. `[SHARE]`, `[SECONDS]` and `[INTERVAL]` on the privacy page stand for the real stored values.

---

## 2. Design tokens and base styles

Create **`extension/lib/ui/tokens.css`** and import it from both `entrypoints/popup/main.tsx` and `entrypoints/privacy/main.tsx`. Replace `entrypoints/popup/style.css` with real component styles (or CSS modules), and add the same for the privacy page.

| Token | Value | Use |
|---|---|---|
| `--bg` | `#F6F7F5` | popup body, privacy page background |
| `--surface` | `#FFFFFF` | cards, header |
| `--ink` | `#14201B` | primary text, avatar |
| `--ink-2` | `#2E3B35` | secondary text |
| `--muted` | `#5B6B63` | meta text (≥ 4.5:1 on `--bg` and white) |
| `--border` | `#E2E6E3` | card borders, dividers |
| `--border-strong` | `#D5DCD8` | inputs, secondary buttons |
| `--accent` | `#17694F` | primary button, switch on, logo |
| `--accent-hover` | `#0F4D3A` | hover |
| `--accent-tint` | `#E3F0EA` | status tile, chips, active nav item |
| `--warn-bg` / `--warn-ink` | `#FFF6E5` / `#5C4A12` | upload problem box |
| `--warn-icon` | `#C2410C` | problem icon |
| `--danger` | `#B42318` | Delete, Remove, Withdraw consent text |
| `--danger-border` | `#E7B4AE` | Withdraw consent outline |
| `--switch-off` | `#C3CCC7` | switch track when off |

**Type:** Inter 400/500/600 for the body, and Space Grotesk 600/700 for the wordmark and screen headings. **Bundle them** with `@fontsource/inter` and `@fontsource/space-grotesk`, Latin subset only, imported in each entrypoint's `main.tsx`. No Google Fonts URL: the extension must make no new network requests. `system-ui` is the fallback.

Sizes: wordmark 17/700, screen heading 20–24/700, card title 16/600, body 13–14, small labels 12/600 uppercase with letter-spacing .06em.

**Shape:** cards have radius 14, padding 16, 1px `--border`. Buttons are 44px tall (40 on the privacy page) with radius 10. The switch is 48×28 with a 22px knob. The focus ring is `outline: 2px solid var(--accent); outline-offset: 2px` via `:focus-visible` on every interactive element.

**Popup frame:** `body { width: 360px; margin: 0; background: var(--bg); }`. Chrome caps popups at 800×600, so the main screen must fit in 600px of height. Below the header, content scrolls inside a container rather than the whole popup, so the header stays put.

**Light only:** set `color-scheme: light` (today `light dark` lets Chrome draw default controls dark on dark systems). A dark theme is out of scope.

**Icons:** small inline SVG React components in `lib/ui/icons.tsx` (check, alert, pause, shield, external-link, block, swap). Decorative ones get `aria-hidden="true"`.

---

## 3. Constraints (must hold)

1. **Behaviour stays as is.** Keep `App.tsx`'s screen order (sign-in → switch warning → consent → main), `useExtensionState`, every `sendToBackground` call, `ExtensionStorage` and `ConsentManager` usage, `setTracking`, `ExcludeCurrentSite`'s logic (host read once through `activeTab`, stored only after the click, the covered/at-limit/result texts), and the `FailedItems` actions. Change markup and styles only, plus the small additions listed here.
2. **Accessible names the tests use must not change:**
   - Popup: switch name `/track what i watch and read/i` (a visually hidden label is fine); the text `Tracking is paused`; `Captures: videos`; `2 items are waiting to be uploaded.`; buttons `Sign out`, `Privacy settings`, `Withdraw consent`, `Agree`, `Keep them`, `Delete all`, `Delete "<title>"`; checkboxes `Videos` and `Articles and web pages`; the text `You are signed out.`.
   - Privacy page: `Add site`, `Save`, `Back to defaults`, `Remove <host>`, `Withdraw consent`, `Cancel`, and all the current sentences (see `PrivacyPage.test.tsx`).
   - If a test has to change (for example, one extra click to open the account menu before `Withdraw consent`), change it on purpose and say so in the PR.
3. **Consent cards:** the accessible name of each checkbox must stay exactly `Videos` / `Articles and web pages`. Put the one-line description ("YouTube videos you watch", "Pages you read for a while") in a separate element linked with `aria-describedby`, **not** inside the `<label>`. Make the whole card clickable through the label (for example, a `::after` overlay on the label). Selected card: 2px `--accent` border.
4. **No new permissions.** Site icons in the popup are **monograms** (the first letter of the host on a colour picked by a hash of the host), not favicons. Favicons would need the `favicon` permission or a network fetch.
5. **"Open my library"** opens the dashboard with `browser.tabs.create({ url })`. Move `dashboardUrl()` from `PrivacyPage.tsx` into `lib/config.ts` and reuse it. If it returns `null`, hide the button. The dashboard is one of the extension's own origins (BAC-49 Decision 10), so it is never captured.
6. Captured titles and hosts appear only in the popup's DOM, as today: never in the console, a URL or a notification.
7. Run `npm run lint && npm run compile && npm test && npm run build` in `extension/` before each PR. `build` also runs `scripts/check-production-build.mjs`.

---

## 4. Popup screens

### 4.1 Header (every screen after sign-in)

The header is white with a bottom border and 14/16 padding. Left: the 26px logo mark (`icons/mark.svg`) and "TopicTrail" (Space Grotesk 17/700). Right: the **account button**, a 36px `--ink` circle with the email's first letter, `aria-label="Account menu"`, `aria-expanded`, and `aria-controls` pointing to the panel. The signed-out and switch-account screens have no account button.

### 4.2 Account menu (`AccountMenu.tsx`, replaces `AccountBar`)

Build it as a **disclosure**, not an ARIA `menu`, so its items stay `role="button"` and the tests keep finding them by role. It is a panel anchored under the button: width 250, radius 12, shadow `0 12px 32px rgb(20 32 27 / 16%)`.
- "Signed in as" (12px `--muted`) and the **email** (13/600).
- A divider, then **Privacy settings** (calls the existing `openPrivacySettings`) and **Sign out** (the existing `sign-out` message).
- A divider, then **Withdraw consent** in `--danger` (calls the existing `showWarning`).
- Escape and a click outside close it. When it closes, focus returns to the account button.

**Privacy settings** and **Sign out** also stay as quiet links in the main screen's footer (§4.3), so the most-used paths need one click. **Withdraw consent** appears only in this menu and on the privacy page. That's on purpose: it deletes data, so it shouldn't sit next to everyday buttons.

### 4.3 Main screen, tracking on (`MainScreen.tsx`)

The popup body has 16 padding and 12 gap. From top to bottom:

1. **Status card.**
   - Row: a 40px status tile (on: `--accent-tint` with a 12px `--accent` dot and a soft ring; paused: `#ECEFED` with a two-bar pause glyph in `#4A5A52`). Next to it, the title (`Tracking is on` / `Tracking is paused`, 16/600, kept as the `aria-live="polite"` element) and the subtitle `Captures: …` (13 `--muted`). On the right, the **switch** (`input type="checkbox" role="switch"` with the existing `onChange`, styled as a track and knob, and a visually hidden label "Track what I watch and read").
   - A 1px divider.
   - Upload row: a check icon in a tinted circle, then `syncStatusText(...)` (13px, `aria-live="polite"`). When `syncState.lastError` is set, show §4.4's problem box instead.
2. **"This site" card** (only when `ExcludeCurrentSite` has a host). A small uppercase label "THIS SITE", then a row with the monogram (28px, radius 8), the host (14/600) and the sub-line from §1. Below them, a full-width secondary button with a block icon: `Don't capture <host>`. The covered, at-limit and result states keep their current texts, shown inside this card as 13px text.
3. **`FailedItems`**, when there are any (§4.4).
4. The footer, pushed to the bottom: a primary button **Open my library** with an external-link icon (§3.5). Under it, a row with **Privacy settings** (shield icon, quiet text button) on the left and **Sign out** (quiet, `--muted`) on the right.
5. The development-only **Add a test item** button stays, but only when `import.meta.env.DEV` is set. Show it as a small dashed-border button under the footer.

### 4.4 Paused, upload problems, could-not-upload list

- **Paused:** the switch is off (track `--switch-off`, knob left), the tile shows the pause glyph, and the title reads `Tracking is paused`. Nothing else changes.
- **Upload problem** (`syncState.lastError`): the upload row becomes a box with `--warn-bg` background, `--warn-ink` text, radius 10 and padding 10/12. It shows a round `--warn-icon` "!" icon and the full `syncStatusText(...)`, with the waiting-count sentence in 600 weight.
- **`FailedItems`:** show the section as a `<details open>` inside the status card. Its `<summary>` keeps the heading text `Could not upload (n)` (keep the `h2`, inside the summary). Keep the explanation sentence. Each row shows the title and host in parentheses (one line, ellipsis) and a `--danger` text button `Delete` with the existing `aria-label`. **Delete all** stays as a secondary button.

### 4.5 Signed out (`SignInScreen.tsx`)

Header without the account button. Body padding 24/20:
- `h1` "Your trail of videos and pages, sorted by topic." (Space Grotesk 24/700). This is new copy and can be changed.
- `You are signed out.` (`aria-live`, 13 `--muted`).
- The existing notices (`SESSION_EXPIRED`, `SIGNUP_CLOSED`) as a `--warn-bg` box with `role="status"`.
- The old explanation sentence becomes a numbered list of three steps, each with a 22px tinted number circle: "Sign in with Google", "Choose what may be captured", "Turn tracking on when you're ready". Under it: "TopicTrail captures nothing until all three are done."
- A primary button **Sign in with Google**, pushed to the bottom, with a white "G" circle. It keeps its `disabled={busy}` behaviour. The error goes underneath with `role="alert"`.

### 4.6 Choose what to capture (`ConsentScreen.tsx`)

Header with the account button. `h1` "What may TopicTrail capture?" (20/700). Under it, `CONSENT_TEXT` unchanged (13 `--ink-2`). Then the fieldset with its legend "Allow capturing" as the small uppercase label, and two **cards** built as §3.3 describes. **Agree** is a primary button pushed to the bottom, disabled until something is chosen (as today).

### 4.7 Switch account (`AccountSwitchWarning.tsx`) and withdraw warning (`WithdrawWarning.tsx`)

Both are full-popup `alertdialog`s in the same layout:
- A 40px `--warn-bg` tile with an icon (swap arrows for switch, an alert for withdraw).
- An `h1` (20/700).
- The existing paragraphs unchanged (13px; the second one `--muted`), with bold where the code already uses `<strong>`.
- Buttons stacked at the bottom, full width.
  - **Switch:** **Keep them** (primary, `autoFocus` as today), **Delete them** (secondary with `--danger` text), **Cancel** (quiet text button).
  - **Withdraw:** **Cancel** (primary, focused as today), then **Withdraw and delete** (secondary with `--danger` text). Escape still cancels.

On the privacy page, `WithdrawWarning` renders inline inside the "What TopicTrail may capture" card (`headingLevel="h2"`) with the same button styles, side by side.

---

## 5. Privacy settings page (`entrypoints/privacy/PrivacyPage.tsx`)

**Page chrome:** a white app bar with the logo, the wordmark and the signed-in email on the right (13 `--muted`). Below it, a `max-width: 1040px` content area in a `flex-wrap` row:
- **Section nav** (`nav aria-label="Sections"`, 200–220px wide): in-page links to each section's `id`. Highlight the current one with `--accent-tint` (update it with an `IntersectionObserver`, or skip the highlight). It stacks above the content on narrow windows. Don't make it sticky.
- **Content** (`flex: 999 1 560px`): `h1` "Privacy settings" (Space Grotesk 34/700) and the intro paragraph, then the `role="status"` and `role="alert"` lines (render them only when not empty, so they don't leave gaps; keep them in the DOM for the tests if the tests need that). Then **one white card per section**, with 16 gap and 20/22 padding:
  1. **Tracking:** title and state sentence on the left, the labelled switch on the right.
  2. **What TopicTrail may capture:** allowed types as tinted chips (13/500), then the consent date and the two explanation sentences in one `--muted` paragraph. Below them, the **Withdraw consent** button (white, `--danger` text, `--danger-border` outline), which shows the inline warning when clicked.
  3. **Excluded sites:** an explanation line, then a bordered list. Each row has the host (14/500), an "Excluded by default" grey pill and/or an "On this device only…" amber pill when those apply, and a `--danger` text button `Remove` with the existing `aria-label`. The remove confirmation keeps its `alertdialog` and texts and renders as an inline amber box under the list. Below that: the add form, with the label "Add a site" above the input (40px), the primary button **Add site** beside it, and the error under it. Then the at-limit sentence and the fixed-paths sentence (13 `--muted`).
  4. **When a video counts:** the explanation, then a two-column grid of labelled inputs (one column on narrow windows), then the messages, then **Save** (primary) and **Back to defaults** (secondary).
  5. **Reminders:** text on the left, the "Remind me" `select` on the right, and the notifications hint under it.
  6. **Your data in your account:** text on the left, and on the right a secondary button-style link "Open the TopicTrail dashboard" (only when `dashboardUrl()` is set, as today).

Every sentence on the page stays exactly as it is today.

---

## 6. Toolbar icon (last PR, optional)

**Ready-made files are in `icons/`:**
- `icons/on/{16,32,48,96,128}.png`: the TopicTrail mark (green `#17694F`, white trail). These **replace** `extension/public/icon/*.png` one for one. WXT picks them up for the manifest, so no config change is needed.
- `icons/paused/{16,32,48,96,128}.png`: the grey (`#7A8781`) version. Add them as `extension/public/icon-paused/*.png`.
- `icons/mark.svg` and `icons/mark-paused.svg`: vector sources (use `mark.svg` for the popup header logo too).

**Behaviour** (in `lib/badge.ts`, which already runs on every state change):
- When tracking is on with active consent, show the normal icon: call `browser.action.setIcon({ path: { 16: '/icon/16.png', 32: '/icon/32.png' } })` or reset to the manifest default.
- When paused, there is no consent, or the user is signed out, show `/icon-paused/*`.
- **Keep the "ON" badge as it is** (BAC-26 R-11 requires it). Only change its colour from `#1a7f37` to the brand `#17694F`. The badge text and the tooltip (`setTitle`) stay as they are.
- Add `setIcon` to the mocks in `lib/badge.test.ts`, plus tests for the on, paused and no-consent icons.
- **Not in this PR:** an orange "!" badge for sign-in or upload problems (shown on the canvas as "Needs you"). It would change BAC-26 R-11, so it needs its own requirement first.

---

## 7. Accessibility checklist

- Every control is a real `button`, `a`, `input` or `select`. Icon-only controls have an `aria-label`.
- The keyboard order matches the visual order. The account disclosure is reachable and closes on Escape.
- Text contrast is at least 4.5:1, including 12px labels (`--muted` passes on `--bg` and white).
- Targets are at least 40px (44 in the popup's main actions).
- `prefers-reduced-motion`: no transitions beyond colour changes.

## 8. Suggested files

New: `lib/ui/tokens.css`, `lib/ui/icons.tsx`, `lib/ui/Monogram.tsx`, `entrypoints/popup/AccountMenu.tsx`, `entrypoints/popup/StatusCard.tsx`, `entrypoints/popup/SiteCard.tsx`, `entrypoints/privacy/privacy.css`, `public/icon-paused/*.png`.
Changed: `entrypoints/popup/*.tsx` (markup), `entrypoints/popup/style.css`, `entrypoints/popup/main.tsx` and `entrypoints/privacy/main.tsx` (font and token imports), `components/WithdrawWarning.tsx`, `entrypoints/privacy/PrivacyPage.tsx` (markup and the `dashboardUrl` move), `lib/config.ts`, `lib/badge.ts` (+ test), `public/icon/*.png`, `package.json` (`@fontsource/inter`, `@fontsource/space-grotesk`).
Removed: `AccountBar.tsx` (replaced by `AccountMenu.tsx`).

## 9. How to deliver (from `AGENTS.md`)

1. Pull `main` and create the branch `habib/extension-redesign` (or one branch per PR).
2. Create `docs/specs/<BAC-issue>-extension-redesign/` with `requirement.md` (numbered R-1…, taken from §§2–6), `plan.md`, `validation.md` and `CHANGELOG.md`. Ask Habib for the Linear issue number if none is given.
3. Ship **four small PRs**, each with an `extension/CHANGELOG.md` entry (if the folder has one; otherwise the feature's spec changelog) and a top-level `CHANGELOG.md` entry with Who, Why, What changed and absolute dates:
   1. Tokens, fonts, popup header, account menu, main screen, paused and problem states, `FailedItems`.
   2. Sign-in, consent, switch-account and withdraw screens.
   3. The privacy settings page.
   4. The toolbar icon and the paused icon (§6).
4. Each PR: lint, compile, test and build pass. Add screenshots of the popup (360 wide) and the privacy page (1280 and 600 wide) to the PR description, and do a manual check in Chrome with `npm run dev` (sign in, consent, toggle, exclude a site, withdraw and cancel).
5. Never push to `main`. Open the PR with `gh pr create`.

## 10. Done when

- Every screen in §1 matches its picture, within the "words win" rules in §1.
- The manifest has no new permissions or hosts, and a network trace while using the popup and the privacy page shows no new requests.
- All existing tests pass, with any deliberate changes explained in the PR, plus new ones (account menu open/close/Escape, consent card names and descriptions, the icon swap).
- The toolbar shows the TopicTrail mark: grey when paused, green with "ON" when tracking.
