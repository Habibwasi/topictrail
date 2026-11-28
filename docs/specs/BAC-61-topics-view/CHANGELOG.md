# BAC-61 – Dashboard topics view and topic summary: change log

## 2026-11-28 — Review fixes from Habib (PR #98, PR #103)

**Who:** Habib.

**Why:** BAC-58 has no code yet, so the summary routes answer `404`: a click on Generate sent a `POST` that failed with the generic text and the button came back, on every topic. On the topic page the item titles were `h3` like the summary's "Sources for this summary" heading, so a screen reader read the items as part of that list.

**What changed:** R-13 and Decision 10: a `404` on `POST …/summary` shows "Summaries aren't available yet." and hides Generate for the page's life. R-6, R-17 and plan steps 1 and 4: an "Items in this topic" `h3` above the topic's items, item titles `h4`. Two validation rows. Code in PR #103: `SummaryPanel.tsx`, `summary.ts`, `TopicsPage.tsx`, `ItemRow.tsx`, one new test and two updated.

**Backup:** Git history.

## 2026-11-28 — Review fixes on code PR #103

**Who:** Samuel.

**Why:** Review of the code PR.

**What changed:** (1) R-16: the `SummaryPanel` effect cleanup also clears the generating and expanding state, so a new `user` object without a remount leaves no stuck status or disabled button. (2) R-4: "Back to topics" clears the old rows while the list reloads. (3) R-7: a failed first summary load (not `404`, not a refusal) shows a "Try again" button; `requirement.md` R-7 says so. Also: source list keys include the index, and a per-section source list is labelled "Sources for section: <heading>". Four new tests (224 in all).

**Backup:** Git history.

## 2026-11-28 — Code written (steps 1 to 6)

**Who:** Samuel.

**Why:** The spec is agreed in PR #98; this is the code it asks for. BAC-57's `GET /v1/topics` and `topicId` filter and BAC-58's summary endpoints are not merged, so everything runs on mocked `fetch` in tests and the manual checks wait.

**What changed:** `dashboard/src/ItemRow.tsx` (row extracted from `App.tsx`), `topics.ts`, `summary.ts` (with `startPolling`), `TopicsPage.tsx`, `SummaryPanel.tsx`, `noRawHtml.test.ts`, an optional `cache` option on `apiRequest`, the Topics button and view in `App.tsx`, styles, the dashboard README section and changelogs. Each decision in `requirement.md` §6 is implemented as proposed. 80 new tests at first (84 after the review fixes above); `validation.md` §4 has the results, and the manual checks M1 to M13 are marked "not run yet: needs BAC-57 and BAC-58 code".

Where the spec needed a reading:
- An Expand answer is tagged with the answer's own `generatedAt` and shown only while it equals the shown summary's. The spec says "the `generatedAt` it was requested for"; the two are equal unless the summary changed in between, and Generate and Expand disable each other, so only the answer's value can be tested through the page.
- A load error on the first summary `GET` (not `404`, not a refusal) shows its message and no Generate button; the spec only listed the message (a Try again button was added after review, see above).
- The summary sits above the items on the topic page ("beside the items" in R-7 has no layout).
- Row buttons use `aria-label="Open topic <name>"` with the count and badges as `aria-describedby`, so the name is the accessible name and the details are still read.

**Backup:** Git history.

## 2026-11-28 — Spec first written

**Who:** Samuel; decisions to be confirmed by Habib, who reviews in the pull request.

**Why:** BAC-61 is spec-first. BAC-57 (topic grouping) has its spec merged and BAC-58 (summarizer endpoints) has none yet, so this spec says which parts lean on assumptions about BAC-58 and keeps the dashboard tolerant of them.

**What changed:** New `requirement.md` (R-1 to R-19, eleven decisions to confirm, eight dependencies and assumptions), `plan.md` (steps 1 to 6, 8.5 h, `ItemRow` extracted from `App.tsx`, new `topics.ts`, `summary.ts`, `TopicsPage.tsx`, `SummaryPanel.tsx`) and `validation.md` (unit and page tests, manual checks M1 to M13). Points that need Habib's answer: per-section sources depend on an optional `sections[].sourceIds` (BAC-17 open question 1); polling limit 5 minutes; no Delete button on topic rows; no router.

Review fixes on PR #98 (same day):
- Poller after the POST: R-11 and plan step 4 start the poller only if the panel's counter is unchanged after the `POST` resolves; new validation rows for unmount, topic change and account change during the `POST`.
- Timeout: R-12 and plan step 2 use one deadline timer set when Generate starts and cleared on stop, so a GET that never answers still ends in the timeout state; a rejected `getToken` or a non-`ApiError` goes to `onError`; new rows for a GET that never resolves.
- Expand against Generate: R-8 and R-11 disable Generate while Expand is in flight and Expand while Generate runs; expanded text is tagged with the summary's `generatedAt` and dropped when it changes; new rows.
- Missing validation: rows for R-19, R-17 (`aria-busy`, "Open topic <name>"), the "Expanding…" label, R-16 (no stuck button or status after a dropped answer) and R-18.
- HTTP cache: R-15 now covers the browser HTTP cache and item titles; `apiRequest` gets an optional `cache` parameter and the topic-items, summary and expand requests use `no-store` (Decision 11); assumption A8 for BAC-58's `Cache-Control: private, no-store`.
- Minor: `403` on the summary GET or on Expand with a summary shown keeps the summary and hides only the refused action (R-13, Decision 10); topic-page rows use `h3`; the `noopener` change in `ItemRow` is named as deliberate; `noRawHtml.test.ts` uses `import.meta.glob`, scans `.ts` and `.tsx` and also `innerHTML`; `sourceTimestampSec` must be finite and at least 0 and shows as `h:mm:ss` from an hour; `leaveLibrary` marked new; the source list is "Sources for this summary" everywhere; FR-7 to FR-9 naming noted as BAC-17 open question 3.

- Second review: R-12's deadline starts at the `202`, matching the plan; Decision 11 and A8 cite the server's existing `no-store` middleware (`server/app/no_store.py`) instead of calling the header unspecified.

**Backup:** Git history.
