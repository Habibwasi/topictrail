# BAC-48 – Extension privacy settings and tracking reminders: change log

## 2026-11-28 — Review fixes: refused site changes, popup button, percent message

**Who:** Habib.

**Why:** Habib's review of #89 and #90. R-21 asked for a message per site, but a `422` refuses the whole `PATCH` and doesn't say which site, so every site change in it would have been marked refused. A refused removal kept and replayed over the server's list could also undo a later dashboard add of the same site. R-21 also missed the 500-site limit.

**What changed:** Export is live on `main` since PR #82, so section 2 item 8, the *Runs alongside* line and R-28 say so (the page shows the export sentence). `requirement.md` R-21: after a `422` on a body with site changes, the changes are sent again one at a time; only a change refused on its own counts as refused; a refused removal is dropped, so the site stays excluded; the 500-site case. R-10: the button only for a host R-9 accepts, and the reason instead at 500 sites. R-15: the message names the steps of 5.

**Backup:** Git history.

## 2026-11-26 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** Linear BAC-48 (NFR-5, NFR-8, NFR-9). The extension's privacy page is still the BAC-26 R-12 placeholder, and BAC-8, BAC-32 and BAC-49 deferred excluded-sites editing to this issue. NFR-9 asks for periodic reminders that link into the controls, and NFR-8 says the user can set the continuation time. Spec-driven: agreed before code. While reading the code: a settings fetch overwrites the device's `excludedSites`, threshold and continuation, and only `trackingPaused` is ever pushed, so an offline exclusion would be lost and the site captured again. `uploadPending` doesn't re-check exclusions. The dashboard and the extension both write the whole site list with no precondition. The contract allows a threshold and continuation of 0, below BAC-7.

**What changed:** New `requirement.md` (R-1 to R-32; 12 decisions to confirm: Chrome notifications for reminders with the `notifications` permission; weekly by default, daily or every 30 days, no off; reminders checked on the existing 5-minute sync alarm; `activeTab` for "Don't capture this site", not `tabs`; the popup excludes the host minus one leading `www.`; adding a site is one click, removing confirms; rule bounds 10 to 100 % and 5 to 120 s, with capture clamped to 10 % and 5 s; an exclusion deletes the matching items still queued on the device; excluded sites merged as ordered changes on top of the server's latest list; the pause pushed first and on its own; the reminder interval as a device setting; no class diagram change; 5 open questions), `plan.md` (9 steps, 6 h) and `validation.md` (Vitest tests per file, including the three Linear tests: an excluded site is never captured after the change, offline edits sync later, no reminders while paused; manual checks M1 to M14 in real Chrome). No contract, schema or class diagram change.

**Backup:** Git history.
