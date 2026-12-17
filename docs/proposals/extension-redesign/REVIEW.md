# Review: extension redesign (popup, privacy page, toolbar icon)

Status: option A approved by Habib on 2026-12-15. Turned into the spec `docs/specs/BAC-94-extension-redesign/` (Linear BAC-94), which Samuel reviews. `README.md` is the handoff as written; where the spec differs, the spec wins.

| Point (`README.md`) | Status |
|---|---|
| §1 Screens, "words win over pictures" | Adopted (R-6 to R-21). |
| §2 Tokens, fonts, popup frame | Adopted (R-1 to R-5). Added: the content scrolls under the header past 600 px (R-3); one `h1` per popup screen (R-4). |
| §3 Constraints | Adopted (R-22). The handoff's list of tested names missed the email and Sign out on the consent screen; the spec lists every deliberate test change (Decision 3). |
| §4 Popup screens | Adopted (R-6 to R-15). The signed-out copy is new and an open question (Decision 2). |
| §5 Privacy page | Adopted (R-16 to R-19). Changed: "Signed in as" moves to the app bar, so the email shows once; the consent sentences keep one element each. |
| §6 Toolbar icon | Adopted (R-20, R-21). The "Needs you" badge stays out (BAC-26 R-11). |
| §7 Accessibility | Adopted (R-4, R-7, R-14). |
| §9 Delivery | Adopted: four code PRs stacked on the spec PR. There is no `extension/CHANGELOG.md`; the spec's `CHANGELOG.md` is used. |

The signed-in email address was covered in the three images that showed it (`A-popup-account-menu.png`, `A-popup-switch-account.png`, `A-privacy-page.png`) and in `current-popup-approx.png`, and replaced by `alex@example.com` in the mockup markup.
