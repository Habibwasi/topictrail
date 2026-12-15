# BAC-94 – Extension redesign: change log

## 2026-12-15 — Spec drafted from the design handoff

**Who:** Habib.

**Why:** BAC-94: the popup and the privacy page use browser-default styles and the toolbar shows the WXT puzzle piece. Option A of the extension redesign was approved on 2026-12-15 and handed over in `docs/proposals/extension-redesign/`.

**What changed:** New `requirement.md` (R-1 to R-23, four decisions, two open questions), `plan.md` (four code PRs) and `validation.md`. Checked against `main` at `26296fe`: the handoff missed that Withdraw consent, the email and Sign out move out of tests' reach into the account menu, that the privacy page would show the email twice, that the consent sentences are matched one by one, and that the badge tests need a `setIcon` mock.

**Backup:** Git history.
