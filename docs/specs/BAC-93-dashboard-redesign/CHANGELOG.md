# BAC-93 – Dashboard redesign: change log

## 2026-12-13 — Spec written

**Who:** Samuel.

**Why:** BAC-93: the dashboard is hard to scan and breaks on a phone. An audit of `main` at `af8bb50` with synthetic data found that three items fit on a desktop screen and two on a phone, the page is 503px wide on a 390px screen, the library stops at the newest 50 items, destructive buttons look like the main action, and a stale topic shows three notices before its summary. We work spec-driven, so the requirements, plan and validation come before the prototype and the code.

**What changed:** New folder `docs/specs/BAC-93-dashboard-redesign/`:
- `requirement.md`: R-1 to R-50. R-1 to R-9 restate the privacy rules of BAC-59, BAC-60 and BAC-61 that must not change. R-10 to R-36 describe the new navigation, search, library rows, topics, privacy page and look. R-37 to R-46 are the size, speed and accessibility budget with the measured baseline. R-47 to R-50 cover states, quality and process.
- Section 6 holds seven decisions, each marked "Proposed, waiting for Samuel's answer": the "Quiet index" direction; the view name in the hash (supersedes the "no router" half of BAC-61 Decision 4); no timestamp links; the mode switch only during a search (changes BAC-65 Decision 2); a quiet delete control on every row (reworks BAC-59 R-9); a dark theme with a stored choice; nothing from the "Maybe" list in the prototype.
- `plan.md`: 16 steps on one branch, `samuel/dashboard-redesign`: baseline and references into the repo, a clickable prototype with every state as a numbered frame, Samuel locks a revision, five implementation slices, render matrix, real-flow script, screenshot gate and blind review, docs, one pull request, deploy (closes BAC-90).
- `validation.md`: Vitest cases per requirement, the frame list, 14 harness checks (size, requests, speed, density, axe-core, contrast, targets, narrow width, tokens, motion, keyboard, real flow, parity, review) and 11 manual checks.

The rules of other specs that this one changes get their dated notes in the code pull request, once Samuel has answered the decisions.

**Backup:** Git history.
