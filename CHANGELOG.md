# TopicTrail – Change Log

Newest entries at the top. Each entry records **when**, **why**, **what** changed, and **where** the originals are kept.

---

## 2027-01-01 — Report: FR-4 also addresses C2; two lessons back in the Conclusion

**Who:** Samuel.

**Why:** Samuel's review of #203. Browsing by topic needs BERTopic clustering over encrypted embeddings, which is challenge C2, as FR-5 already says for search. The Conclusion rewrite dropped two of the lessons from Samuel's draft that the report supports: the Hugging Face endpoint had to move to AWS in Ireland because its Google Cloud endpoints run only in the US, and the deletion and consent defects found in review were privacy promises without their own tests.

**What changed:** `docs/report/Chapters/Solution.tex`: Table 4.1, FR-4's *Problem Statement* column reads `SG-4; P2, C2`. `docs/report/Chapters/Conclusion.tex`: the last sentence adds "check a provider's current regions and terms before relying on it, and treat privacy promises as code paths that need their own tests". `docs/report/main.pdf` rebuilt. Screenshots: `docs/report/review-screenshots/2027-01-01-table-4.1-fr4-c2.png`, `docs/report/review-screenshots/2027-01-01-conclusion-lessons.png`.

**Backup:** Git history.

---

## 2026-12-31 — Class diagram v3: edges and multiplicities checked against the code

**Who:** Habib.

**Why:** Every association, composition, aggregation and dependency in the class diagram was checked against the database migrations and the extension and server code. The compositions and aggregations had the right type, but one multiplicity and six edges said something the code does not do.

**What changed:**
- `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`:
  - **Topic ◇ ContentItem:** the Topic end is now `0..1` instead of `*`. `topic_memberships` has `UNIQUE (user_id, content_item_id)`, so an item is in at most one topic.
  - **ConsentManager ⇢ SyncClient** is reversed to SyncClient ⇢ ConsentManager ("sends consent"), because `syncClient.ts` imports `consentManager`, not the other way round. A new edge, ConsentManager → ExtensionStorage ("stores consent"), shows where the consent is kept until it is sent.
  - **BrowserExtension ⇢ WebApp** is relabelled "opens the dashboard". Privacy settings are the extension's own page.
  - **SyncService ⇢ ConsentRecord** is relabelled "checks consent". A new edge, PrivacyService ⇢ ConsentRecord ("records, revokes consent"), covers the `POST` and `DELETE /v1/consent` routes, which run in `privacy_service`.
  - **Summarizer ⇢ SearchService** ("finds relevant items") is replaced by Summarizer ⇢ Topic ("summarises the items of"). The summary job reads the topic's members and never calls search.
  - **SearchService ⇢ Topic** is relabelled "lists and filters by". Grouping is the background job `regroup_topics`.
  - **Methods moved:** `getSettings` and `saveConsent` move from SyncService to PrivacyService, and PrivacyService gains `revokeConsent`, as in the code. The upload edge says "HTTPS: upload items", and a new edge SyncClient → PrivacyService says "HTTPS: settings, consent". The services box is 60 px taller.
- `docs/design/diagrams/TopicTrail_CRC_Cards_WebApp.drawio`: the cards changed to match the diagram:
  - **BrowserExtension** opens its privacy page and the dashboard.
  - **ConsentManager** stores consent in ExtensionStorage.
  - **SyncClient** talks to SyncService for uploads and to PrivacyService for settings and consent.
  - **SyncService** checks consent and pause instead of returning settings and recording consent.
  - **PrivacyService** returns settings and records and revokes consent.
  - **SearchService** lists topics and filters by them, with no Summarizer collaborator.
  - **Summarizer** collaborates with Topic, not SearchService.
  - **ConsentRecord and Topic** collaborators were updated to match.
- `docs/design/TopicTrail Class Diagram explainer.html`: the same corrections, including "Topic ◇ ContentItem (0..1 to many)" instead of "many to many".
- `docs/report/Images/class-diagram-v3.pdf` re-exported from the corrected diagram, still without the notes and relationship key. `docs/report/Images/crc-cards.pdf` re-exported. `docs/report/main.pdf` rebuilt.
- Screenshots: `docs/report/review-screenshots/2026-12-31-class-diagram-edges-fixed.png` and `2026-12-31-crc-cards-edges-fixed.png`.

**Backup:** Git history.

---

## 2026-12-31 — Report: Discussion and Conclusion answer the problem statement

**Who:** Habib.

**Why:** Feedback on Chapters 7 and 8: they should answer the original problem statement rather than summarise the implementation and results, say clearly which objectives are achieved, need further evaluation or are incomplete, and the conclusion should answer every part of the problem statement, including user control and platform policy compliance, which it did not mention.

**What changed:** `docs/report/Chapters/Discussion.tex`: Section *How Well the Solution Addresses the Problem* now answers, by name, the two ways existing tools fail (manual saving takes effort; browser history keeps everything and only matches exact words) and the four engineering challenges of Chapter 2, and ends with a paragraph *Status of the objectives* that lists what is achieved, what needs further evaluation and what is incomplete, including user control and platform policy (extension loaded unpacked and never reviewed by the Chrome Web Store; no Hugging Face DPA; compliance still to be verified before any participant data). A status table was tried and removed again, and the Discussion does not use the short labels P1, P2 or C1–C4. *Challenges* shortened. *Future Work* adds checking the engagement rules and a compliance step before publishing. `docs/report/Chapters/Conclusion.tex` rewritten: it opens with the research question as one we formulated ourselves in Chapter 2 (not "the project asked"), a direct answer to it and then answers engagement detection, semantic organisation, search, summarisation, privacy, user control and platform policy compliance one by one. `docs/report/main.pdf` rebuilt. Screenshots: `docs/report/review-screenshots/2026-12-31-discussion-conclusion-p60.png` to `-p67.png`.

**Backup:** Git history.

---

## 2026-12-31 — Report: class diagram without the explanatory notes and relationship key

**Who:** Habib.

**Why:** The five yellow notes and the arrow-type key crowded the class diagram in the report; the report text already explains what they said.

**What changed:** `docs/report/Images/class-diagram-v3.pdf` re-exported (draw.io Desktop, `--export --format pdf --crop`) from a copy of `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio` without the notes `note_capture`, `note_engage`, `note_login`, `note_jobs`, `note_encrypt`, their dotted connectors `e30`–`e34`, and the *Relationships* text `lg_lines`; the colour key stays, its box narrowed to fit. The design `.drawio` itself is unchanged. `docs/report/Chapters/Solution.tex`: Figure 4.2's caption says the notes and relationship key are left out. `docs/report/main.pdf` rebuilt. Screenshot: `docs/report/review-screenshots/2026-12-31-class-diagram-no-notes.png`.

**Backup:** Git history.

---

## 2026-12-31 — AGENTS.md: report changes come with screenshots

**Who:** Habib.

**Why:** Reviewers should see how a report change looks without building the LaTeX themselves.

**What changed:** `AGENTS.md` *Rules*: a commit that changes `docs/report/` rebuilds `main.pdf` and adds a PNG of each changed page to `docs/report/review-screenshots/`, named in the changelog entry and shown in the pull request.

**Backup:** Git history.

---

## 2026-12-31 — Report: requirements table moves to Chapter 4 and points to the problem statement

**Who:** Habib.

**Why:** The requirements table sat in Project Background and its last column listed bibliography entries. It belongs with the proposed solution, and naming the part of the problem statement each requirement addresses shows why it exists better than repeating the citations, which the literature themes already give.

**What changed:** `docs/report/Chapters/Project_Background.tex`: section *Requirements Overview* and its table removed. `docs/report/Chapters/Solution.tex`: the section and table (now Table 4.1) added as Section 4.1; the column *Literature Basis* became *Problem Statement*, naming for each requirement its sub-goal (SG-1 to SG-6), user problem (P1, P2) and engineering challenge (C1 to C4), each label a link to that exact item in Chapter 2; the intro points to Section 3.1 for the literature. `docs/report/Chapters/Problem.tex`: the two failures labelled P1 and P2, the four challenges C1 to C4 (each item has a `\label`, `ps:sg1` and so on, for the table's links), and the table reference now names Chapter 4. `docs/report/main.pdf` rebuilt. Screenshot of the new table page: `docs/report/review-screenshots/2026-12-31-table-4.1-requirements.png`.

**Backup:** Git history.

---

## 2026-12-31 — Report: the rejected ranking rules' numbers come from the keyword ranking alone

**Who:** Samuel.

**Why:** The Discussion's *Search failures found in use* gives keyword recall@10 on the labelled set as 0.678 before the rejected rules, while the Search Quality table gives 0.667 for the same set. Both are right: 0.678 is the run of the keyword ranking alone (BAC-101 validation §2), 0.667 the run through the search service. Without saying so, a reader sees two "before" numbers.

**What changed:** `docs/report/Chapters/Discussion.tex`: "in a run of the keyword ranking alone" added after the numbers. `docs/report/main.pdf` rebuilt.

**Backup:** Git history.

---

## 2026-12-31 — BAC-97: manual checks M1, M3 and M4 passed

**Who:** Habib.

**Why:** The last open BAC-97 checks.

**What changed:** Five public videos watched in one page load with the installed extension and the production API: one with a description opened by URL (M4), two without a description in a row, then two with one (M3; the last step is M1). Each item was stored with its own description or none (checked with keyword searches in the deployed dashboard). Recorded in `docs/specs/BAC-97-wrong-youtube-description/` (validation checklist and change log). Videos 2 and 3 repeat M2's case, which the plan asks for before the hand-in, so `OVERVIEW.md` drops the BAC-97 to-do.

**Backup:** Git history.

---

## 2026-12-31 — BAC-101 deployed, M1 passed

**Who:** Habib.

**Why:** BAC-101 plan step 5: the report (#193, #201) says exact matches rank first, which holds only once it is deployed.

**What changed:** `main` at `01992dc` deployed as revision `topictrail-api-00013-qkc`. M1 passed on Habib's archive: `story` ranks the four "Story" titles first and the "Google One storage management" items at 8 to 11; `animate` ranks "Adobe Animate Guide" above "Moho Animation Software". Recorded in `docs/specs/BAC-101-keyword-exact-first/validation.md` §3 and its change log.

**Backup:** Git history.

---

## 2026-12-31 — Report: what changed between the deploys of 14 and 31 December

**Who:** Habib.

**Why:** The report described the system as it was before the deploys of 17 December (dashboard and extension redesign) and 31 December (keyword search, the BAC-97 repair). The topic measurement on Habib's archive (BAC-98) and the search failures found in use were not in it. Habib decided on 2026-12-31 that TopicTrail keeps BERTopic for the hand-in, with its measured limits stated, and that another grouping method is future work.

**What changed:**
- `Implementation.tex`: test counts from CI on `main` at `75e0d01` (585 / 330 / 944 with 11 skipped) and nine migrations; the extension's popup, toolbar icon, privacy page and the YouTube "no description" rule; the dashboard's library (day groups, grid and list, Load more, filter chips, previews), topic shelves and the keyword empty-search message; the deploys of 14, 17 and 31 December and how the one-off repair job ran; the TC-E05 and TC-H05 follow-ups; new Table "Topic grouping on a real archive" (BAC-98, scores only) with what it shows.
- `Discussion.tex`: SG-4 states the archive score, the repair and that BERTopic stays; new Challenges paragraphs "Search failures found in use" (BAC-99, BAC-100, BAC-101, the tie-order correction) and "Data that looked right" (BAC-97: 8 of 74, the incomplete first fix, 29 found, 30 cleared, 8 to 15 topics); "Measuring instead of guessing" mentions the checks after deploy; new subsection "Future Work" (grouping candidate from BAC-98, pages without a subject, summaries, search, evaluation).
- `SE.tex`: the identity pepper's production secret had not been created by 31 December (checked in Secret Manager); the service has no pepper variable.
- `Appendix_Tests.tex`: the failure table notes BAC-89 (not reproduced) and BAC-90 (deployed 17 December).
- `Abstract.tex`, `Conclusion.tex`: one clause each on the later topic measurement.
- `main.pdf` rebuilt. `OVERVIEW.md`: the BAC-97 to-do says the repair is done.

After BAC-101 was deployed (`topictrail-api-00013-qkc`), Deployment names that revision.

**Backup:** Git history.

---

## 2026-12-31 — Report: exact matches rank first (BAC-101)

**Who:** Habib.

**Why:** BAC-101 R-7.

**What changed:** `docs/report/Chapters/Implementation.tex`: the Search paragraph says that, per query word, exact matches score above forms and part words. BAC-99 and BAC-100's validation files point to BAC-101. The table is unchanged: BAC-101 gives the same numbers (BAC-101 validation §2). Merge after BAC-101 is deployed.

**Backup:** Git history.

## 2026-12-31 — Manual checks after deploy (BAC-99, BAC-100)

**Who:** Habib.

**Why:** BAC-100 M1 and BAC-99 M1, M2 run on the deployed code (revision `topictrail-api-00012`).

**What changed:** Validation results recorded: `wasi` now finds 24 "Habibwasi" items (BAC-100 M1 passed), `story`, `stories`, `animate` and `perceptrons` find the items BAC-99 missed (BAC-99 M1), but false word forms can rank above exact matches (`storage` above "Story" titles for `story`); an empty keyword search shows the new message (BAC-99 M2 passed).

**Backup:** Git history.

## 2026-12-31 — Report: search quality after word-form and part-word matching (BAC-99, BAC-100)

**Who:** Habib.

**Why:** BAC-99 R-10 and BAC-100 R-8: keyword search now matches word forms and query words inside longer words, so the report's Search Quality table no longer described the deployed code. Samuel asked (closing #195) that the remaining limit, the source URL, be stated in the same paragraph.

**What changed:** `docs/report/Chapters/Implementation.tex`: the Search paragraph mentions word forms at half weight, part words at a quarter and that the source URL is not searched; Table "Search quality per mode" has the 31 December numbers for the deployed code (keyword 0.667 / 0.750 / 0.621, hybrid 0.828 / 0.867 / 0.762, semantic unchanged), the text keeps the 4 December numbers as the before, and two sentences report the word-form and part-word query sets. Numbers from `docs/specs/BAC-100-keyword-part-words/validation.md` §2.
## 2026-12-31 — Keyword search ranks exact matches first (BAC-101, server)

**Who:** Habib.

**Why:** `story` ranked "Google One storage management" (a word form) above titles with the exact word "Story" (BAC-101 requirement §1).

**What changed:** `server/app/search/keyword.py`: for each query word, the BM25 share of items that hold it only as a form or part word is scaled to at most 0.9 of the lowest share of an item that holds it exactly (BAC-101 R-1 to R-4). The labelled sets give the same numbers as before; BAC-100's validation is corrected (its hybrid MRR gain was a tie-order effect).

**Backup:** Git history.

## 2026-12-31 — Spec: keyword search ranks exact matches first (BAC-101)

**Who:** Habib.

**Why:** After BAC-99 and BAC-100 were deployed, `story` ranked "Google One storage management" (a word form) above titles with the exact word "Story".

**What changed:** `docs/specs/BAC-101-keyword-exact-first/` (requirement, plan, validation, change log): for each query word, scores of items that hold it only as a form or part word are scaled below the lowest score of an item that holds it exactly.

**Backup:** Git history.

## 2026-12-31 — Keyword search finds a query word inside a longer word (BAC-100, server)

**Who:** Habib.

**Why:** A keyword search for `wasi` found nothing, although "Habibwasi" is in the item's title (BAC-100 requirement §1).

**What changed:** `server/app/search/keyword.py` counts a query word of 4+ letters inside a longer word at a quarter, below exact matches and word forms (BAC-100 R-1 to R-5); a part-word query file. Measured on the labelled set: keyword recall@10 0.644 → 0.667, hybrid MRR 0.844 → 0.867, semantic unchanged; on the part-word file hybrid 0.917 → 1.000 (`docs/specs/BAC-100-keyword-part-words/validation.md` §2).

**Backup:** Git history.

## 2026-12-31 — Spec: keyword search finds a query word inside a longer word (BAC-100)

**Who:** Habib.

**Why:** A keyword search for `wasi` found nothing, although "Habibwasi" is in the item's title.

**What changed:** `docs/specs/BAC-100-keyword-part-words/` (requirement, plan, validation, change log): a query word of 4+ letters inside a longer word counts a quarter, below exact matches and word forms. BAC-99 §3 and BAC-55 R-3 point to it.

**Backup:** Git history.

## 2026-12-31 — Dashboard: empty keyword search names its cause (BAC-99)

**Who:** Habib.

**Why:** An empty keyword search blamed indexing ("Recently captured items may not be searchable yet").

**What changed:** `dashboard/src/App.tsx`: in keyword mode the empty-result line says no item contains the words and suggests Semantic search (BAC-99 R-7). Test and screenshots in `docs/specs/BAC-99-keyword-word-forms/`.

**Backup:** Git history.

## 2026-12-31 — Keyword search matches word forms (BAC-99, server)

**Who:** Habib.

**Why:** Keyword search matched whole words only (BAC-99 requirement §1).

**What changed:** `server/app/search/keyword.py` counts another form of a query word at half weight (BAC-99 R-1 to R-6); a word-form query file and `eval_search.py --queries`. Measured on the labelled set: keyword recall@10 0.583 → 0.650, hybrid 0.794 → 0.828, semantic unchanged (`docs/specs/BAC-99-keyword-word-forms/validation.md` §2).

**Backup:** Git history.

---

## 2026-12-31 — Wrong YouTube descriptions repaired in production (BAC-97)

**Who:** Habib.

**Why:** BAC-97 plan step 7: 30 confirmed items in Habib's archive held another video's description (29) or YouTube's site text (1), which misled search and topics.

**What changed:** Data only. `app.clear_descriptions` ran as a temporary Cloud Run job from a `main` image: 30 descriptions cleared, the items embedded again from their titles, topics regrouped. Details and counts in `docs/specs/BAC-97-wrong-youtube-description/CHANGELOG.md`.

**Backup:** On-demand Cloud SQL backup, 2026-12-31 09:44 UTC.

## 2026-12-31 — YouTube: the meta description also respects "no description" (BAC-97 R-10)

**Who:** Habib.

**Why:** 19 of the 29 videos in Habib's archive with another video's description were captured after the 2026-12-18 fix. That fix only guarded the description box; the meta-description path could still return the previous video's text, or YouTube's site text on a direct load.

**What changed:** `extension/lib/youtube/page.ts`: `readDescription` returns nothing when the watch page shows the video and YouTube's "no description" line, whichever source would answer. Four tests. BAC-97 requirement R-10, plan, validation and change log.

---

## 2026-12-31 — Spec: keyword search matches word forms (BAC-99)

**Who:** Habib.

**Why:** On Habib's archive, keyword search missed plain word forms (`stories` found 1 item and missed every "Story"; `perceptrons` found nothing), and the dashboard's empty-result message blamed indexing.

**What changed:** New `docs/specs/BAC-99-keyword-word-forms/` (`requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md`): a language-neutral word-form match at half weight, and a keyword-specific empty-result message. On the labelled set, keyword recall@10 rises from 0.583 to 0.661 (validation §2). BAC-55 R-3 and BAC-60 R-7 point to it.

**Backup:** Git history.

---

## 2026-12-31 — Report: Appendix C text-generation row in the first person plural

**Who:** Samuel, agreed with Habib.

**Why:** The "Text generation and paraphrasing" row named Samuel alone as using the tool for four named chapters and said the other chapters were "written by us". The rest of the declaration speaks for both authors, who used the same tools, and we agreed the row should do the same.

**What changed:** `docs/report/Chapters/Appendix_GAI.tex`, that row only: its first three sentences now say that we used the tool for first drafts of parts of the report from our own material, rewrote them, and reviewed each chapter in a pull request. The rest of the row (Appendix B, abbreviations and glossary, the first Contributions table, the checks) is unchanged.

**Backup:** Git history.

---

## 2026-12-29 — Report: the wrong YouTube descriptions (BAC-97) in the Discussion

**Who:** Samuel.

**Why:** BAC-97 found that 8 of the 74 stored video descriptions in Habib's archive belong to an earlier video. That is the archive the self-evaluation used, and the wrong text is embedded with the items, so it affects the topic results the report discusses. The report did not mention it.

**What changed:** `docs/report/Chapters/Discussion.tex`, SG-4: after the real-archive topic result, a few sentences on the cause, the effect (BCubed F1 0.57 to 0.62 in the local test without them) and the state: extension fixed, stored items not yet repaired. Figures from `docs/specs/BAC-97-wrong-youtube-description/requirement.md`.

**Backup:** Git history.

## 2026-12-24 — Report: clientItemId marked as storage-only in Solution Step 3

**Who:** Habib.

**Why:** Step 3 of "End-to-End Component Responsibilities" names `clientItemId` before the report explains that it is a storage-only field. A reader who looked for it in the class diagram could not find it and took it for a mistake.

**What changed:** `docs/report/Chapters/Solution.tex` Step 3 now says that `clientItemId` is a storage-only field that appears in the data schema but not in the class diagram, and points to the paragraph at the end of the subsection.

**Backup:** Git history.

## 2026-12-22 — CI: report build updates tlmgr first

**Who:** Habib.

**Why:** The report job failed on `main` after PR #186: live CTAN now needs a newer `tlmgr` than the pinned TeX Live image has, so every package install stopped with "tlmgr itself needs to be updated". The report's content was not the cause.

**What changed:** `.github/workflows/ci.yml` runs `tlmgr update --self` before the package install, inside the same three-try loop.

**Backup:** Git history.

## 2026-12-22 — FR-1 and FR-2 now cover web pages

**Who:** Habib.

**Why:** The web-page rule we built (active dwell time and scroll depth, BAC-7 R-6 to R-8, BAC-9, BAC-49, BAC-78) had no functional requirement. FR-1 and FR-2 covered videos only, so the report described and tested web-page capture without an FR to trace it to.

**What changed:** FR-1 now also covers recording active dwell time and scroll depth for web pages. FR-2 now also keeps a web page after at least 30 s of active dwell and 25 % scroll depth (proposed defaults, fixed in code). Report: requirements table (Biedermann et al. added to FR-1's sources), Theme 1 paragraph, scope bullet and Solution Step 2 (renamed "Engagement Detection for Videos and Web Pages"); TC-C01 to TC-C04 now check FR-1/FR-2 in `Appendix_Tests.tex` and `docs/testing/test-cases.md`. Same change in `Functional_requirements_TopicTrail.docx`, `Product Requirements Document (PRD).docx` (FR-1, FR-2 and the key flow) and `TopicTrail_FR_NFR_Requirements.xlsx` (FR-B, its old ID for FR-1). `main.pdf` rebuilt. The PRD PDF export is not updated yet.

**Backup:** Git history.

## 2026-12-18 — Job to clear wrong YouTube descriptions, not run yet (BAC-97)

**Who:** Habib.

**Why:** The extension fix stops new wrong descriptions, but the server never overwrites the ones already stored.

**What changed:** New one-off job `server/app/clear_descriptions.py` with tests: it clears the description of confirmed items, and their chunks, topic names and summaries are rebuilt. `server/README.md` mentions it. BAC-97 `plan.md`, `validation.md` and `CHANGELOG.md` updated. Nothing has run in production.

**Backup:** Git history.

## 2026-12-18 — YouTube videos saved with another video's description (BAC-97)

**Who:** Habib.

**Why:** In Habib's archive, 8 of the 74 videos with a stored description have another video's text. The wrong text misleads search, topics and summaries.

**What changed:** New `docs/specs/BAC-97-wrong-youtube-description/` (`requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md`), with the cause reproduced in Chrome: YouTube keeps the previous video's text in the page when a video has no description. `extension/lib/youtube/page.ts` now saves no description for such a video (6 new tests). BAC-8 R-12 and BAC-72 R-2 refer to the rule. The stored items are repaired in a later pull request. `OVERVIEW.md`: a to-do line.

**Backup:** Git history.

## 2026-12-18 — BAC-91: TC-C04's expected result corrected

**Who:** Samuel.

**Why:** In the BAC-18 run, TC-C04 failed because its expected result contradicted BAC-7 R-6: the 30 s after each input count as active, so a page scrolled to the middle and then left idle passes 30 s of active dwell. The extension did what the rule says.

**What changed:**
- `docs/testing/test-cases.md`, `test-run-results.xlsx` and the report's Appendix B: TC-C04 expects the article to appear and checks that idle time adds no dwell (title, kind, description, expected result and checks). A dated note in the Actual result says what was corrected; the recorded run keeps its Fail until the case is run again by hand.
- `extension/lib/webpage/engagementProbe.test.ts`: a new test replays the steps with the deployed rule (qualified 23 s after the last scroll, 37 s of active dwell after the 2 minutes).
- Report, Discussion (SG-1): one sentence on what the rule means for idle pages.
- `OVERVIEW.md`: the open test-case line.

**Backup:** Git history.

## 2026-12-17 — OVERVIEW to-dos match the repository; BAC-47 M10 measured

**Who:** Samuel.

**Why:** The to-do list still asked to agree the BAC-93 and BAC-94 specs, which are merged, named an old deploy, and listed BAC-47 twice with different statements. M10, the last BAC-47 check, had not been done.

**What changed:**
- `OVERVIEW.md`, "Still to do": the BAC-93 and BAC-94 lines are gone (both merged on 2026-12-17, and the dashboard is deployed); new line for the two open test cases (BAC-89, BAC-91); the current deploys are named (API `287fa89` of 2026-12-14, dashboard of 2026-12-17); BAC-74 names what is left (the extension's privacy text); BAC-57 names what is left (the manual checks). Removed because they are done: the stack decision (built and deployed), both BAC-47 lines, the backup retention and report lines, and the report's sentence on deleted summaries. Removed because it no longer applies: whether pausing raises `archiveGeneration` (BAC-59 open question 1 is closed, the dashboard has no pause).
- BAC-93 `requirement.md` §7: questions 1 and 3 are marked decided.
- BAC-47 M10: 3,105 KMS requests in 30 days, 805 on the busiest day. `plan.md` §3, `validation.md`, `server/README.md` and the feature's `CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-18 — Report: Appendix C's opening sentence shortened, bibliography in the contents

**Who:** Habib.

**Why:** The opening does not need to explain how the table is written; the table still names Samuel where only he used the tool. The bibliography was missing from the table of contents.

**What changed:**
- `docs/report/Chapters/Appendix_GAI.tex`: removed "where only one of us used them for a task, the table says so" from the opening paragraph.
- `docs/report/main.tex`: the bibliography is listed in the table of contents.
- `docs/report/main.pdf` rebuilt: 112 pages, no undefined references and no overfull lines.

**Backup:** Git history.

## 2026-12-17 — BAC-89: the kept-item failure (TC-E05) replayed as a test, not reproduced

**Who:** Samuel.

**Why:** TC-E05 failed in the BAC-18 run and nobody had looked into it yet.

**What changed:** New `extension/lib/keptItems.test.ts`: the case's steps pass with the real sign-in, storage and sync code, and a refused sign-up keeps the item. No code change; the recorded result stays Fail until the case is run again. Findings in `docs/specs/BAC-32-extension-sign-in-and-upload/CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-17 — Report: Appendix C's source check covers the final check too

**Who:** Habib.

**Why:** Practice 4 said every bibliography entry was checked against Crossref and quoted "107 citations of our 40 sources". Those figures are from the checks of 2026-11-09 and 2026-11-10; the bibliography now has 54 sources and 130 citations. The sources added later were checked against the sources themselves in the BAC-92 final check (2026-12-13), which the appendix did not mention.

**What changed:**
- `docs/report/Chapters/Appendix_GAI.tex`, "Sources checked by us": the Crossref check is dated to when the bibliography was first built, the counts are removed, and the final check is described (every citation checked again, later sources checked against the source, over-claiming sentences narrowed, two unverifiable claims removed).
- `docs/report/main.pdf` rebuilt: 112 pages, no undefined references and no overfull lines.

**Backup:** Git history.

## 2026-12-17 — Report: Appendix C declares the chapters Samuel drafted with Claude Code

**Who:** Habib.

**Why:** Samuel's review of PR #160: he produced the first drafts of four chapters with Claude Code and then edited them, so "The report chapters are written by us" and "used the same tools in the same ways" were not accurate.

**What changed:**
- `docs/report/Chapters/Appendix_GAI.tex` (Samuel's suggested wording):
  - The opening sentence says the table names where only one of us used the tools for a task.
  - The "Text generation and paraphrasing" row says Samuel used Claude Code to produce first drafts of Implementation, Software Engineering Practices, Discussion and Conclusion, edited them, and Habib reviewed them in pull requests.
- `docs/report/Chapters/Project_Background.tex`: removed "(Art.~9)" after the footnote that already says "GDPR Article~9".
- `docs/report/Chapters/Abbreviations.tex`: removed the "Art." row, which is no longer used.
- `docs/report/main.pdf` rebuilt: 112 pages, no undefined references and no overfull lines.

**Backup:** Git history.
## 2026-12-17 — Topics page: shelf requests aborted when the page closes (BAC-93 R-18)

**Who:** Samuel.

**Why:** Follow-up to the review of #168: leaving Topics and coming straight back could leave up to 6 shelf requests in flight instead of the 3 that R-18 allows.

**What changed:** `dashboard/`: unmounting the topics page aborts its open shelf requests (details in `dashboard/CHANGELOG.md`). BAC-93 `validation.md` has a new R-18 row.

## 2026-12-15 — Extension redesign PR 4: toolbar icon (BAC-94)

**Who:** Habib.

**Why:** BAC-94 plan, PR 4: the toolbar shows the TopicTrail mark instead of the WXT puzzle piece.

**What changed:** `extension/public/icon/` (green mark) and new `public/icon-paused/` (grey mark); `lib/badge.ts` switches between them and uses the brand badge colour. The "ON" badge, the tooltip and the permissions are unchanged. The BAC-94 spec files say how the badge tests handle the missing `setIcon` in WXT's fake browser. Details in `docs/specs/BAC-94-extension-redesign/CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-15 — Extension redesign PR 3: privacy settings page (BAC-94)

**Who:** Habib.

**Why:** BAC-94 plan, PR 3: the extension's privacy settings page in the approved design.

**What changed:** `extension/entrypoints/privacy/`: app bar, section nav and one card per section; "Signed in as" moved to the app bar. Behaviour and the other sentences unchanged. `docs/specs/BAC-94-extension-redesign/requirement.md` Decision 3 names one more deliberate test change. Details in the spec's `CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-15 — Extension redesign PR 2: sign-in, consent and warning screens (BAC-94)

**Who:** Habib.

**Why:** BAC-94 plan, PR 2: the popup's other screens in the approved design.

**What changed:** `extension/`: the signed-out screen (new title and steps), the consent screen (choice cards), and the switch-account and withdraw warnings. Texts, names and behaviour otherwise unchanged. Details in `docs/specs/BAC-94-extension-redesign/CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-15 — Extension redesign PR 1: popup main screen (BAC-94)

**Who:** Habib.

**Why:** BAC-94 plan, PR 1: the popup's main screen in the approved design.

**What changed:** `extension/`: design tokens, bundled fonts, header, account menu, status card, "This site" card and footer; `dashboardUrl()` moved to `lib/config.ts`. No change to what is captured, stored or sent, and no new permissions. Details in `docs/specs/BAC-94-extension-redesign/CHANGELOG.md`.

**Review fixes (2026-12-16):** the account menu closes when focus tabs out of it, and the could-not-upload heading is a `role="heading"` span so heading navigation finds it; R-7, R-11 and validation updated (Samuel's review on #166).

**Backup:** Git history.

## 2026-12-15 — Extension redesign: proposal and spec (BAC-94)

**Who:** Habib.

**Why:** BAC-94: the extension's popup and privacy page use browser-default styles, and the toolbar shows the WXT placeholder icon. Option A of the extension redesign, which matches the dashboard redesign (BAC-93), was approved on 2026-12-15. As AGENTS.md says, the spec comes before the code.

**What changed:**
- New `docs/proposals/extension-redesign/`: the design handoff (`README.md`), mockup images (`images/`), mockup markup (`mockups/`), the toolbar icon files (`icons/`) and `REVIEW.md`. The signed-in email address is covered in the four images that showed it and replaced by `alex@example.com` in the markup.
- New `docs/specs/BAC-94-extension-redesign/`: `requirement.md` (R-1 to R-23), `plan.md` (four code PRs), `validation.md` and `CHANGELOG.md`.
- `OVERVIEW.md`: the proposal and a to-do for the open questions.

**Backup:** Git history.

## 2026-12-16 — Load more in the library (BAC-95)

**Who:** Habib.

**Why:** The library showed only the latest 50 items, and the filter chips filtered only those 50, so older items couldn't be reached from the library. BAC-93 had left paging out of scope.

**What changed:** New spec `docs/specs/BAC-95-library-paging/` (R-1 to R-8, plan, validation, screenshots). `dashboard/`: a Load more button under the library that follows the server's `nextCursor`; chips and the count cover every loaded item; a delete with older pages shown removes the item in place (details in `dashboard/CHANGELOG.md`). BAC-93 `requirement.md` R-5, R-15 and §5 and `validation.md` note what BAC-95 changes.

**Backup:** Git history.

## 2026-12-16 — Dashboard redesign PR 6: fixes from the manual check (BAC-93)

**Who:** Habib.

**Why:** The BAC-93 manual check (run 2026-12-16 against the deployed API) found focus, layout and wording problems in PRs 1 to 5.

**What changed:** `dashboard/`: a visible focus ring on the search field, focus kept on the topic pages, the topic dot and code preview at phone widths, short dates, red confirm buttons in destructive dialogs, no count line in search, no sign-in flash on reload (details in `dashboard/CHANGELOG.md`). Spec: R-2, R-5, R-17 changed, R-23 to R-26 added, plan step PR 6, validation rows and M10.

**Backup:** Git history.

## 2026-12-16 — Dashboard redesign PR 5: privacy page in the extension's look (BAC-93)

**Who:** Habib.

**Why:** BAC-93 R-22: the dashboard's privacy page should look like the extension's privacy settings page (BAC-94), so both privacy pages look the same.

**What changed:** `dashboard/`: the privacy page gets the extension page's section nav, intro, cards, chips, site list, fields and buttons; what it does is unchanged (details in `dashboard/CHANGELOG.md`). The spec's Decision 4, plan and validation name the one changed test assertion. Screenshots in `docs/specs/BAC-93-library-redesign/screenshots/`.

**Backup:** Git history.

## 2026-12-15 — Dashboard redesign PR 4: topic shelves, tiles and the topic page (BAC-93)

**Who:** Habib.

**Why:** BAC-93, the last of four PRs in `docs/specs/BAC-93-library-redesign/plan.md`.

**What changed:** `dashboard/`: the Topics list as shelves with 4 tiles each, the topic page with cards, `ItemRow.tsx` replaced, `isWebUrl` moved to `urls.ts`, README updated (details in `dashboard/CHANGELOG.md`). Spec R-18, R-19, R-21, Decision 4 and the plan updated. Screenshots in `docs/specs/BAC-93-library-redesign/screenshots/`.

**Review fix (2026-12-16):** shelf requests still open from an earlier round now count towards R-18's limit of 3, with a new test (Samuel's review on #168).

**Backup:** Git history.

## 2026-12-15 — Dashboard redesign PR 3: list view and view toggle (BAC-93)

**Who:** Habib.

**Why:** BAC-93, the third of four PRs in `docs/specs/BAC-93-library-redesign/plan.md`.

**What changed:** `dashboard/`: a list view with compact rows and a Grid/List toggle stored in `localStorage` (details in `dashboard/CHANGELOG.md`). Spec R-11 and a new open question on the faded row actions. Screenshots in `docs/specs/BAC-93-library-redesign/screenshots/`.

**Review fix (2026-12-16):** the list rows' actions sit at 70 % opacity (full on touch screens), so they pass WCAG 1.4.11's 3:1; R-11 updated and open question 2 closed, and the proposal's `REVIEW.md` notes the change (Samuel's review on #165).

**Backup:** Git history.

## 2026-12-15 — Dashboard redesign PR 2: previews, card grid, day groups, filter chips (BAC-93)

**Who:** Habib.

**Why:** BAC-93, the second of four PRs in `docs/specs/BAC-93-library-redesign/plan.md`.

**What changed:** `dashboard/`: generated previews, the card grid with a More menu, day groups, filter chips and skeleton cards (details in `dashboard/CHANGELOG.md`). Spec R-9, R-10, R-15, Decision 4 and plan step 7 updated. Screenshots in `docs/specs/BAC-93-library-redesign/screenshots/`.

**Backup:** Git history.

## 2026-12-15 — Dashboard redesign PR 1: tokens, fonts, app bar, search form (BAC-93)

**Who:** Habib.

**Why:** BAC-93, the first of four PRs in `docs/specs/BAC-93-library-redesign/plan.md`.

**What changed:** `dashboard/`: design tokens and self-hosted fonts, a new app bar with an account menu, and the restyled search form (details in `dashboard/CHANGELOG.md`). The spec's Decision 4 names one more deliberate test change. Screenshots in `docs/specs/BAC-93-library-redesign/screenshots/`.

**Review fix (2026-12-16):** the search button is 44×44 px, as R-2 asks (Samuel's review on #162).

**Backup:** Git history.

## 2026-12-15 — Library and Topics redesign: proposal and spec (BAC-93)

**Who:** Habib.

**Why:** BAC-93: the dashboard worked but looked plain, and with our supervisor we agreed to improve it. The design for the library (card grid and list view) and the Topics page (shelves) was approved on 2026-12-15. BAC-93 asks for a spec before any code.

**What changed:**
- New `docs/proposals/library-redesign/`: the design handoff (`README.md`), mockup images A, B and C and screenshots of today's library and Topics page (`images/`), the mockup markup (`mockups/`) and `REVIEW.md`. The signed-in email address is covered in the three images that showed it and replaced by `you@example.com` in the list mockup's markup.
- New `docs/specs/BAC-93-library-redesign/`: `requirement.md` (R-1 to R-21), `plan.md` (four PRs), `validation.md` and `CHANGELOG.md`.
- `OVERVIEW.md`: the proposal and a to-do for the open questions.

**Added 2026-12-16:** R-22, the privacy page restyled to match the extension's privacy settings page (Habib's request), built as a fifth PR; plan, validation and the proposal's `REVIEW.md` updated.
## 2026-12-16 — NFR document: NFR-1 to NFR-3 no longer marked out of scope

**Who:** Samuel.

**Why:** Since #174 the report lists NFR-1 to NFR-3 as requirements, and Section 5.2 measures them. The NFR document still labelled all three "Out of scope – future consideration", so the two disagreed. The FR/NFR spreadsheet has no scope label and needs no change.

**What changed:** `docs/requirements/Non_functional_requirements_TopicTrail.docx`: the category of NFR-1, NFR-2 and NFR-3 is now "Evaluation", without the out-of-scope note. The requirement texts are unchanged.

**Backup:** Git history.

## 2026-12-16 — Report: NFR-1 to NFR-3 added to the requirements table

**Who:** Habib.

**Why:** The report's requirements table (Table 3.1) listed only NFR-4 to NFR-9, although the search and topic-grouping evaluations in Section 5.2 measure NFR-1 to NFR-3 (MRR, Hit@k, nDCG@10, Recall@k, V-measure).

**What changed:** `docs/report/Chapters/Project_Background.tex`: rows for NFR-1, NFR-2 and NFR-3; the intro and caption now say NFR-1 to NFR-9 and note that BCubed (NFR-3) was not computed. `docs/report/main.pdf` rebuilt.

**Sub-goals (same day):** `Problem.tex`: SG-1 now says the duration-normalised, literature-based rule covers videos and that web pages use active dwell time and scroll depth (the report itself calls those thresholds proposed defaults). SG-3 says "design and implement", because the storage layer was built.

**Backup:** Git history.

## 2026-12-15 — Report: Appendix C without commit counts, dates or the images row

**Who:** Habib.

**Why:** The report has no reference for the repository's commit history, so Appendix C should not quote figures from it. The form's version date is not needed in the text.

**What changed:**
- `docs/report/Chapters/Appendix_GAI.tex`:
  - Removed the form's version date from the opening sentence.
  - Removed the period of use, the commit counts (275 of 861), and Devin's date and commit count.
  - Removed the "Generating images, maps, tables, audio or video" row. The editing of the draw.io diagram files is now one sentence under "Other use".
- `docs/report/main.pdf` rebuilt.

## 2026-12-15 — Report: Appendix C, declaration of the use of generative AI

**Who:** Habib.

**Why:** SDU's rules treat undeclared use of generative AI as plagiarism. The Faculty of Science declaration form (version from 1 April 2026) asks which tools were used and how, how the output was used, and how it was assessed critically. The report had no declaration.

**What changed:**
- New `docs/report/Chapters/Appendix_GAI.tex`, included in `main.tex` as Appendix C, structured like the form:
  - The tools: Claude Code 2.1.347 with Claude Opus 5.5 and Sonnet 5.5, co-author of 275 of 861 commits; Devin for two merge commits on 2026-11-23.
  - The form's uses, ticked or not.
  - Five practices that checked the output, with real cases: defects found in review of AI-written account, key-management and keyword-search code; the Crossref check of the bibliography; and the deleted stacked-PR base branch.
  - The personal data the tool could see.
- The report chapters are declared as our own text. Claude Code produced only Appendix B (a conversion), the abbreviation list and glossary footnotes, and a first version of the Contributions table.
- `Contributions.tex`: one sentence pointing to Appendix C.
- `docs/report/main.pdf` rebuilt: 110 pages, no undefined references and no overfull lines.

## 2026-12-15 — Report: Contributions chapter

**Who:** Habib.

**Why:** The report needs a section that states who did what in the project.

**What changed:**
- New `docs/report/Chapters/Contributions.tex`, included in `main.tex` as an unnumbered chapter after the Conclusion and before the appendices, and listed in the table of contents. A short introduction says every change was reviewed by the other person, followed by a table of 11 areas (research themes, requirements and feasibility, design, repository and process, extension, server and data, search/topics/summaries, dashboard, deployment and security, testing and evaluation, report) with what each of us led and what the other added. The split follows the Linear assignees and the merged pull requests, but the chapter gives no issue or pull request numbers or counts, because the report cannot cite Linear or GitHub as sources.
- `docs/report/main.pdf` rebuilt: 106 pages, no undefined references and no overfull lines.
- After Samuel's review of PR #159: the budget alert moved from Samuel's security column to Habib's deployment entry (it came from the BAC-54 spec); Samuel's column now also names the migration line-ending fix, creating the sign-up allow-list secret in production and redeploying, the security findings document and the Firebase user-deletion role; Habib's column now also names the high-level architecture guide, the concurrent first sign-in fix and the clock tolerance for sign-in tokens. Themes 2, 4 and 6 (written by Samuel, committed by Habib) and Agile reports for cycles 4 to 6 confirmed by Habib and kept.

## 2026-12-15 — Report: list of abbreviations, glossary, footnotes for hard terms, and abbreviations written out at first use

**Who:** Habib.

**Why:** A check of the report found about 45 abbreviations that were never written out (for example URL, AWS, LLM, UMAP, HDBSCAN, BM25) and a few written out only after their first use (GDPR, HCI, MRR, FR/NFR). Many technical terms were also used without explanation.

**What changed:**
- New `docs/report/Chapters/Abbreviations.tex`, included in `main.tex` after the list of tables: a "List of Abbreviations" (76 entries) and a "Glossary" of 50 technical terms grouped by subject (engagement, search and topics, summaries, privacy and encryption, software and operations, Danish names). Both appear in the table of contents. `main.tex` loads `longtable` so the list can break across pages.
- Each glossary term is explained in a footnote where it is first used in the chapters (44 footnotes, from the Introduction on; the abstract has none). In the Introduction's solution overview, terms in the same sentence share one footnote, and the watch ratio and hybrid retrieval have none because the sentence already explains them, so that page has 6 footnotes instead of 13. Three terms first appear in a table, where footnotes do not work, so their footnote is at the next use outside it (envelope encryption, crypto-shredding, scale to zero).
- Abbreviations written out at their first use in the abstract and in each chapter (`Abstract`, `Introduction`, `Project_Background`, `Problem`, `Solution`, `Implementation`, `SE`, `Appendix_Tests`). A few hard terms get a short explanation where they are used (V-measure in the abstract, Row-Level Security, the US CLOUD Act).
- Consistency: "MV3" in the architecture figure is now "Manifest V3" like the rest of the report; "Data Processing Agreement(s)" lowercased like elsewhere; "e-mail" changed to "email"; "randomized" changed to "randomised"; nDCG described as normalised discounted cumulative gain.
- Chapter order: Problem Statement now comes before Project Background (Introduction, Problem Statement, Project Background, Proposed Solution, …). The problem and its goals are stated first; the background (literature, requirements, feasibility and project scope) then leads into the solution built on it. The Introduction's report-structure list follows the new order. Because the Problem chapter is now read first: it writes out FR, NFR and UI and points to the requirements table in Chapter 3, and the footnotes for content script, envelope encryption and contextual integrity moved there from the Background chapter.
- Problem statement (Section 2.2): the grey box is removed; the statement is now an indented italic quote.
- Page headers: where a section starts on a page, the header showed its full title, which overlapped the chapter name (seen on the page with the problem statement). `main.tex` has a new `\sectionshort{full title}{header title}` command that puts only the short title in the header and keeps the full title in the text and the table of contents. Used for the five sections that had `\section{...}\sectionmark{...}`.
- `docs/report/main.pdf` rebuilt: 104 pages, no undefined references and no overfull lines.
- Review fixes (2026-12-16, Samuel's review on #158): the "stale" footnote and glossary entry now cover both meanings ("Out of date: made from, or waiting on, data that has since changed or been deleted"); SDK, KB and SQL are written out at their first use, and HTTPS is written out at its first use in the comparison table instead of later; GDPR articles are written "Article" everywhere ("Art." removed in `Project_Background`, `Solution` and the glossary). PDF rebuilt again: 104 pages, no undefined references and no overfull lines.

## 2026-12-15 — Report: body font changed from CM Bright to Charter

**Who:** Habib.

**Why:** Habib asked for Charter, a serif font, in place of the template's CM Bright sans-serif.

**What changed:**
- `docs/report/main.tex`: `\usepackage{cmbright}` replaced by `\usepackage{XCharter}`. Maths stays in Computer Modern.
- Two lines were too wide in the new font, so they were fixed: `Chapters/Implementation.tex` lets `TOPICTRAIL_SUMMARIES_ENABLED` break at its underscores, and in `Chapters/Appendix_Tests.tex` the first B.2 results table now has a wider "Recall@10, M" column and a narrower `n` column.
- `docs/report/main.pdf` rebuilt: 96 pages, no undefined references and no overfull lines.
- `.gitignore`: LaTeX build files in `docs/report/` (`*.aux`, `*.log`, `*.toc` and the rest) are ignored, so a local build leaves nothing to commit except `main.pdf`.
- `.github/workflows/ci.yml`: the report job installs `xcharter` and the packages it needs (`xkeyval`, `xstring`, `mweights`, `fontaxes`, `carlisle`) in place of `cmbright` and `hfbright`; without them the CI build stopped at `XCharter.sty` not found.

## 2026-12-14 — Report: appendix with all test cases and results

**Who:** Habib.

**Why:** For the hand-in, the examiners should be able to see the tests themselves, not only the summary in the Implementation chapter. The material was in the repository (`docs/testing/`, `docs/specs/BAC-65-self-evaluation/`) but not in the report.

**What changed:**
- New `docs/report/Chapters/Appendix_Tests.tex`, Appendix B "Test Cases and Results", converted from `docs/testing/test-cases.md` and `docs/specs/BAC-65-self-evaluation/results.md`:
  - B.1 Manual test run (BAC-18): the run details, the rules, all 65 cases in the Testing Guide's eight parts with the actual result, status and what each case checks, then the coverage, the summary (57 Pass, 3 Fail, 5 Blocker) and the failures with their Linear issues.
  - B.2 Self-evaluation (BAC-65): the result tables of Habib's session. Samuel's empty columns are left out, and the summaries section says it was not run. The private task sheets are not included (BAC-65 R-1, R-2).
- `docs/report/main.tex`: the appendix after Appendix A.
- `docs/report/Chapters/Implementation.tex`: the testing and self-evaluation paragraphs point to B.1 and B.2.
- `docs/report/main.pdf` is now committed, built with this appendix and the BAC-88 report changes (#155 is merged into this branch): 96 pages, no undefined references and no overfull lines. Rebuild it whenever the report changes.
## 2026-12-14 — BAC-88: plain-text video ID removed from production; schema diagram and report updated

**Who:** Habib.

**Why:** BAC-88 plan steps 10 and 11: after the check (`differ=0 failed=0`) and the owner's yes, #135 drops `content_items.platform_item_id`; the documents still described the column.

**What changed:**
- Production: `main` at `287fa89959df` deployed (revision `topictrail-api-00011-96f`), migration 009 applied, `content_items` and `pg_statistic` rewritten, check job deleted. The old values stay in the daily backups until 2026-12-21. Details in `docs/specs/BAC-88-video-id-plaintext/CHANGELOG.md`.
- `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`: `platformItemId` removed from `content_items`; `docs/report/Images/data-schema.pdf` re-exported. The class diagram never had it (storage only).
- Report (eight chapters): the YouTube video ID is no longer described as stored in plain text, and no longer listed among the unencrypted fields.

**Backup:** Git history.

## 2026-12-14 — BAC-88: step 2 deployed and the video ID check recorded

**Who:** Habib.

**Why:** BAC-88 plan steps 8 and 9: the plain-text video IDs are only removed (#135) once the check shows they all match the encrypted addresses.

**What changed:** `main` at `af8bb5068793` deployed (revision `topictrail-api-00010-hf8`), and the check job's line `youtube=72 differ=0 web=0 failed=0` recorded in `docs/specs/BAC-88-video-id-plaintext/CHANGELOG.md`, where `deploy.sh` looks for it before it deploys migration 009.

**Backup:** Git history.

## 2026-12-13 — BAC-68: activity and sequence diagrams adopted and in the report; design documents checked against the code

**Who:** Habib.

**Why:** BAC-68: examiners compare the diagrams with the code. The BAC-35 activity and BAC-36 sequence diagrams were still review drafts in `docs/proposals/` and described planned behaviour from 10 November.

**What changed:**
- `docs/proposals/bac35-36-diagrams/TopicTrail_Activity_Sequence_Drafts.drawio` moved to `docs/design/diagrams/TopicTrail_Activity_Sequence_WebApp.drawio` and checked against `main`:
  - "review draft" and "planned" removed;
  - sign-in with Google;
  - the engagement decision names the video and page rules;
  - uploads start on the sync alarm, at most 100 items a request;
  - the upload rate limit (`429`) and the embedding task queued after the commit;
  - `archiveGeneration` in the answer;
  - `429` keeps the queue;
  - `413`/`422` split the batch;
  - a `403` re-checks consent.
- `docs/proposals/bac35-36-diagrams/REVIEW.md` records the adoption and closes both open points. `OVERVIEW.md` lists the new file.
- Report: `docs/report/Images/activity-capture-sync.pdf` and `sequence-capture-dashboard.pdf` exported (draw.io, `--crop`, one page each). `Solution.tex` has a new subsection, "Capture, Sync and Re-Finding Behaviour", with both figures (4.3, 4.4). The Introduction's chapter overview mentions them.
- `docs/specs/BAC-56-semantic-hybrid-search/validation.md` §4: the summary under the table quoted the `K` = 200 row (656 ms, 40 ms); it now gives the agreed `K` = 400 values (665 ms, 48 ms), which the report already used. Details in the BAC-56 change log.
- Checked, no change needed:
  - the data schema drawio against the eight migrations, both directions: every column is in the drawio and every drawio field is in the database;
  - the class diagram's classes and the API table against `openapi.yaml` and the FastAPI routes (16 operations);
  - the class diagram, data schema and CRC exports, which are current after BAC-92 (#153).

**Backup:** Git history.

## 2026-12-13 — BAC-92: final check of the report (facts, wording, citations)

**Who:** Habib.

**Why:** BAC-92 asks for a last end-to-end check of the report: every statement still true, no passage that reads as machine-written, and every source correctly cited.

**What changed:**
- Facts (`docs/report/Chapters/`):
  - BAC-65 is closed with only Habib's session run. Implementation replaces "Not Yet Measured" with the results of that one archive from `docs/specs/BAC-65-self-evaluation/results.md` (replay Hit@10 11/12 semantic, 7/12 hybrid, 5/12 keyword; two topics, one mixed; SUS 65), with its biases. Abstract, Discussion (SG-1, SG-4, SG-6) and Conclusion say the same.
  - Video ID: the fix is merged but not deployed (production still runs `topictrail-api-00009-hzd`), and PR #135 drops the column after that deploy.
  - The 7-day backup retention of deleted items and its reason are stated in the GDPR assessment and in Solution (BAC-74; the extension's privacy notice still lacks it).
  - SE: 37 spec folders on 9 December (was 36), issues BAC-1 to BAC-92. Implementation: the manual test run came after Habib's self-evaluation session (it said before), and the server has a third command-line job on main (BAC-88 check). Discussion: "four review rounds".
- Two follow-up wording fixes from Samuel's review: Project Background no longer says "support this distinction" (the distinction it pointed to was removed with the unverified Nguyen clause; it now says the studies "point the same way"), and Discussion SG-3 says production runs "the same image" used for the self-evaluation, since the session ran on `topictrail-api-00008-vl9` and production now runs `00009-hzd`, which runs the same image (`results.md`).
- Wording: AI-sounding phrases, "not X but Y" contrasts, dashes and one-line morals rewritten in all chapters, without changing claims.
- Citations: Shilton et al.'s principles named as in the paper; Leopold, Kolovson, Gonzalez, Lin, Dumais and Lush described as the sources state; Introduction and Problem sentences no longer claim more than Nguyen, Park, Alruwaili, Chaudhry, Nissenbaum and Bemmann show; the binary scan is called our own design; one close paraphrase of Chaudhry reworded; two claims that could not be verified (Nguyen, Yan) removed. New references for the GDPR, the Chrome Web Store policies, the YouTube Terms of Service and the Hugging Face Inference Endpoints FAQ. Unused bib entries removed and the Serim title completed. `docs/report/Images/puppy.jpg` (unused template file) deleted.
- Diagrams: `docs/report/Images/class-diagram-v3.pdf` and `data-schema.pdf` re-exported from the current `.drawio` files (draw.io Desktop 32.6.10, `--export --format pdf --crop`); both were older than their last drawio change (2026-11-29). Before the export, the search note in `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio` was corrected: the Hamming step keeps the top 400 (K = 400), not 50, and the claim that the full scan takes a few ms is removed (measured about 0.67 s at 25 000 chunks). `crc-cards.pdf` was already current.
- Outside facts now cited, each checked against its source on 2026-12-13: Supabase `pgsodium` pending deprecation (Supabase docs); the CLOUD Act (H.R. 4943); Firebase Authentication runs only from US data centres (Firebase privacy page), so the Background footnote no longer says "may involve" and Solution says "processes"; Plasmo's last release was in May 2025 (its GitHub releases), replacing "development has slowed"; the GPU price now gives both the GEX44's EUR 184 from our October comparison and the current GEX45's EUR 214 (the GEX44 is no longer sold); the model papers for multilingual-e5, Qwen3-Embedding, gpt-oss and Qwen3. The "about ten times slower" figure is marked as our own measurement.
- Design and requirement documents (same K = 400 fix as the schema drawio): `docs/requirements/Functional_requirements_TopicTrail.docx` (FR-5 note) and `Product Requirements Document (PRD).docx` (two paragraphs) said the Hamming step keeps the top 50 chunks; they now say 400, the value agreed as BAC-56 Decision 4 in PR #70 (2026-11-24) from the recall and latency measurements. `docs/design/TopicTrail Tech Stack Options.docx`: Layer 5 says top 400; the claim that a scan of 25,000 binary copies takes a few ms now gives the measured 0.67 s (mostly row-by-row decryption); the risk note says the cut-off was set to 400 from measurements (BAC-56 Decision 4, PR #70). `Product Requirements Document (PRD).pdf` and `TopicTrail Tech Stack.pdf` re-exported from Word. The FR/NFR spreadsheet had no such wording.

**Backup:** Git history.

## 2026-12-10 — BAC-18: TC-E01 and TC-E02 cite the popup code

**Who:** Samuel.

**Why:** V13 found that their quoted popup text is not stated by any requirement, only by the extension code.

**What changed:** `docs/testing/test-cases.md`: both cases' Checks column also cites `extension/entrypoints/popup/MainScreen.tsx`. `docs/specs/BAC-18-test-plan/validation.md` notes it; V13 stays not met. Details in the BAC-18 change log.

**Backup:** Git history.

## 2026-12-09 — BAC-18: V1 to V16 checked

**Who:** Samuel.

**Why:** In PR #147, Habib asked for BAC-18's review checks V1 to V16 to be checked.

**What changed:**
- `docs/specs/BAC-18-test-plan/validation.md` has the results, and V16's exception list is complete. V13 and V4 stay open.
- `docs/testing/test-cases.md`: TC-J01 also cites BAC-59 R-29.
- `docs/testing/evaluation-design.md`: each person writes tasks for their own archive.

Details in the BAC-18 change log.
## 2026-12-09 — BAC-63: S-1 closed; the report states it and the test run

**Who:** Samuel.

**Why:** Habib's test run (BAC-18, PR #147) deleted two test accounts in production, which is BAC-54 check M18, the last condition for closing S-1. The report still said the check had not been run, and it did not mention the test run.

**What changed:**
- `docs/specs/BAC-63-security-review/findings.md`: S-1 is closed, with the evidence (details in the BAC-63 change log).
- `docs/report/Chapters/SE.tex`, `Discussion.tex` (SG-3), `Implementation.tex` (Deletion): the end-to-end deletion check passed on 9 December.
- `Implementation.tex`, testing section: the manual test run, 57 Pass, 3 Fail, 5 Blocker, with what the failures and blocked cases are.
- `Discussion.tex` (SG-3): the video ID is fixed by no longer storing it and reading it from the encrypted address (BAC-88, merged, deployed after the evaluation), instead of encrypting it, which BAC-88 Decision 1 rejected.
## 2026-12-09 — OVERVIEW lists every spec folder

**Who:** Samuel.

**Why:** The `docs/specs/` row in `OVERVIEW.md` named 26 of the 37 spec folders on `main`. The other 11, among them BAC-42, BAC-54 and BAC-88, were added without updating it.

**What changed:** `OVERVIEW.md`: the `docs/specs/` row lists all 37 folders in issue order.

**Backup:** Git history.

## 2026-12-09 — BAC-18: review fixes for the test run

**Who:** Habib.

**Why:** Samuel's review of PR #147.

**What changed:** `docs/testing/test-cases.md` and `test-run-results.xlsx`: the second test account for TC-E05 and TC-J03 is named in the run header, TC-C04's idle time is 2 minutes, and TC-F07's expected result counts the search rate-limit message as no error. BAC-18 `validation.md` §4 ticks. Details in the BAC-18 change log.

**Backup:** Git history.

## 2026-12-09 — BAC-18: test run results

**Who:** Habib.

**Why:** BAC-18 plan step 4: the manual test cases were run on the test account.

**What changed:** `docs/testing/test-cases.md` and `docs/testing/test-run-results.xlsx`: results for all 65 cases (57 Pass, 3 Fail, 5 Blocker), with Linear issues BAC-89, BAC-90 and BAC-91 for the failures. Summary cases G02, G03, G06 and G07 wait for the summary endpoint. Details in the BAC-18 change log.

**Backup:** Git history.

## 2026-12-09 — BAC-88: the video ID drop waits for the recorded check

**Who:** Samuel.

**Why:** Migration 009 removes the stored YouTube video IDs for good. Its order (deploy step 2, run the check, then drop) was only in the plan.

**What changed:** `server/deploy/deploy.sh` refuses to deploy 009 until the BAC-88 change log records the check with `differ=0` and `failed=0`; `server/app/vacuum_items.py` reports a locked `pg_statistic` as "no"; the plan's rollback works as written. Details in the BAC-88 change log.

**Backup:** Git history.

## 2026-12-08 — BAC-18: test run started

**Who:** Habib.

**Why:** BAC-18 plan step 4. All cases run on the test account, so the run can start before Samuel's BAC-65 session; summary cases run later.

**What changed:** `docs/testing/test-cases.md` run header filled in; new `docs/testing/test-run-results.xlsx` to record the results during the run. Details in the BAC-18 change log.

**Backup:** Git history.

## 2026-12-09 — BAC-63: the budget alert is confirmed (S-13)

**Who:** Habib, Samuel.

**Why:** BAC-86: Habib read the budgets from the billing account that owns them.

**What changed:** `docs/specs/BAC-63-security-review/findings.md`: S-13 confirmed, with its two limits. Details in the BAC-63 change log.

**Backup:** Git history.

## 2026-12-09 — CI: the report build retries the TeX Live package install

**Who:** Habib, Samuel.

**Why:** The report job on `main` (after #143) failed because `tlmgr` could not fetch `texlive.tlpdb` from the CTAN mirror it was sent to. The report itself was fine.

**What changed:** `.github/workflows/ci.yml`, job `report`: `tlmgr` names the `mirror.ctan.org` redirector (the image's default too), and the install is tried up to three times, 20 s apart, so a mirror that is down for one request doesn't fail the build.

**Backup:** Git history.

## 2026-12-09 — BAC-63: findings status brought up to date

**Who:** Habib, on Samuel's PR #97.

**Why:** Review of PR #97: most fixes merged after the findings' 2026-12-03 status list, and the summary for the report still described 2026-11-28.

**What changed:** `docs/specs/BAC-63-security-review/findings.md`: a 2026-12-09 status list, S-4 and S-7 marked as fixed, PR states in section 9, and a new report summary. Entry in the spec's `CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-09 — BAC-63 spec review; changelog entries put back under their headings

**Who:** Habib, on Samuel's PR #88.

**Why:** Merging `main` into PR #88 showed that earlier "keep both" merges had scrambled this file around 2026-12-04 to 2026-12-07: four copies of the BAC-85 spec heading, two headings with no text, and bodies under the wrong headings. Finding S-14 also asked for R-6's wording to be corrected.

**What changed:**
- `CHANGELOG.md`: each 2026-12-04 to 2026-12-07 entry has its own body again (text from `main`, nothing dropped except the duplicates), in date order, and every entry has a **Backup** line.
- `docs/specs/BAC-63-security-review/`: R-6 storage wording, open question 2 answered (R-8 asks for at least 7 days of logs), and an entry in its `CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-09 — BAC-69: last check of the report against the repository

**Who:** Samuel.

**Why:** Final check before submission: some claims had gone out of date with the work merged on 2026-12-09, and a few never matched the code.

**What changed:**
- `Implementation.tex`, `Discussion.tex`: six CI jobs (the report build was added by #136). `Discussion.tex`: the count of 106 merged pull requests is dated 2026-12-04, as in `SE.tex` (recounted on GitHub).
- `Implementation.tex`, `Abstract.tex`, `Conclusion.tex`, `Discussion.tex`: the self-evaluation is under way (one of two sessions run), not "still to come"; its results are not in the report.
- `SE.tex`: S-1's role is granted in production, but the finding stays open until its end-to-end deletion check has run (`docs/specs/BAC-63-security-review/findings.md`); `Discussion.tex` SG-3 says the same; the budget alert (S-13) was confirmed on 2026-12-09 (BAC-86), with the note that it may not fire while trial credits last; 36 spec folders on 2026-12-09.
- `Solution.tex`: deleting an item deletes the affected topics' summaries (`server/app/services/derived.py`); `deleted_identities` named as the twelfth table, without a user ID (`server/migrations/006_account_deletion.up.sql`); the engagement-event `CHECK` allows zero watched seconds (`001_initial.up.sql`); "every table includes `userId`" narrowed to tables that hold user data.

**Backup:** Git history.

## 2026-12-08 — BAC-65: revision 00009-hzd recorded

**Who:** Habib.

**Why:** R-14: every deploy between the first session and the last rating is recorded. `topictrail-api-00009-hzd` was made from the same image only to reload the sign-up allow-list for the BAC-18 test account.

**What changed:** `docs/specs/BAC-65-self-evaluation/results.md` section 1. Details in the BAC-65 change log.

**Backup:** Git history.

## 2026-12-08 — BAC-65: Habib's search and replay results

**Who:** Habib.

**Why:** Habib's search session and the replay of the first queries (BAC-65 plan step 4) are done; the report needs the numbers.

**What changed:** `docs/specs/BAC-65-self-evaluation/results.md`: Habib's column in section 1, Habib's figures in sections 2, 3, 4 (topic ratings), 6 and 7 (counts over `n`; medians, MRR@10 and Recall@10 are recomputed when pooled), the deviation that each task's text was the only query, and two limitations. Details in the BAC-65 change log.

**Backup:** Git history.

## 2026-12-07 — BAC-85: Editor removed from the Cloud Build account

**Who:** Samuel.

**Why:** BAC-85 plan step 2 (BAC-63 finding S-12).

**What changed:** In production, the Compute account that Cloud Build runs as now has the Cloud Build builder role instead of project-wide Editor. A build of `main` succeeded afterwards. The leftover BAC-47 Firebase Authentication Viewer grant on a person's account is gone. `OVERVIEW.md`'s KMS to-do is updated. Details are in `docs/specs/BAC-85-project-iam/CHANGELOG.md`.

**Backup:** Git history; README "Project IAM (BAC-85)" has the undo.

## 2026-12-07 — BAC-69 read-through: the dashboard's default search mode

**Who:** Samuel.

**Why:** Final read-through (BAC-69): the claims were checked against the repository.

**What changed:** `Implementation.tex`: Hybrid is the API's default, but the dashboard searches semantically by default (`dashboard/src/search.ts`, BAC-65).

**Backup:** Git history.

## 2026-12-07 — BAC-69 read-through: Solution, Problem and Background match the code

**Who:** Samuel.

**Why:** Final read-through (BAC-69): the claims were checked against the repository.

**What changed:**
- `Solution.tex`: twelve tables (with `deleted_identities`); one topic per item; summaries use the composite owner key too; the URL hash uses its own HMAC key; the topic name is encrypted, and the video ID, email and excluded sites are not; e5-small was chosen over Qwen3; topics are compared by homogeneity, completeness and V-measure (no BCubed); the search form has no filters yet; a higher watch ratio gives a higher engagement score, not a higher rank; the export lists what it holds.
- `Problem.tex` and `Project_Background.tex`: crypto-shredding covers the encrypted fields only; the never-captured paths are named; the content script matches every site, so the text no longer claims minimal host permissions.

**Backup:** Git history.

## 2026-12-07 — BAC-69 read-through: the plain-text video ID in the Introduction

**Who:** Samuel.

**Why:** Final read-through (BAC-69): the claims were checked against the repository.

**What changed:** `Introduction.tex`: the encryption claim names the plain-text YouTube video ID as the exception, as the Abstract, Discussion and Conclusion do (BAC-88).

**Backup:** Git history.

## 2026-12-07 — BAC-18: test cases match the code (review of #137)

**Who:** Samuel.

**Why:** Review of PR #137: some expected results in `docs/testing/test-cases.md` could not happen with the current code.

**What changed:** `docs/testing/test-cases.md`: TC-A01, A03, A05, D03, E02, E04, E05, G04, G06, J02 and the J and timing notes. In `docs/specs/BAC-18-test-plan/`: R-10, R-12 and R-16, plus the changelog. A missing entry in `docs/specs/BAC-17-summarization-design/CHANGELOG.md`. Details are in the BAC-18 change log.

**Backup:** Git history.

## 2026-12-07 — BAC-69 read-through: where the search time was measured

**Who:** Samuel.

**Why:** Final read-through (BAC-69): the claims were checked against the repository.

**What changed:** `Abstract.tex`: the 0.67 s search time was measured on a laptop, as the Conclusion says.

**Backup:** Git history.

## 2026-12-07 — BAC-69 read-through: security review status and counts

**Who:** Samuel.

**Why:** Final read-through (BAC-69): the claims were checked against the repository.

**What changed:** `SE.tex`: S-3's code is merged (only the production secret waits), S-12's Editor removal is done in production (BAC-85); 35 spec folders and 207 change-log entries on `main` on 2026-12-07.

**Backup:** Git history.

## 2026-12-07 — BAC-69 read-through: the line-ending problem is fixed

**Who:** Samuel.

**Why:** Final read-through (BAC-69): the claims were checked against the repository.

**What changed:** `Discussion.tex`: the migration line-ending problem made a deploy fail on 2026-12-03 and is fixed (`server/app/migrate.py`, `.gitattributes`, BAC-54).

**Backup:** Git history.

## 2026-12-07 — BAC-65: results template follows own tasks

**Who:** Samuel.

**Why:** #139 replaced the task swap with each person writing tasks for their own archive.

**What changed:** `docs/specs/BAC-65-self-evaluation/results.md`: section 1 and the limitations in section 8 match R-3, R-3a, R-16 and Decision 5.

## 2026-12-06 — BAC-18: own tasks and every test case on the test account

**Who:** Habib.

**Why:** BAC-65 now has each person write the tasks for their own archive (PR #139). Running test cases on our own accounts before BAC-65's sessions would show us our archives between writing and searching the tasks.

**What changed:** `docs/testing/evaluation-design.md` templates and checklist written for the owner, §2 argues the own-tasks design and its bias. `docs/testing/test-cases.md` runs every case on the test account, with filler items first, TC-G04 before the summary allow-list, and no deploy until BAC-65 is done. BAC-18 `requirement.md`, `plan.md` and `validation.md` to match. Details in `docs/specs/BAC-18-test-plan/CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-06 — BAC-18: evaluation design, task scripts and manual test cases

**Who:** Habib.

**Why:** The report's method section needs the evaluation design argued, and the supervisor's Testing Guide (2026-11-25) makes written manual test cases with recorded results mandatory. BAC-65 already fixes the task mix and the mode table, so BAC-18 adds what was missing (agreed with Samuel). The recruitment and consent outline was dropped on 2026-11-10.

**What changed:**
- New `docs/specs/BAC-18-test-plan/` with `requirement.md` (R-1 to R-19, decisions agreed 2026-12-06), `plan.md`, `validation.md` and `CHANGELOG.md`.
- New folder `docs/testing/`: `evaluation-design.md` (templates for known-item, single-fact and multi-item tasks with a writer's checklist; why own archives; the counterbalancing of the mode table with its counts; hot and cold; what a real user study would need) and `test-cases.md` (65 test cases in ten areas, positive, negative and destructive, with boundary cases; results to be filled in by the run).
- `docs/specs/BAC-65-self-evaluation/plan.md` step 3 points to the templates; BAC-17 `validation.md` §8 handover ticked; `OVERVIEW.md` lists `docs/testing/` and the spec folder.

**Backup:** Git history.


## 2026-12-06 — BAC-65: each person writes the tasks for their own archive

**Who:** Habib.

**Why:** Swapping tasks needed us to meet in person, and the evaluation was past its due date. A remote handover would put archive content in chat or in this public repository.

**What changed:** `docs/specs/BAC-65-self-evaluation/`: R-3, R-3a, R-6 and R-16, new Decision 5, plan step 3 and Risks, validation and the sheet template. Each person writes 12 tasks from their own archive, waits at least a day, then searches with the targets hidden. The report states that the searcher knew the targets.

## 2026-12-05 — BAC-69: the report no longer runs into the margin

**Who:** Samuel.

**Why:** A TeX Live 2026 build of `docs/report/main.tex` showed 14 lines running up to 82 pt into the right margin, mostly long `\texttt` names that LaTeX can't hyphenate, and the API table in the Solution chapter 2.5 pt too wide.

**What changed:**
- `docs/report/main.tex`: `\emergencystretch` of 3em, so a paragraph with a long code name gets more space between words instead of running over.
- `docs/report/Chapters/Solution.tex`: the API table's last column is 0.2 cm narrower, and `ConsentManager.revoke()` may break after the dot.
- `.github/workflows/ci.yml`: a `report` job builds the report with TeX Live (image pinned by digest), fails on an undefined reference or citation or an overfull line, and attaches `main.pdf` to the run.

**Backup:** Git history.

## 2026-12-05 — BAC-69: the topic grouping table fits the page

**Who:** Samuel.

**Why:** A TeX Live 2026 build showed Table `tab:topics` in the Implementation chapter 42 pt wider than the text, because the method names sat in one unbroken column.

**What changed:** `docs/report/Chapters/Implementation.tex`: the method column wraps at 3.8 cm. The build reports no overfull line in the chapter.

**Backup:** Git history.

## 2026-12-05 — BAC-88 step 2: count-only check of the stored video IDs

**Who:** Samuel.

**Why:** The stored IDs are only removed once a check shows none differs from its encrypted address.

**What changed:** New `server/app/check_video_ids.py` and the Cloud Run job `topictrail-check-video-ids` in `server/deploy/deploy.sh` (deployed, not scheduled). It prints four counts and nothing else. Details in `docs/specs/BAC-88-video-id-plaintext/CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-05 — BAC-88 step 3 prepared: drop the plain-text video ID column

**Who:** Samuel.

**Why:** Ready for when the check shows nothing would be lost and the owner says yes; removing production data can't be undone, so it isn't merged before that.

**What changed:** Migration `009_drop_platform_item_id`, `server/app/vacuum_items.py` for the table rewrite, the check job removed from the code and `deploy.sh`, tests. Details in `docs/specs/BAC-88-video-id-plaintext/CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-04 — BAC-85: the Cloud Build account gets the builder role (plan step 1)

**Who:** Samuel.

**Why:** BAC-85 plan step 1 (BAC-63 finding S-12): Cloud Build runs as the Compute account, which holds the project-wide Editor role.

**What changed:**
- `server/deploy/setup.sh` grants `roles/cloudbuild.builds.builder` to the Compute account and warns while it still holds `roles/editor`; it doesn't remove Editor (R-2).
- `server/README.md` gains "Project IAM (BAC-85)" with the removal, the check and the undo (R-3), and "Access you need" points to it.

**Backup:** Git history.

## 2026-12-04 — BAC-55, BAC-56: FR-5 numbers for the deployed code; OVERVIEW to-dos

**Who:** Samuel.

**Why:** BAC-56 `validation.md` section 4 still listed KEYWORD and HYBRID as "not available", although BAC-55 is merged and deployed. `OVERVIEW.md` still listed BAC-55, the redeploy from `main` and BAC-41 as to-dos.

**What changed:**
- `scripts/eval_search.py` ran on main `fcc5320` with the real model, in the same Linux x86-64 setup as the image. Recall@10 and the SEMANTIC numbers match the earlier runs; KEYWORD's and HYBRID's MRR and nDCG@10 are slightly lower than BAC-55's first run.
- BAC-56 `validation.md`: the KEYWORD and HYBRID rows now hold the numbers.
- BAC-55 `validation.md`: the re-run and the difference.
- `OVERVIEW.md`: removed the done BAC-55 block and the BAC-41 line; the BAC-54 block says production runs `main` and gives the backup retention, which replaces the "set the backup retention" to-do.

**Backup:** Git history.

## 2026-12-04 — BAC-69: first draft of the Implementation chapter

**Who:** Samuel.

**Why:** `Implementation.tex` still held the template text. The search section of `Solution.tex` still said the Hamming step keeps 50 candidates and binarises the raw vector, but production keeps 400 (BAC-56 Decision 4) and subtracts the model's centre vector first (BAC-45).

**What changed:**
- `docs/report/Chapters/Implementation.tex`: technologies and test counts per component; the extension, server (API, encryption, background jobs, search, deletion, summaries), dashboard, deployment, and testing and CI. Results: search quality per mode (BAC-55, BAC-56), the two-step search's recall and latency (BAC-56 §4), topic grouping (BAC-57 §4.2), plus what isn't measured yet.
- `docs/report/Chapters/Solution.tex`: `K` = 400, the centre vector, and a pointer to the measurement instead of "must be measured".
- Checked against the code and specs; the 4 December search numbers are the re-run in PR #125.

**Backup:** Git history.

## 2026-12-04 — BAC-69: stale statements in the report

**Who:** Samuel.

**Why:** Read-through for BAC-69. `Solution.tex` still said the qualifying rule for web pages was not fixed, although BAC-7, BAC-49 and BAC-78 fixed it. The report also didn't say that deleted items stay in the database backups until they expire, which `OVERVIEW.md` and the BAC-43 spec ask for.

**What changed:**
- `docs/report/Chapters/Solution.tex`: the page rule (30 s of active dwell, 25 % scroll depth, 30 s idle cutoff, depth per `<article>` in `web-dwell-scroll-v2`, proposed defaults), and one sentence after crypto-shredding. Single deleted items stay in the daily Cloud SQL backups for up to 7 days (7 daily backups, point-in-time recovery off, checked 2026-12-04). The OVERVIEW to-do for the privacy text stays.
- `Solution.tex`, found in a later read-through: crypto-shredding now names the daily backups (point-in-time recovery is off, so there are no point-in-time backups); the YouTube video ID is named as stored in plain text (until BAC-88 removes it); and a delete now deletes the summaries of affected topics, as BAC-58 R-11 and the API description say, instead of keeping them marked stale with the deleted material in them.

**Backup:** Git history.

## 2026-12-04 — BAC-85: spec for tidying project IAM

**Who:** Samuel.

**Why:** BAC-63 finding S-12: the default Compute account, which Cloud Build runs as, holds the project-wide Editor role, and the three owners haven't been confirmed. The temporary Firebase Authentication Viewer grant from the BAC-47 live test is still on a person's account.

**What changed:** New `docs/specs/BAC-85-project-iam/` with `requirement.md`, `plan.md`, `validation.md` and `CHANGELOG.md`. `OVERVIEW.md` lists the folder and points the BAC-47 to-do to R-6.

**Backup:** Git history.

## 2026-12-04 — BAC-59 R-32: delete confirmations mention the backups

**Who:** Samuel.

**Why:** Deleting items keeps the account's key, so the deleted rows stay in the daily Cloud SQL backups for up to 7 days. `OVERVIEW.md` and the BAC-43 spec ask that the privacy text say so; the dashboard's delete confirmations didn't.

**What changed:**
- BAC-59 R-32 (requirement, plan, validation): the row, range and delete-all confirmations say "Copies stay in the database backups for up to 7 days, until those backups expire."
- `dashboard/src/PrivacyPage.tsx` (`BACKUP_NOTE`), `App.tsx`; tests in `PrivacyPage.test.tsx` and `App.test.tsx`.
- `docs/proposals/bac30-privacy-notice/notice-draft.md`: the same fact after the account-deletion sentence.
- `OVERVIEW.md` is left alone here because PR #125 rewrites the same block; its to-do for the report and the privacy text is closed once this, #125 and #126 are merged.

**Backup:** Git history.

## 2026-12-04 — BAC-69: the Abstract states the results

**Who:** Samuel.

**Why:** The Abstract described the design but gave no results, and said topics are "summarised", while summaries are switched off in production until the endpoint runs.

**What changed:** `docs/report/Chapters/Abstract.tex`: summaries are described as built and tested but switched off; a closing paragraph gives the results from the Implementation and Conclusion chapters (94 % of the targets in the top ten, V-measure 0.533 against 0.003 for k-means, 0.67 s at 25 000 chunks against the 500 ms target) and the open points (the plain-text video ID, the evaluation on our own archives). Habib's text is otherwise unchanged.

## 2026-12-04 — BAC-69: first draft of the Software Engineering Practices chapter

**Who:** Samuel.

**Why:** `SE.tex` still held the template text.

**What changed:**
- `docs/report/Chapters/SE.tex`: how we planned (two-week cycles in Linear, biweekly reports), the spec-first workflow with a traceability example (BAC-42 R-8 from requirement to tests and code), branches, pull requests and review (counts from GitHub on 2026-12-04), code quality checks, the three levels of tests, the server's layers, migrations and scripted deploys, privacy as a design constraint, and the security and dependency practices. It points to the Implementation chapter for tools and test counts and to the Discussion for what worked. Checked against the code, specs, CI file and GitHub; rules that had exceptions (review before merge, spec before code) are stated as rules with their exceptions.
- `Implementation.tex`, `Discussion.tex`: the review rule says that a few early pull requests were merged without it.

## 2026-12-04 — BAC-69: first draft of the Conclusion chapter

**Who:** Samuel.

**Why:** `Conclusion.tex` still held the template text.

**What changed:** `docs/report/Chapters/Conclusion.tex`: half a page answering the problem statement (what the system does and where it runs), the main results (search quality, topic grouping, the cost of per-user encryption on search speed, what is not yet measured) and the key takeaways from the Discussion. Every figure is taken from the Implementation and Discussion chapters.

## 2026-12-04 — BAC-69: first draft of the Discussion chapter

**Who:** Samuel.

**Why:** `Discussion.tex` still held the template text.

**What changed:** `docs/report/Chapters/Discussion.tex`: how far each sub-goal (SG-1 to SG-6) is met; the challenges recorded in the specs and this change log (encryption against search speed, the e5 vectors' shared direction and language signal, the Hugging Face region, deletion and consent defects found in review, the extension's service-worker lifetime, migration line endings); which practices worked; lessons for future projects. Every statement was checked against the change log, specs and code. Habib and Samuel add their own reflections before it is final.

## 2026-12-04 — BAC-88: spec for removing the plain-text YouTube video ID

**Who:** Samuel.

**Why:** `content_items.platform_item_id` is the only captured value stored in plain text: for a YouTube item it is the video ID, so the database shows which videos each user captured. The encrypted address already holds the same ID.

**What changed:** New `docs/specs/BAC-88-video-id-plaintext/`: the server stops storing the ID and works it out from the decrypted address, the API stays the same, a mismatching upload is refused, and the values are removed (and the table rewritten) only after a count-only check shows no difference and the owner agrees; backups keep them for up to 7 more days.

## 2026-12-04 — BAC-88 step 1: the server stops storing the YouTube video ID

**Who:** Samuel.

**Why:** The video ID was the only captured value kept in plain text. It is already inside the encrypted address.

**What changed:** Server only: uploads store `NULL` in `content_items.platform_item_id`, responses take `platformItemId` from the decrypted address, and a YouTube upload whose ID and address differ is refused. The API is unchanged. Details in `docs/specs/BAC-88-video-id-plaintext/CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-03 — BAC-80: identity pepper from Secret Manager (code)

**Who:** Samuel.

**Why:** BAC-63 finding S-3: production uses the development pepper for deleted-identity tombstones. Plan step 2 of `docs/specs/BAC-80-identity-pepper/`.

**What changed:**
- `server/deploy/env`: `PEPPER_SECRET_NAME=topictrail-identity-pepper`.
- `deploy.sh`: before the service deploy it checks whether the secret has an enabled version and whether the deployed service already has `TOPICTRAIL_IDENTITY_PEPPER`. Usable: grant `topictrail-api` accessor and add one `pepper_secret` to both the service's and the reconciler job's `--set-secrets` (R-3). Not usable and no pepper in production: say so and deploy as before. Not usable but a pepper in production: stop (R-4). Only "Cannot find service" counts as no pepper in production, and only "not found" makes the secret not usable; any other failure of either lookup stops the deploy and shows gcloud's error.
- `app/reconcile.py`: `ReconcileResult` carries the number of accounts still waiting for deletion and of tombstones from the last 24 h; each run logs them on one `reconcile gate:` line, numbers only (R-6, Decision 3). The docstring points manual runs at the job (R-3). `repo/users.count_marked` and `repo/deleted_identities.count_recent` give the counts.
- `tests/test_account_pg.py`: the gate counts before and after a failed and a finished deletion, and the reconciler's own log lines hold no UID, user id or key name.
- `server/README.md`: the reconciler section says manual runs go through the job; a new "Identity pepper (BAC-80)" section with the owner's steps.

**Backup:** Git history.

## 2026-12-03 — BAC-63: spec brought up to date (review of PR #88)

**Who:** Samuel.

**Why:** Habib's review: BAC-81 (PR #112) and BAC-83 (PR #107) answered Decision 4 and open question 1, and the PRs the spec listed as open have merged.

**What changed:** `docs/specs/BAC-63-security-review/requirement.md`, `plan.md`, `validation.md` and its `CHANGELOG.md`; `OVERVIEW.md` lists the spec folder.

**Backup:** Git history.

## 2026-12-03 — Deploy: migrations failed on line endings

**Who:** Samuel.

**Why:** Deploying main (fcc5320) on 2026-12-03 stopped at the migrations job with "Applied migration has changed: 001_initial"; the service kept its revision. The earlier images were built from a Windows checkout, where `text=auto` turns the SQL files into CRLF, so production's ledger holds checksums of CRLF files. A build from a macOS checkout has LF files, which hash differently although the SQL is the same.

**What changed:**
- `server/app/migrate.py`: an applied migration matches its ledger checksum as it is, or with LF or CRLF line endings; any other change is still rejected. New ledger rows are written as before.
- `server/tests/test_migrations.py`: applying CRLF files and then checking LF files passes; a real edit still fails.
- `.gitattributes`: `server/migrations/*.sql` keep LF in every checkout.
- `server/README.md` and BAC-28 `validation.md` say the same. The OVERVIEW to-do that named this problem is removed.

**Deployed meanwhile (2026-12-03, 22:00 UTC):** so BAC-65 could go ahead, main (fcc5320) was deployed from a checkout with `core.eol=crlf`, which gives the migration files the same bytes as the earlier images (checked file by file against the 745616e build source). The tag of the first, LF-built image was removed so `deploy.sh` built again. Migrations 001 to 007 matched, 008 was applied, and revision `topictrail-api-00007-d4f` serves all traffic. `/health` answers 200; the hosting headers and the API's 404 are as in `dashboard/README.md`; `/v1/items` without a token answers 401. The dashboard was published from the same commit. A manual run of `topictrail-reconcile` finished with 0 deletions and 0 failures (M19), and the sweep and reconciler schedules are enabled. Later the same evening the Secret Manager secret `topictrail-signup-allowlist` was created (BAC-42 R-19, BAC-82) with the four Google accounts that had already signed up, Samuel's two and Habib's two, as Samuel decided. `deploy.sh` ran again with the same image, and revision `topictrail-api-00008-vl9` reads the list; `/health` answers 200. The addresses are only in the secret, not in this repository. The database wasn't changed by hand. Once this PR is merged, a normal checkout deploys again.

**Backup:** Git history.

## 2026-12-03 — BAC-84: production requires TLS

**Who:** Samuel.

**Why:** BAC-84 plan step 2 (BAC-63 finding S-11).

**What changed:** The Cloud SQL instance `topictrail-db` now has `sslMode` `ENCRYPTED_ONLY`; the migrate job still connects. Details in `docs/specs/BAC-84-cloud-sql-tls/CHANGELOG.md`.

**Backup:** Git history; `server/README.md` gives the undo.

## 2026-12-03 — BAC-84: require TLS on new Cloud SQL instances, and warn on old ones

**Who:** Samuel.

**Why:** Plan step 1 of the BAC-84 spec (BAC-63 finding S-11).

**What changed:**
- `server/deploy/setup.sh`: `--ssl-mode=ENCRYPTED_ONLY` on create. A re-run warns about an existing instance that doesn't require TLS, and doesn't change it.
- `server/README.md`: the "Cloud SQL TLS (BAC-84)" section, with the owner's patch, the check and the undo.
- An entry in `docs/specs/BAC-84-cloud-sql-tls/CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-03 — BAC-84: spec for requiring TLS on the Cloud SQL instance

**Who:** Samuel.

**Why:** BAC-63 finding S-11: the instance accepts connections without TLS. Only the connector reaches it today, and the connector always encrypts, but a later change could open a plain connection.

**What changed:**
- New `docs/specs/BAC-84-cloud-sql-tls/` with the requirements, plan, validation and change log.
- `OVERVIEW.md`: the spec list.

**Backup:** Git history.

## 2026-12-03 — BAC-80: spec for setting the identity pepper in production

**Who:** Samuel.

**Why:** BAC-63 finding S-3: production uses the development pepper, which is in the public source code, for the deleted-identity tombstones.

**What changed:**
- New `docs/specs/BAC-80-identity-pepper/` with the requirements, plan, validation and change log.
- `OVERVIEW.md`: the spec list.

**Backup:** Git history.

## 2026-12-02 — BAC-65: sheet template for the evaluation

**Who:** Samuel.

**Why:** Plan step 2 of BAC-65: both people need the same sheet before the tasks are written.

**What changed:** New `docs/specs/BAC-65-self-evaluation/sheet-template.md`, with headers and questions only, and an entry in that folder's `CHANGELOG.md`.

**Backup:** Git history.

## 2026-12-02 — Search mode switch (BAC-65 Decision 2)

**Who:** Samuel.

**Why:** The BAC-65 evaluation compares KEYWORD, SEMANTIC and HYBRID from the dashboard, and the dashboard always sent SEMANTIC until the follow-up named in BAC-60 Decision 2 added a switch. The default stays SEMANTIC (Habib's review): KEYWORD and HYBRID answer `422` above BAC-55's candidate cap of 2 000 items.

**What changed:**
- `dashboard/src/search.ts`: `searchItems` takes the mode (default `SEMANTIC`) in place of the `SEARCH_MODE` constant.
- `SearchForm.tsx`: a "Mode" choice (Semantic, Keyword, Hybrid). Changing it doesn't search; the next search uses it.
- `App.tsx`: the shown and pending search keep their mode, so Load more and the re-run after a delete continue in the same mode.
- A first-page `422` in Keyword or Hybrid says "Too many items for Hybrid or Keyword search. Choose Semantic." instead of the text-length message (BAC-55 R-20's candidate cap); an account change resets the mode to Semantic.
- BAC-60 `requirement.md` R-3 and Decision 2, `plan.md`, `validation.md`, BAC-65 Decision 2, `plan.md`, `validation.md`, `dashboard/README.md`: describe the switch and the default.
- Tests in `search.test.ts` and `App.test.tsx`; the existing ones still expect `SEMANTIC` by default.

**Backup:** Git history.

## 2026-12-02 — BAC-65: spec for the evaluation on our own archives

**Who:** Samuel.

**Why:** BAC-65 is due 2026-12-04 and had no spec. The report's evaluation and Discussion chapters need results from both archives, and the repository is public, so the rules for keeping archive content out of it have to be agreed before anyone writes a task.

**What changed:**
- New `docs/specs/BAC-65-self-evaluation/` with `requirement.md`, `plan.md`, `validation.md` and `CHANGELOG.md`:
  - privacy rules: no archive content in the repository, and private sheets;
  - 12 swapped retrieval tasks per person, with a fixed mode table and the first query replayed in all three modes;
  - owner ratings of topics and summaries, a SUS and privacy-control self-report, and the limitations to state.
- `OVERVIEW.md`: the spec list.

**Backup:** Git history.

## 2026-12-02 — BAC-82: the extension says when sign-up is closed

**Who:** Samuel.

**Why:** With the sign-up allow-list (BAC-42 R-19), a Google account that isn't on the list gets `401 SIGNUP_CLOSED`. The extension treated every second `401` as an expired session, so that user was told "Your session has ended. Sign in again." and would loop through sign-in without learning why. The dashboard already shows its own message for this code.

**What changed:**
- BAC-42 `requirement.md` R-19, `plan.md` step 9, `validation.md` (extension tests); BAC-32 `requirement.md` R-10 and its `validation.md` row: the exception for `SIGNUP_CLOSED`.
- `extension/lib/syncClient.ts`: a second `401` whose code is `SIGNUP_CLOSED` fails with that code instead of `SESSION_EXPIRED`.
- `extension/lib/syncScheduler.ts`, `auth.ts`: it signs out like an expired session (no retry, the queue is kept) and leaves the notice `SIGNUP_CLOSED`.
- `extension/entrypoints/popup/SignInScreen.tsx`, `MainScreen.tsx`: "This Google account isn't allowed to use TopicTrail yet."
- `extension/lib/types.ts`, `apiTypes.ts`, `extensionStorage.ts`: the new code and the `SignInNotice` type.

**Backup:** Git history.

## 2026-12-02 — BAC-65: results file with empty tables

**Who:** Samuel.

**Why:** The first part of BAC-65 plan step 6, so only the numbers are left after the sessions.

**What changed:** New `docs/specs/BAC-65-self-evaluation/results.md` with empty tables and the limitations, marked as not run yet, and an entry in that folder's `CHANGELOG.md`.

## 2026-11-29 — BAC-82: only allowed emails can sign up (BAC-63 S-5)

**Who:** Samuel.

**Why:** BAC-63 finding S-5: any Google account that got past the OAuth consent screen got an account and a KMS key. The consent screen in Testing mode is the only barrier, and it is a console setting that is easy to change. A second barrier belongs in the server.

**What changed:**
- BAC-42 `requirement.md`: new R-19. `plan.md` step 9, `validation.md` (`tests/test_signup.py`, manual check M7).
- `app/config.py`: `signup_allowed(email)` reads `TOPICTRAIL_SIGNUP_ALLOWLIST` (emails, or `*`). Unset, it allows anyone with the local key backend and nobody with Cloud KMS.
- `app/accounts.py`: a first request whose email isn't allowed gets `401 SIGNUP_CLOSED` before a key is made. Existing accounts are never refused. `app/problems.py`: the title.
- `openapi.yaml`: `SIGNUP_CLOSED` in the `Problem` codes and the `401` text.
- `server/deploy/deploy.sh` and `env`: the list comes from the Secret Manager secret `topictrail-signup-allowlist` if it exists (the repository is public, so the emails stay out of it); without it, nobody new can sign up.
- `server/README.md`: "Who can sign up".
- `dashboard/src/api.ts`: `SIGNUP_CLOSED` shows "This Google account isn't allowed to use TopicTrail yet." instead of "session expired".

**Backup:** Git history.

## 2026-11-29 — BAC-79: run the deletion reconciler every hour (BAC-63 S-2)

**Who:** Samuel.

**Why:** BAC-63 finding S-2: nothing ran `python -m app.reconcile` in production, so an account deletion whose Firebase, KMS or database step failed would stay half-done. BAC-42 left the schedule to BAC-54.

**What changed:**
- BAC-54 `requirement.md`: new R-12b. `plan.md` (deploy step) and `validation.md` (manual check M19, definition of done) match.
- `server/deploy/deploy.sh`: after the service, creates or updates the Cloud Run job `topictrail-reconcile` (same image, `topictrail-api`, the service's Firebase and KMS settings, the database secret), grants `topictrail-tasks` `roles/run.invoker` on that job only, and creates or updates the Scheduler job `topictrail-reconcile` (hourly at half past) that starts it through the Cloud Run Admin API.
- `server/deploy/env`: `RECONCILE_JOB`, `RECONCILE_SCHEDULER_JOB`, `RECONCILE_SCHEDULE`.
- `server/README.md`: the reconciler in the resources table and the pause commands.

**Backup:** Git history.

## 2026-11-29 — BAC-81: per-user rate limits on upload, search and export (BAC-63 S-4, S-6)

**Who:** Samuel.

**Why:** BAC-63 findings S-4 and S-6: one signed-in user could use up the server's CPU, memory and KMS calls with uploads, searches or exports. `openapi.yaml` promised `429` on upload and export, but nothing enforced it.

**What changed:**
- New `docs/specs/BAC-81-rate-limits/` (`requirement.md` R-1 to R-8, `plan.md`, `validation.md`, `CHANGELOG.md`).
- `server/app/rate_limit.py`: an in-process sliding window per user (the same class as BAC-58's), `enforce()`, and limits of 60 uploads a minute, 30 searches a minute and 10 exports an hour. `ApiError` takes `headers` for `Retry-After`.
- `api/routes.py`, `api/browse_routes.py`, `api/privacy_routes.py`: the checks. Listing without `q` is not limited.
- After BAC-58 merged: its two summary windows live in `rate_limit.py` beside these (all five in `ALL`, so tests reset them together), and `api/summary_routes.py` uses `enforce()` instead of its own copy of the same check.
- `openapi.yaml`: `429` on `searchItems`.
- `tests/test_rate_limit.py`; `conftest.py` empties the windows before each test.
- `OVERVIEW.md`: the specs list; `server/README.md`: the limits.
- Review (Habib): Decision 3 says the dashboard searches only on submit (BAC-60 Decision 1), and Load more counts as a search.

**Backup:** Git history.

## 2026-11-29 — BAC-58 code: review fixes (PR #109)

**Who:** Samuel.

**Why:** The PR #109 review requested changes, and Habib had not replied 12 hours later, so Samuel made them (as agreed for stalled reviews), following the spec fixes in PR #108.

**What changed:**
- `server/app/jobs/summarize_topic.py`: the topic, members and chunks are read in one transaction under `topics.lock_user` (R-5.2), so a summary can't be built from a name that a delete cleared. An account marked for deletion (no usable UID) is refused before any read, again under the topic lock, before each model call and in the store step. Clearing the marker is a compare-and-clear with the value the job read (R-5.8).
- `repo/summaries.py`: `delete_for_topics` sets the marker only on topics whose summary it deleted, with a new value (R-11, R-5.8); `clear_request` takes the expected value; `lost_requests` skips accounts marked for deletion (R-12); `TopicInput.requested_at`.
- `repo/users.py`: `firebase_uid` is `None` for an account marked for deletion, so the allow-list refuses it in the job, after a regroup and in the sweep (R-5.1).
- `summary/limits.py`, `jobs/sweep.py`, `services/summary_service.py`: `REQUEST_TIMEOUT` is now `SUMMARY_REQUEST_TIMEOUT`.
- `api/openapi.yaml`: the `202` description is quoted (the api-spec lint failed on the comma).
- Tests: `test_an_account_marked_for_deletion_causes_no_call`, `test_a_failing_job_keeps_a_request_made_while_it_ran`, `test_the_read_waits_for_the_topic_lock`, `test_a_deletion_marked_during_the_job_stops_the_next_call` (`test_summarize_pg.py`); `test_a_topic_without_a_summary_gets_no_request_when_it_loses_a_member`, `test_nothing_is_queued_for_an_account_marked_for_deletion`, `test_a_delete_during_a_failing_job_keeps_its_rebuild` (`test_summary_lifecycle_pg.py`).

**Backup:** Git history.

## 2026-11-29 — Server dependencies installed from a lock file (BAC-63 S-7, BAC-83)

**Who:** Samuel.

**Why:** The image ran `pip install .` on version ranges with no lock file, so every build could resolve versions other than the audited ones (BAC-63 finding S-7). Open question 1 of BAC-63 asked whether to fix it now; this takes the fix the findings propose, and it can be dropped if Habib prefers to accept the risk.

**What changed:**
- `server/requirements.lock`: the 85 runtime packages (71 before BAC-57's topic packages from PR #102 were merged in) at exact versions with hashes, from `uv pip compile` for Linux x86-64 and Python 3.12. `pip-audit` finds no known vulnerability in them.
- `server/Dockerfile`: installs the lock with `--require-hashes`, then the app with `--no-deps`. `requirements-nodeps.txt` (`bertopic`, BAC-57 R-9a) now carries its PyPI hashes and is installed with `--require-hashes` too. `.gcloudignore` comment updated.
- CI (`server` job): installs the lock before the tests, checks that the regenerated lock equals the committed one, runs `pip-audit` on it.
- BAC-54 `requirement.md` R-3a, a `validation.md` row; `server/README.md` says how to update the lock.

**Backup:** Git history.

## 2026-11-29 — BAC-58: summaries code (job, endpoints, contract)

**Who:** Habib.

**Why:** BAC-58's spec (PR #108) is written; the code follows it, stacked on the spec branch so both can be reviewed together.

**What changed:**
- `server/`: migration `008_summaries`, `app/summary/`, the `summarize_topic` job, the summary routes (`GET`, `POST`, `POST …/expand`) behind the allow-list and rate limits, `hasSummary`, summaries in the export, deletes and regroups that delete or mark summaries, a mock endpoint (`scripts/mock_llm.py`, compose service `mock-llm`). README section "Summaries (BAC-58)".
- `docs/design/api/openapi.yaml`: `sections[].sourceIds`, `omittedItemCount`, `403 SUMMARIES_DISABLED` on the three operations, the *Deleting* text (summaries are deleted, not marked stale), `hasSummary` and `isStale` described, FR-O/FR-P/FR-Q named next to FR-7/FR-8/FR-9.
- `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`: `summaries` FK to topics is same-owner, `sections` contents, `summary_sources.position`, storage-only `topics.summaryRequestedAt`, the delete note. `TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`: `Summary.omittedItemCount`.
- `docs/specs/BAC-58-summaries/`: R-5.2 and R-5.6 refined, a validation row and a status section; the feature changelog has the details.
- `OVERVIEW.md`: BAC-58 follow-ups in the to-dos.

**Backup:** Git history.

## 2026-11-29 — BAC-58 spec: review fixes (PR #108)

**Who:** Samuel.

**Why:** The PR #108 review requested four changes, and Habib had not replied 12 hours later, so Samuel made them (as agreed for stalled reviews).

**What changed:**
- `docs/specs/BAC-58-summaries/requirement.md` R-11: the rebuild marker is set only on topics whose summary was just deleted, so a delete or regroup never starts a model call for a topic without a summary.
- R-5.1: the job also refuses accounts marked for deletion; R-11 and R-12 don't queue for them.
- R-5.2: the topic, members and chunks are read in one transaction under the topic lock; a stale topic ends `DONE`; a `NULL` marker ends the job.
- New R-5.8: every clear of the marker by the job is a compare-and-clear.
- R-7, R-12: the marker timeout is `SUMMARY_REQUEST_TIMEOUT`, not Cloud Run's `REQUEST_TIMEOUT`.
- §1 and R-6: two instances may run one topic's job at once; the store check keeps the result right.
- `validation.md`: rows for each of these.

**Backup:** Git history.

## 2026-11-29 — BAC-58 spec: the endpoint token (BAC-87, BAC-63 S-17)

**Who:** Samuel.

**Why:** BAC-63 finding S-17: BAC-58 needed a requirement that the Hugging Face token can only call our endpoint. The other two parts of S-17 (no content in logs, per-user `429`) were already R-19 and R-9.

**What changed:** `docs/specs/BAC-58-summaries/`: new R-17a, a manual check in `validation.md`, and a `CHANGELOG.md` entry.

**Backup:** Git history.

## 2026-11-29 — BAC-58: summaries spec

**Who:** Habib.

**Why:** BAC-57 is merged, so summaries can be built per topic. BAC-17 fixed the prompt, output and evaluation; BAC-58 needs its storage, job, queueing, endpoints, endpoint client, rate limits and mock endpoint agreed before code.

**What changed:**
- New `docs/specs/BAC-58-summaries/` (`requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md`). It applies BAC-17 unchanged and answers BAC-17's contract questions 1, 2, 3, 12 and 13 (proposed: per-section `sourceIds` and `omittedItemCount` in `Summary`; `403 SUMMARIES_DISABLED`; a deleted item's summaries are deleted, not marked stale).
- The Linear scope's "marked `isStale`, may still contain deleted material" is replaced by BAC-17 R-14a; the report must not say a summary can hold deleted material.
- `OVERVIEW.md`: the specs list names the new folder. `openapi.yaml` and the diagrams change in the code pull request (plan step 1).

**Backup:** Git history.

## 2026-11-29 — BAC-57, merge of main (BAC-55): the topic filter in every search mode

**Who:** Samuel (merging main into PR #102).

**Why:** BAC-55 (PR #105) moved the shared item filters into `items.filter_clauses` and switched on `KEYWORD` and `HYBRID`. Without the topic filter in those modes, `HYBRID` (the default) with `topicId` would also have returned items outside the topic through its keyword half.

**What changed:**
- `items.filter_clauses` takes `topic_id`; `list_page`, `count_for_search`, `texts_for_search` and `chunks.bins_for_search` pass it, and `keyword_rank` hands it on.
- `requirement.md` R-23 covers every search mode; a `validation.md` row and `test_keyword_and_hybrid_search_inside_a_topic_rank_only_its_members`.

## 2026-11-28 — BAC-63: security review carried out, findings written up

**Who:** Samuel.

**Why:** The deployed system will hold our own real browsing history from the evaluation (BAC-65) on, and the report makes privacy claims about it. `docs/specs/BAC-63-security-review/` (spec in PR #88) set the scope and the "blocking" test.

**What changed:** New `docs/specs/BAC-63-security-review/findings.md`: STRIDE tables for nine trust boundaries, the dependency audit of the extension, dashboard and server, the endpoint table, the extension and dashboard checks, a read-only check of the deployed Google Cloud and Firebase settings, 19 findings with outcomes, and the summary for the report. One finding is blocking: the API's service account cannot delete Firebase users, so account deletion would stop at its first step in production (fix in PR #95; the owner still has to run `setup.sh` once). The development-only npm findings are fixed in PR #96. The rest are accepted with reasons or tracked as Linear issues BAC-79 to BAC-87. No deployed configuration was changed. `OVERVIEW.md` already lists the spec folder.

**Backup:** Git history.

## 2026-11-28 — The API service account can delete Firebase users (BAC-63 S-1)

**Who:** Samuel.

**Why:** The security review (BAC-63) found that `topictrail-api` holds Firebase Authentication Viewer, which cannot delete users. In production `DELETE /v1/account` would stop at its first step, so a deleted account would stay in the database with its key alive, against NFR-8 and the privacy notice. No production account has been deleted yet.

**What changed:** `server/deploy/env` and `setup.sh` add the custom role `topictrailAuthDelete` (only `firebaseauth.users.delete`) for `topictrail-api`; `server/tests/test_deploy_iam.py` checks it; BAC-54's R-4, validation (new M18), change log and the server README are updated. The owner still has to run `setup.sh` once.

---

## 2026-11-28 — Development-only npm updates in extension and dashboard (BAC-63)

**Who:** Samuel.

**Why:** The BAC-63 security review's `npm audit` showed moderate findings in the lint tooling (`typescript-eslint`, `minimatch`) in both projects and in `node-forge`, which only the extension's `web-ext` dev runner uses.

**What changed:** `extension/package-lock.json` and `dashboard/package-lock.json` only, from `npm audit fix` (no `--force`, no `package.json` change). Every changed package is a development dependency; the production dependency set is identical, so `npm audit --omit=dev` gives the same four high findings as before (`@grpc/grpc-js`, not in either build). Lint, compile, tests and build pass in both projects. The remaining `npm audit` result is those four findings.

**Backup:** Git history.

---

## 2026-11-28 — Review fix: account deletion takes the topic lock first (BAC-57 R-21d)

**Who:** Samuel (review of PR #102, pushed to Habib's branch after no reply in 12 h).

**Why:** `finish_deletion` locked the users row, then its cascade locked the user's items and topics. The embed job takes the topic lock, then item and topic rows, then updates the users row. The two could deadlock, and the deletion would fail and wait for the reconciler.

**What changed:**
- `app/services/privacy_service.py`: `finish_deletion` calls `topics.lock_user` before `users.claim_marked`.
- `requirement.md`: new R-21d. `validation.md`: a test row for it.
- `tests/test_account_pg.py`: `test_deletion_takes_the_topic_lock_before_the_users_row`.

## 2026-11-28 — BAC-57: topic grouping, code steps 2 to 6

**Who:** Habib.

**Why:** BAC-61 (dashboard topics view) and BAC-58 (summaries) wait on topics. The plan builds a working end-to-end path first and adds the evaluation (step 7) and the export after.

**What changed:**
- `server/`: migration `007_topics`; `app/topics/` (item vectors, BERTopic and the k-means baseline, keyword names, stable IDs); the `regroup_topics` job with its triggers, debounce, stale marks and sweep; deletes that mark and unname the topics they touch; `GET /v1/topics`, the `topicId` filter and `topicIds`. `bertopic` is installed with `--no-deps` (`requirements-nodeps.txt`), so PyTorch is not; the Dockerfile warms numba's cache. README section "Topics (BAC-57)".
- `docs/design/api/openapi.yaml`: `Topic.name` is nullable (a topic that lost an item is unnamed until rebuilt); notes on `topicId`, `topicIds`, `hasSummary` and the `GET /v1/topics` rules. BAC-61 should show a `null` name as "Updating…".
- `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`: `topics.name` encrypted and nullable, `algorithm` values, `staleSince`; `UNIQUE (userId, contentItemId)` on `topic_memberships`; the storage-only `users.topicsBuiltVersion` and `topicsSkippedVersion`; the delete note says a topic's name is erased until the rebuild. The class diagram already has `Topic —groups→ ContentItem` and is unchanged.
- `docs/specs/BAC-57-topic-grouping/`: R-9 and R-16 record two findings from step 3, a validation row is reworded, and the feature changelog has the details and test counts.
- The export (BAC-44, merged as PR #69) now lists the topics and each item's `topicIds` (BAC-57 R-24); `formatVersion` stays 1.
- `OVERVIEW.md`: BAC-57 follow-ups added to the to-dos.

**Backup:** Git history.

---

## 2026-11-28 — BAC-55: review fixes (PR #105)

**Who:** Habib; review fixes by Samuel.

**Why:** Review of PR #105: the spec still asked for `HYBRID` at 25 000 items and a 5 000 cap; the combining-mark table grew with the characters of users' texts for the life of the process; the cap tests didn't cover the boundary or the logs; items stored between the count and the reads could be decrypted past the cap.

**What changed:**
- `requirement.md` R-16 and R-20.4: `HYBRID` is measured up to 5 000 items, with the reason. `plan.md`: the cap is 2 000 and the `HYBRID` bench sizes are the ones run. `validation.md`: the cap rows match the tests, and the API test heading names `test_search_keyword_pg.py`.
- `app/search/keyword.py`: `_marks()` is a fixed table of every combining mark, built once from Unicode data, instead of a per-character cache. `_fold` returns the same text.
- `keyword_rank` stops decrypting at `KEYWORD_MAX_CANDIDATES`, even if items arrived after the count. R-20.5 and the plan say so.
- Tests: `test_the_cap_is_inclusive_and_its_422_is_not_logged`, `test_items_stored_after_the_count_are_not_read_past_the_cap`.

## 2026-11-28 — BAC-55: keyword search and HYBRID switched on (code)

**Who:** Habib.

**Why:** BAC-55 spec (PR #93) agreed; FR-5 needs keyword search as the baseline.

**What changed:** `server/` keyword ranking (BM25 in memory over decrypted title and description, no stored index), `HYBRID` and the default `mode` now answer (RRF of keyword and semantic). Keyword candidate cap measured and set to 2 000 items. `openapi.yaml`, `docs/design/TopicTrail_High_Level_Architecture.md`, server and dashboard READMEs, notes in the BAC-41, BAC-56 and BAC-60 specs. Measurements in `docs/specs/BAC-55-keyword-search/validation.md` §4. Merged with `main` after BAC-44's `item_crypto` refactor: keyword search decrypts with its `TABLE`.

---

## 2026-11-28 — BAC-61: code review fixes (PR #103)

**Who:** Habib.

**Why:** Review of #103, following the spec fixes in #98: Generate failed with a generic error on every topic until BAC-58 is deployed, and item titles shared the summary's heading level.

**What changed:** `dashboard/src/SummaryPanel.tsx`, `summary.ts`, `TopicsPage.tsx`, `ItemRow.tsx` and their tests; `dashboard/CHANGELOG.md`, the BAC-61 spec `CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-28 — BAC-61: spec review fixes (PR #98)

**Who:** Habib.

**Why:** Review of #98 and #103: until BAC-58 is deployed, Generate failed with a generic error on every topic and kept coming back; the topic page's item titles had the same heading level as the summary's source list.

**What changed:** `docs/specs/BAC-61-topics-view/` `requirement.md` (R-6, R-13, R-17, Decision 10), `plan.md` (steps 1 and 4), `validation.md` (two rows), `CHANGELOG.md`. `main` merged into the spec branch (conflicts in this file and `OVERVIEW.md`).

**Backup:** Git history.

---

## 2026-11-28 — BAC-61: dashboard topics view and topic summary (code)

**Who:** Samuel.

**Why:** BAC-61 code, following the spec in `docs/specs/BAC-61-topics-view/` (PR #98). A signed-in user can open Topics, see topics largest first, open one, read its items and a machine-written summary with links to its sources, expand it, and ask for a new one.

**What changed:** `dashboard/`: new `ItemRow.tsx`, `topics.ts`, `summary.ts`, `TopicsPage.tsx`, `SummaryPanel.tsx` and their tests, `noRawHtml.test.ts`; `App.tsx` gets the Topics button and view; `api.ts` gets an optional `cache` option; README Topics section; dashboard `CHANGELOG.md`. Spec folder: `validation.md` §4 results and `CHANGELOG.md`. 84 new tests (224 in all). The manual checks wait for BAC-57 and BAC-58 code, which are not merged. No server, extension, contract or diagram change.

**Backup:** Git history.

---

## 2026-11-28 — BAC-61: spec for the dashboard topics view and topic summary

**Who:** Samuel.

**Why:** BAC-61 (topics list, topic page, summary with sources, Expand and Generate/Refresh) is spec-first. BAC-57 has its spec merged; BAC-58 has no spec yet, so the spec states what it assumes from `openapi.yaml` and BAC-17 and keeps the dashboard tolerant of it.

**What changed:** new `docs/specs/BAC-61-topics-view/` (`requirement.md` R-1 to R-19 with eleven decisions to confirm and eight dependencies, `plan.md`, `validation.md`, `CHANGELOG.md`); `OVERVIEW.md` lists the folder and points the BAC-47 to-do to R-6. No code, contract or diagram change.

Review fixes on PR #98 (same day), all in `docs/specs/BAC-61-topics-view/`:
- Poller starts only if the panel's counter is unchanged after the `POST` resolves (R-11, plan step 4, new tests).
- One deadline timer for the 5 minute limit; a rejected token request or a non-`ApiError` goes to `onError` (R-12, plan step 2, new tests).
- Generate and Expand disable each other while in flight; expanded text is tagged with `generatedAt` and dropped when it changes (R-8, R-11).
- Missing validation rows added for R-16 to R-19 and the "Expanding…" label.
- R-15 covers the browser HTTP cache and item titles; `cache: 'no-store'` on the topic-items, summary and expand requests (Decision 11, assumption A8).
- Minor: `403` handling with a summary shown, `h3` rows, `noopener` named as deliberate, a stricter raw-HTML check, timestamp bounds and `h:mm:ss`, `leaveLibrary` marked new, one source-list label, FR numbering note.

**Backup:** Git history.

---

## 2026-11-28 — BAC-48: code review fixes (PR #90)

**Who:** Habib.

**Why:** Review of #90: a `422` on the settings `PATCH` marked every site change refused, and a refused removal could undo a dashboard add; the popup button failed silently and ignored the 500-site limit.

**What changed:** `extension/lib/syncClient.ts`, `privacySettings.ts`, `extensionStorage.ts`, `entrypoints/popup/ExcludeCurrentSite.tsx`, `entrypoints/privacy/PrivacyPage.tsx`, `lib/config.ts` (export sentence on, since PR #82), their tests and `test/mockApi.ts`; BAC-48 `plan.md`, `validation.md` and `CHANGELOG.md` (details there).

**Backup:** Git history.

---

## 2026-11-28 — BAC-48: popup "Don't capture" button, tracking reminders, two new permissions (code part 3)

**Who:** Samuel.

**Why:** Linear BAC-48 (due 2026-11-28): the popup needs a one-click way to exclude the current site, and NFR-9 asks for periodic tracking reminders. The two permissions follow the spec's proposed decisions 1 and 4 (#89), which wait for Habib's confirmation.

**What changed:**
- Popup: "Don't capture <host>" for the active tab (`activeTab`).
- Reminders: a Chrome notification at the chosen interval while tracking is on (`notifications`), checked on the sync alarm and at start-up.
- Manifest permissions: `storage`, `identity`, `alarms`, `activeTab`, `notifications`.
- BAC-32 R-21 note, `extension/README.md`, and the BAC-48 change log.

**Backup:** Git history.

---

## 2026-11-28 — BAC-48: spec review fixes (PR #89)

**Who:** Habib.

**Why:** Review of the BAC-48 spec: a `422` on the settings `PATCH` doesn't say which site was refused, so R-21 needs a rule for the other changes in the same request, and the 500-site limit was missing.

**What changed:** `docs/specs/BAC-48-extension-privacy-settings/requirement.md` R-10, R-15, R-21, R-28 (export is live since PR #82) and its `CHANGELOG.md` (details there).

**Backup:** Git history.

---

## 2026-11-28 — BAC-59: only a `401 ACCOUNT_DELETED` counts as a deleted account (dashboard)

**Who:** Habib.

**Why:** BAC-59 R-29 as amended in PR #99: a `401` from `DELETE /v1/account` can be a refused token, so treating every `401` as a deletion could tell the user their account was deleted when it wasn't. The server side is PR #100.

**What changed:** `dashboard/src/privacy.ts`, `PrivacyPage.tsx`: only `401 ACCOUNT_DELETED` ends as deleted; any other `401` keeps the dialog open with "Your session has ended. Sign in again." Tests in `PrivacyPage.test.tsx`, `App.test.tsx`, `api.test.ts`; `dashboard/README.md`. Details in the BAC-59 spec `CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-28 — BAC-44: export tests expect `ACCOUNT_DELETED` (fixes `main`)

**Who:** Samuel.

**Why:** #100 (BAC-42 R-17) changed every `account_gone()` refusal to `401 ACCOUNT_DELETED`; #69 merged alongside it with two export tests that still expected `UNAUTHENTICATED`, so the server job failed on `main` and on every pull request based on it.

**What changed:** `server/tests/test_export_pg.py` (two assertions) and BAC-44 `requirement.md` R-13. No server code changed.

**Backup:** Git history.

---

## 2026-11-28 — BAC-42: `ACCOUNT_DELETED` for a deleted account (server and contract)

**Who:** Habib.

**Why:** BAC-42 R-17 and R-18 (spec in PR #99, from the review of PR #82): clients must be able to tell a deleted account from a rejected token.

**What changed:** `server/app/` (`repo/users.py`, `auth.py`, `problems.py`): a marked, tombstoned or vanished account, and a token whose Firebase user no longer exists, answer `401 ACCOUNT_DELETED`; all other `401`s stay `UNAUTHENTICATED`. Tests in `test_auth.py`, `test_account_pg.py`, `test_sync_pg.py`. `docs/design/api/openapi.yaml` lists the code; `server/README.md` mentions it. Details in the BAC-42 spec `CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-28 — BAC-42, BAC-59: `ACCOUNT_DELETED` for a deleted account (spec)

**Who:** Habib.

**Why:** Review of PR #82. The server answered every `401` with `UNAUTHENTICATED`, so the dashboard couldn't tell a deleted account from a rejected token and would report any `401` from `DELETE /v1/account` as a deletion.

**What changed:** `docs/specs/BAC-42-account-endpoints/`: R-17 and R-18 (a deleted or marked account, or a token whose Firebase user no longer exists, answers `401` with code `ACCOUNT_DELETED`; other `401`s stay `UNAUTHENTICATED`), plan step 8, validation rows. `docs/specs/BAC-59-dashboard-privacy-settings/`: R-29 counts a `401` as deleted only with that code, plan step 11, validation rows. Each spec's `CHANGELOG.md` has the details. Code and `openapi.yaml` come in a later pull request.

**Review fix (Samuel, PR #99):** BAC-59 R-29 signs out only for `202` and `401 ACCOUNT_DELETED`; `ACCOUNT_DELETED` from `DELETE /v1/account` means deleted, not merely marked (a marked account gets `202`).


**Backup:** Git history.

---

## 2026-11-28 — BAC-59: export filename review fix and export switched on (PR #82)

**Who:** Habib.

**Why:** Review of PR #82: a server filename ending in `.json` more than once (e.g. `x.json.json`) kept the extra `.json`.

**What changed:** `dashboard/src/api.ts`: `downloadName` strips every trailing `.json` before adding one; two cases added in `api.test.ts`. After #69 merged, `dashboard/src/features.ts` turns `EXPORT_AVAILABLE` on (BAC-59 R-31) and `dashboard/README.md` says so. The BAC-59 entry below was moved under the newer 2026-11-25 entries while merging `main`, so the log stays newest first.

**Backup:** Git history.

---

## 2026-11-28 — BAC-44: fourth review of PR #69

**Who:** Habib.

**Why:** A second review of the third-review fixes: the export still had its own user dependency and item JSON, two tests didn't check what they claimed, and old wording remained in the BAC-41 and BAC-44 specs.

**What changed:** `server/app/accounts.py` (`signed_in_user`), `server/app/api/json_shapes.py` (`content_item_json`), `browse_routes.py`, `export_json.py`, `search_service.py`, `server/scripts/eval_search.py` and `bench_search.py`; tests in `test_config_kek.py` and `test_export_pg.py`; `docs/specs/BAC-44-data-export/` (`plan.md`, `requirement.md`, `CHANGELOG.md`) and `docs/specs/BAC-41-browse-endpoints/` (`requirement.md`, `plan.md`, `CHANGELOG.md`).

**Backup:** Git history.

---

## 2026-11-28 — BAC-44: third review of PR #69

**Who:** Habib.

**Why:** Review of PR #69 found three small points: browse and export rounded `engagementScore` by different rules, the BAC-44 `plan.md` no longer matched R-7 and R-11, and `/v1/export` bypassed the `current_user` dependency.

**What changed:** `server/app/api/browse_routes.py` uses `json_shapes.real`; `server/app/accounts.py` gains `current_user_until_return`, used by `server/app/api/privacy_routes.py`; new export outage test in `server/tests/test_config_kek.py`; `docs/specs/BAC-44-data-export/plan.md` and `CHANGELOG.md`; `docs/specs/BAC-41-browse-endpoints/requirement.md` (R-12 note) and `CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-28 — BAC-55: review fixes (PR #93)

**Who:** Habib; review fixes by Samuel.

**Why:** Review of the BAC-55 spec PR found two points to change before code and six smaller ones; Habib had not answered, so Samuel pushed the fixes. Habib can revert any he disagrees with.

**What changed:** all in `docs/specs/BAC-55-keyword-search/` (`requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md`):
- Memory and size limit: new R-20 (count first, fixed `422` above a candidate cap, texts read in batches, only per-item term counts kept); peak RSS added to the measurements.
- R-10: `HYBRID` embeds the query before any item text is read.
- Plan step 6: `bench_search.py` changes listed (cap override, `limit` 25, a valid memory method, 4 connections, new Cloud Run memory check M6) and the estimate corrected (13 h total).
- Second round: filter builder is extracted from `list_page`, not reused; where tokenising time is counted; count and reads are not one snapshot; a default `HYBRID` search above the cap gets `422` (BAC-60 note); `docs/design/TopicTrail_High_Level_Architecture.md:358` added to step 7.
- R-15: distractor and description-only cases.
- R-9: `HYBRID` paging caveat, to go into `openapi.yaml` and the BAC-60 spec.
- R-16: what the 500 ms budget includes.
- Plan step 7: stale comment in `dashboard/src/search.ts`.
- Wording: one plan sentence deleted, one validation row split.

**Backup:** Git history.

---

## 2026-11-28 — BAC-57: review fixes (PR #92)

**Who:** Habib; review fixes by Samuel.

**Why:** The review of PR #92 found two deletion-correctness gaps and several smaller ones; the author could not be reached, so Samuel pushed the fixes. Habib can revert any of them.

**What changed:**
- `docs/specs/BAC-57-topic-grouping/` (`requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md`):
  - 1: topic IDs are read before the delete, so the cascade can't hide them (R-21a).
  - 2: a topic that lost a member loses its stored name and is returned with `name: null` until rebuilt (R-21b, R-22); `Topic.name` becomes nullable in `openapi.yaml` with the code (plan step 8).
  - 3: one regroup at a time per process, dispatch deadline and time target (R-20a).
  - 4: the lock covers only the write, with the fingerprint checked again under it; a deleted item can't cause a foreign-key error (R-15, R-18).
  - 5: `topics.stale_since` for the 10-minute rule (R-19).
  - 6: `users.topics_skipped_version` so the sweep doesn't re-queue forever (R-19).
  - 7: the `embed_item` wiring (`on_stored`), the stale mark in the chunk transaction (R-12, R-21).
  - 8: the export carries topics and `topicIds`, `formatVersion` stays 1 (R-24).
  - Smaller: missing validation rows, portable numba cache, settings in the plan, `topicIds` beyond `MAX_ITEMS`, deadline risk wording.
  - Second review: the embed transaction takes the per-user advisory lock first (R-21), so a regroup can't overwrite its stale marks and the two can't deadlock; sweep wording (10 to 70 minutes), R-19(b) skips users with `topics_skipped_version` and has no item minimum; `mark_stale`'s new parameter named; `MAX_ITEMS`/`MIN_ITEMS` are constants; Decision 7 and M8 order tidied.

**Backup:** Git history.

---

## 2026-11-27 — BAC-50: current PDF exports of the PRD and ToS Feasibility

**Who:** Samuel.

**Why:** Linear BAC-50: the only PDFs of the PRD and ToS Feasibility were the archived exports with the old local-first (Electron) wording, and readers may open the PDF rather than the source. The sources were last changed by the Hugging Face region update (PR #91), so the exports are made now, once.

**What changed:**
- New `docs/requirements/Product Requirements Document (PRD).pdf` and `docs/requirements/ToS Feasibility.pdf`, exported with LibreOffice from the current `.docx` and `.odt` (13 and 2 pages). Neither says "self-hosted", "Cloud Run GPU" or "never leaves the device"; the PRD includes the Firebase-in-the-US note and the AWS Ireland endpoint.
- `docs/design/TopicTrail Tech Stack.pdf` was already re-exported in PR #91; checked, it matches its source.
- The archived exports in `docs/archive/electron-design/documents/` stay as they are (history); `OVERVIEW.md` points from there to the current ones.
- `OVERVIEW.md`: the two re-export to-dos and the PRD Firebase to-do (already in the PRD) are removed.

**Backup:** Git history; the old exports stay in `docs/archive/`.

---

## 2026-11-27 — BAC-44 code: second review of PR #69

**Who:** Samuel, after Habib's review of PR #69.

**Why:** Habib's second review found that an account deleted during an export answered `500` instead of the deleted-account `401`, that a deletion could destroy the key between the snapshot and the decryption, and that the contract promised 10 000 items where 5 000 were measured.

**What changed:**
- `server/app/repo/users.py`: `get_profile` raises the deleted-account `401` (BAC-42 R-10) instead of a bare `LookupError`.
- `server/app/services/privacy_service.py`: the export opens the key inside the read snapshot, right after the reads, so a deletion during the decryption and encoding no longer stops it; a key destroyed before that answers the same `401` instead of `500`. The `events=` log value counts the events written to the file.
- `server/app/api/privacy_routes.py`: the export's database connection goes back to the pool before the file is sent (`Depends(get_conn, scope="function")`; `fastapi>=0.121` in `pyproject.toml`).
- `server/app/api/json_shapes.py`: `real()` writes a float4 as the shortest decimal that reads back the same, so `1234.56` no longer exports as `1234.560059`; used by the export and `/v1/settings`.
- `docs/design/api/openapi.yaml`, `requirement.md` R-7 and R-11, `validation.md`: sized for about 5 000 items as measured; the rounding rule.
- `docs/specs/BAC-44-data-export/CHANGELOG.md`.
- This change log: the BAC-44 entries moved into date order.

---

## 2026-11-27 — BAC-55: spec for keyword search and switching HYBRID on

**Who:** Habib.

**Why:** FR-5 needs keyword search as the baseline for semantic and hybrid search, and FR-6's scenarios need it to work before embeddings exist. BAC-56 merged with `KEYWORD`, `HYBRID` and the default `mode` answering `422` until this issue.

**What changed:** `docs/specs/BAC-55-keyword-search/` (new): `requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md`. Proposed: BM25 in memory over the decrypted title and description per request, no stored or blind index; `HYBRID` switched on as RRF of keyword and semantic, answering `503` when the model is down. No class-diagram or schema change. Samuel reviews in the spec PR; no code yet.

---

## 2026-11-27 — BAC-57: spec for topic grouping

**Who:** Habib.

**Why:** BAC-57 (topics) is unblocked since BAC-45, and BAC-58, BAC-61 and BAC-65 wait on it. The team works spec-first.

**What changed:**
- `docs/specs/BAC-57-topic-grouping/` (new): `requirement.md` (R-1 to R-27, decisions agreed 2026-11-27), `plan.md` (8 steps), `validation.md` (tests, manual checks M1–M7, measurement tables), `CHANGELOG.md`.
- Main points: BERTopic in production without PyTorch, k-means as baseline, compared by V-measure on a synthetic set; regroup after embed jobs and deletes with a 60 s debounce; topic IDs kept stable by membership overlap (summaries depend on them, BAC-17 R-14a); no topics below 10 items; outliers stay without a topic; names from c-TF-IDF keywords, encrypted.
- `OVERVIEW.md`: the spec folder list includes BAC-57.

No design document changes yet; the schema diagram and `openapi.yaml` change with the code (plan step 8).

---

## 2026-11-27 — BAC-78 spec: second review changes

**Who:** Habib; Samuel re-reviewed #86 and #87.

**Why:** A short `<article>` card adopted at a site's first URL rewrite still counted as fully scrolled, so an infinite-scroll listing could be saved with depth 1 (review point N1).

**What changed:** `docs/specs/BAC-78-article-scroll-depth/`: R-4 and Decision 9 now keep the page-mode depth until the user has scrolled into the adopted article, and an adopted article must still be in the document. Also a new known limitation, plan wording that matches the code, new validation rows, and a paginated listing added to manual check M10. Accepted as a known limitation: short cards that reach the centre after a rewrite still count as fully scrolled (harness H3).

---

## 2026-11-27 - High-level architecture guide: review fixes (PR #85)

**Who:** Habib; the region wording by Samuel.

**Why:** Samuel's review of PR #85 found statements that overstated what is built or left out
details.

**What changed:** In `docs/design/TopicTrail_High_Level_Architecture.md`:
- `openapi.yaml` is now described as the contract including planned endpoints (export, topics,
  summaries), not as the implemented surface.
- The internal Cloud Tasks job callbacks are listed separately, since they are not in `openapi.yaml`.
- A *Regions* section was added: `europe-west1`, the KMS EU-location check, and the summary
  endpoint region (AWS `eu-west-1`, agreed in proposal #72; wording updated by Samuel).
- The article threshold (30 s active dwell, 25 % scroll) and the sync timing (every 5 min, 10 s
  after a new item, backoff up to 30 min) are now stated.
- The text now says that KMS key destruction takes effect after the 24-hour destroy window.
- Migrations 002–006 are now listed, including the `deleted_identities` tombstone table.
- The guide now says that k-means is the baseline for BERTopic.

---

## 2026-11-27 — Hugging Face endpoint region in the design documents

**Who:** Habib.

**Why:** The region and DPA handling agreed in PR #72 and recorded in PR #79 (BAC-46) were not yet in the design documents, which still said the endpoint runs "on Google Cloud". Hugging Face endpoints on Google Cloud run only in the US, so the agreed region is AWS `eu-west-1` (Ireland), with no Hugging Face DPA for the prototype and summaries only for the team's own self-testing.

**What changed:** every file in `docs/proposals/hf-endpoint-region/README.md` §4:
- `AGENTS.md` (Decided stack), `OVERVIEW.md` (stack table, Tech Stack line, proposal line, to-do now only the test endpoint), `server/README.md`.
- Class diagram v3 (`Summarizer.llmEndpoint` and the background-work note; note made taller to fit), CRC card `Summarizer`, `TopicTrail Class Diagram explainer.html`; `docs/report/Images/class-diagram-v3.pdf` and `crc-cards.pdf` re-exported.
- Report chapters `Abstract`, `Introduction`, `Problem`, `Project_Background`, `Solution`: endpoint on AWS in the EU (Ireland); "DPA still to be confirmed" replaced by no DPA for the prototype and self-testing only.
- `TopicTrail Tech Stack Options.docx` (Nov 24 update note, Layer 8 table, Decision table, Why B, GDPR, risks, plan) and `TopicTrail Tech Stack.pdf` re-exported; NFR document and PRD (NFR-6 text, PRD Limited Use note); `ToS Feasibility.odt`; FR/NFR spreadsheet (NFR-6). The FR document has no endpoint wording.
- `docs/proposals/bac30-privacy-notice/notice-draft.md`: the region bracket is filled in (Ireland, no DPA yet); the implementation note no longer waits for the region.
- `docs/proposals/hf-endpoint-region/REVIEW.md` and `BAC-46-findings.md`: points 1–5 are now the current design.

**Backup:** Git history.

---

## 2026-11-27 — BAC-46: Hugging Face endpoint spike findings

**Who:** Samuel; review fixes by Habib.

**Why:** BAC-46 asks five questions about the managed Hugging Face endpoint (region, cost, model, DPA, authentication). The documentation check (PR #65) and the region proposal (PR #72, approved) answer them; the answers were spread over the proposal and its review.

**What changed:**
- `docs/proposals/hf-endpoint-region/BAC-46-findings.md` (new): the five answers with sources, a conditional go, and what is still open. The measured test endpoint (cold start, latency, cost) is deferred until after the 2026-11-25 demo; it needs a Hugging Face account with a card and approval of about $1–2.
- `docs/proposals/hf-endpoint-region/REVIEW.md`: points 2, 3 and 5 marked agreed, as approved in the PR #72 review; point 6 (billing) stays proposed.
- `docs/proposals/hf-endpoint-region/README.md`: §3 marks points 2, 3 and 5 agreed and point 6 proposed, matching `REVIEW.md`; §4 heading reworded.
- `OVERVIEW.md`: the proposal line and the Hugging Face to-do follow.

This records the agreement only; the documents in `README.md` §4 still say "on Google Cloud" and change in a follow-up.

**Backup:** Git history.

---

## 2026-11-27 — BAC-78: second review changes in the extension

**Who:** Habib; Samuel re-reviewed #87.

**Why:** Review point N1 (above), plus two small bugs: a `pushState` just before a stale answer was not treated as a navigation (N2), and an article the site had removed could still be adopted (N3).

**What changed:** `extension/lib/webpage/engagementProbe.ts` and `browserAdapter.ts`: an adopted article keeps the page-mode depth until the user has scrolled into it. `extension/lib/articleCapture.ts`: the URL is checked before restarting after a stale answer, and removed articles are skipped. `extension/lib/webpage/page.ts`: new `isInDocument`. New tests; 412 pass.

**Backup:** Git history.

---

## 2026-11-26 — BAC-63: spec for the security review before the evaluation

**Who:** Samuel.

**Why:** From the evaluation (BAC-65) on, the deployed system holds our own real browsing history, and the report makes privacy claims about it. The review's scope and its "blocking" test are agreed before it is carried out.

**What changed:**
- New `docs/specs/BAC-63-security-review/`: `requirement.md` (R-1 to R-12, 6 decisions and 2 open questions), `plan.md`, `validation.md` and `CHANGELOG.md`.
- `OVERVIEW.md` lists the folder.

**Backup:** Git history.

## 2026-11-26 — BAC-48: extension privacy settings and reminders spec

**Who:** Samuel.

**Why:** Linear BAC-48 (NFR-5, NFR-8, NFR-9): the extension's privacy page is still a placeholder (BAC-26 R-12), excluded-sites editing was deferred to this issue by BAC-8, BAC-32 and BAC-49, and NFR-9 asks for periodic reminders that link into the controls. Spec-driven: agreed before code. Reading the code showed that an offline exclusion would be undone by the next settings fetch, that queued items aren't re-checked against exclusions before upload, and that the dashboard and the extension overwrite each other's site lists.

**What changed:**
- New `docs/specs/BAC-48-extension-privacy-settings/` with `requirement.md` (R-1 to R-32, 12 decisions to confirm, 5 open questions), `plan.md` (9 steps, 6 h), `validation.md` (automated tests and manual checks M1 to M14 in real Chrome) and `CHANGELOG.md`.
- Proposed: `activeTab` and `notifications` permissions; reminders weekly by default; video rule bounded at 10 to 100 % and 5 to 120 s, with capture never below the BAC-7 values; excluded sites merged with the dashboard's edits instead of overwriting them; an exclusion deletes the matching items still queued on the device.
- `OVERVIEW.md`: the spec list names `BAC-48-extension-privacy-settings/`.

**Backup:** Git history.

---

## 2026-11-25 — BAC-78: review changes (article mode only after a URL rewrite; navigation by history entry key)

**Who:** Habib; Samuel reviewed #86 and #87.

**Why:** In Samuel's review, short `<article>` cards gave normal pages depth 1 at once, and a `pushState` after going back looked like a URL rewrite.

**What changed:**
- **Article mode:** the extension measures single articles only after the site rewrites its URL with an article at the window centre. Blog indexes and comment pages stay in whole-page mode.
- **Navigation:** detected by `navigation.currentEntry.key`, with `history.length` as the fallback.
- **Stale answer:** after a stale answer, each article keeps its URL.
- **Memory:** removed elements are not kept.
- **Spec:** `docs/specs/BAC-78-article-scroll-depth/` gets Decision 6 changed and Decision 9 added, plus new tests and checks.
- **BAC-49 spec:** notes on R-6, R-9, R-12, Decision 9 and validation row 54.

Details are in the feature `CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-25 — BAC-78 spec: review changes

**Who:** Habib; Samuel reviewed #86.

**Why:** In Samuel's review, short `<article>` cards gave normal pages depth 1 at once, and a `pushState` after going back looked like a URL rewrite.

**What changed:** `docs/specs/BAC-78-article-scroll-depth/`:
- Decision 9 (new): article mode only after a URL rewrite.
- Decision 6: navigation is now detected by the history entry key.
- Decision 7 and R-13: first free URL per article, from the code pull request #87.
- Also: plan and validation updates, and new manual checks M10 to M12.

**Backup:** Git history.

---

## 2026-11-25 — BAC-78: per-article scroll depth in the extension (rule web-dwell-scroll-v2)

**Who:** Habib; Samuel reviews in the pull request.

**Why:** Build the BAC-78 spec (#86): on infinite-scroll news pages, articles were lost or got fake depth.

**What changed:** The article capture script measures each `<article>` at the window centre on its own (dwell and depth). It tells the site's `replaceState` rewrites from navigation by `history.length` and `popstate`, and gives each article the first URL it is seen with that no other article has taken. Article events now carry `web-dwell-scroll-v2`; thresholds and server unchanged. A run of the real code on the test page showed that the spec's first URL rule ("most active time") saved article 1 under article 2's URL, so R-13 and Decision 7 were changed before merge. Documents stating the rule were updated: BAC-7 R-7, BAC-9, BAC-49 R-9, extension READMEs, the class diagram's rule note. Details in `docs/specs/BAC-78-article-scroll-depth/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-25 — BAC-78: spec for scroll depth per article on infinite-scroll pages

**Who:** Habib; Samuel reviews in the pull request.

**Why:** On infinite-scroll news sites the site rewrites the URL for each article it appends. BAC-49 treated each rewrite as a new page: the article the user opened was never captured, and later articles passed the 25 % depth minimum after one scroll because depth was measured against the whole page (tested on iranintl.com, 2026-11-25).

**What changed:** New `docs/specs/BAC-78-article-scroll-depth/` (`requirement.md` R-1 to R-20 with eight decisions, `plan.md`, `validation.md`, `CHANGELOG.md`). Depth and dwell are measured per `<article>` element under the window centre. The URL and title saved for each article are the ones with the most active time, and the site's `replaceState` rewrites are told apart from navigation with `history.length`. The rule becomes `web-dwell-scroll-v2` (thresholds unchanged). No code, API, schema or diagram change in this entry; BAC-7 R-7, the class diagram and the READMEs are updated with the code (R-19).

---

## 2026-11-24 — BAC-44: manual checks on the local stack

**Who:** Samuel.

**Why:** `validation.md` §3 and the definition of done: manual checks recorded here.

**What changed:** Run on the local Docker stack (this branch merged with `main` and #68), with real Google sign-in on the dashboard (adjabeng.sam test account), real Firebase token verification and synthetic data. Three items (two videos, one article, titles with marker strings) were uploaded through `POST /v1/sync/items` in place of extension captures, because the extension wasn't signed in yet.
- M1: passes. `200`, `Content-Disposition: attachment; filename="topictrail-export-2026-11-24.json"`, `Cache-Control: private, no-store`. A second run included two real extension captures (a YouTube video watched to the end and a Wikipedia article read for 39 s and scrolled to about 32 %), uploaded by the extension's development build with a test token (BAC-32 R-20).
- M2: passes. The file parses, is indented, and the three titles and the article URL are readable. Top-level keys: `formatVersion`, `exportedAt`, `user`, `settings`, `consentRecords`, `items`, `topics`, `summaries`.
- M3: passes. No match for `wrapped|kms|urlHash|url_hash|clientItemId|embedding|oauth`.
- M4: passes. A second Google account (gigwebs) signed in on the dashboard: its list started empty, its export held only its own marker item, and none of the first account's titles, URLs or email appeared; semantic search returned only its own item. In the other direction, the first account's export (5 items) and search held nothing of the second account's.
- M5: passes. `archiveGeneration` and `updatedAt` are unchanged by the export.
- M6: passes, with consent withdrawn through `DELETE /v1/consent` rather than the extension. `200`, same three items, one consent record with `revokedAt` set.
- M7: passes. `401 application/problem+json`.
- M8: passes. Saved through a Blob, an object URL and `<a download>` in the dashboard page as `topictrail-export-2026-11-24.json` (3 765 bytes).
- M9: passes. One `outcome=exported items=3 events=3 bytes=… ms=…` line per export; no title, description or URL in the API log.

## 2026-11-24 — BAC-44 code: PR #69 review fixes

**Who:** Samuel, after Habib's review of PR #69.

**Why:** Browse and search kept their own copy of the item decryption after BAC-41 merged; the review also asked for the export's peak memory.

**What changed:** `search_service._open` now uses `item_crypto.open_item`, so all three endpoints decrypt items the same way. Peak memory of the 5 000-item export (414 MiB process peak, about 300 MiB above a one-item export) recorded in `docs/specs/BAC-44-data-export/CHANGELOG.md`.

## 2026-11-24 — BAC-30: install-warning paragraph matches the article script

**Who:** Habib, on Samuel's PR #63.

**Why:** Review against the BAC-49 code in #67. The paragraph said the script reads only title, address and description, but it also measures time on the page and scrolling, which the next paragraph of the notice already collects. It said the browser enforces the exclusions, but only the incognito ban is Chrome's; excluded sites and sections are checked by the extension's own code.

**What changed:** `docs/proposals/bac30-privacy-notice/notice-draft.md`: the paragraph names time and scrolling, says "what you type" instead of "your input", and says the extension checks the exclusions while Chrome blocks incognito. The implementation note lists the engagement files and says to merge after #67.

---

## 2026-11-23 — BAC-44 code: merged `main` after BAC-41

**Who:** Samuel.

**Why:** BAC-41 (#57) landed on `main` and imports `rfc3339` from the place BAC-44 moved it out of.

**What changed:** `browse_routes.py` imports it from `json_shapes.py`; `repo/items.py` keeps both features' queries. Details in `docs/specs/BAC-44-data-export/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-23 — BAC-44: data export endpoint (code)

**Who:** Samuel; Habib reviews in the pull request.

**Why:** BAC-44 implementation of the spec in `docs/specs/BAC-44-data-export/` (PR #62, still in review; this code is stacked on it): the user can download all their data as one JSON file (GDPR Art. 15 and 20), which unblocks the dashboard's "Export my data" button (BAC-59).

**What changed:**
- `GET /v1/export` in `server/app/api/privacy_routes.py`, with `export_data` in `privacy_service.py`, the document in the new `app/api/export_json.py`, a shared item-decryption helper in the new `app/services/item_crypto.py`, and read functions in `app/repo/`. One read-only snapshot, no lock, no writes; the whole file is built before it is streamed in chunks.
- `rfc3339`, `settings_json` and `consent_json` moved unchanged from `app/api/routes.py` to the new `app/api/json_shapes.py`, to avoid an import cycle.
- `docs/design/api/openapi.yaml`: `exportData` describes the snapshot and what is left out, declares the download headers and the `500`/`503` responses; `Export` gets the required `formatVersion: 1`.
- New tests `test_export_json.py` and `test_export_pg.py`; `test_api_contract.py` extended; `server/README.md` lists the endpoint.
- Details, test results and the 5 000-item measurement in `docs/specs/BAC-44-data-export/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-23 — BAC-30: privacy notice paragraph for the install warning

**Who:** Samuel.

**Why:** BAC-49 adds a content script on every http/https page, so Chrome will show "Read and change all your data on all websites" when the extension is installed. The privacy notice must explain the warning.

**What changed:** `docs/proposals/bac30-privacy-notice/notice-draft.md` gained a paragraph under "What we collect and why" covering the warning, and an implementation note to keep it in sync with the article script's read scope and the incognito setting.

## 2026-11-25 — BAC-77: biweekly Agile report for cycle 6, with the cycle 7 plan

**Who:** Habib.

**Why:** Cycle 6 (11 – 24 Nov) ended; the supervisor gets a biweekly report. Both sections come from the Linear cycle 6 and cycle 7 issues as of 2026-11-25.

**What changed:**
- New `docs/agile-reports/Formal_Agile_Biweekly_Student_Report_cycle 6.docx` and its PDF export, in the same format as cycle 5. Submission date 25 November.
- Section 1: 25 tasks, 151 planned hours: 15 Done (85 h), 5 In Progress (30 h, Samuel's tasks waiting for review) and 5 Not Done (36 h: keyword search, topics, summaries, evaluation plan, demo). Includes the unplanned BAC-71, BAC-72 and BAC-73 with estimates added by Habib (2, 3 and 1 h). BAC-41 was planned for Samuel and built by Habib. **Hours are planned estimates, not tracked actual hours.**
- Section 2: the 23 Linear cycle 7 issues with owners from the Linear assignees as of 2026-11-25, about 133 h: 56 for Habib, 64 for Samuel (30 of them on work already in review), 4 shared for the demo and 9 on the two issues still without an assignee (BAC-51, BAC-74; "owner to be agreed"). BAC-74 estimated at 1 h, also set in Linear.
- Section 3: why search, topics and summaries slipped, the Hugging Face region and DPA finding (PR #72, #79), the two bugs found in live testing, and the risks for the 10 December hand-in.
- Linear: BAC-73 marked Done in cycle 6 (fixed by PR #75); new BAC-77 for this report.
- `OVERVIEW.md`: `docs/agile-reports/` now lists cycle 6.

**Backup:** Git history.

---

## 2026-11-25 — BAC-60: code review fixes

**Who:** Habib.

**Why:** Review of PR #81. A search that superseded a list reload (for example the one after a delete) left the list out of date, because only the first load set `loading`; the check also read `loading` from an old render after an await. A 503 without a problem body showed the generic text instead of the unavailable one. After a Load more `422` the button stayed and repeated the same `422`. In search view two `role="status"` regions could be live at once. The R-8 and R-11 tests did not yet check what `validation.md` asks after PR #76.

**What changed:** `dashboard/src/App.tsx`: a `listStale` ref marks every list request until its answer applies; a failed search and opening Privacy reload the list when it is set. A plain `503` counts as unavailable. A Load more `422` hides Load more. The row status and search status share one status region. `App.test.tsx`: R-8 checks `location.search`, `location.hash`, `history.state` and `pushState`/`replaceState` spies; R-11 checks the unavailable text after the list reload and a plain `503`; R-9 checks Load more is gone; new cases for a search that supersedes the reload after a delete, and for the single status region. Spec: R-9 and R-11 say the same; `plan.md` steps 3 and 4 and `validation.md` updated. The slow-search hint keeps the wording R-5 fixes.

**Backup:** Git history.

---

## 2026-11-25 - High-level architecture guide

**Who:** Habib.

**Why:** New contributors need a source-linked explanation of how the current extension, dashboard,
server, data model, jobs, and cloud services fit together without confusing the archived Electron
design with the implemented web architecture.

**What changed:** Added `docs/design/TopicTrail_High_Level_Architecture.md` with a system diagram,
responsibility maps, end-to-end capture flow, synchronization and upload flows, encryption and
deletion boundaries, embedding/search processing, deployment topology, and a clear distinction
between implemented and planned behavior. `OVERVIEW.md` now lists the guide under `docs/design/`.

**Backup:** Git history.

---

## 2026-11-25 — BAC-60: spec fixes from review

**Who:** Habib.

**Why:** Review of PR #76 found that the plan as written would produce bugs: the library could stay on loading when a search supersedes the first list load, the R-11 unavailable message was wiped by the list reload, a bad response showed the generic text instead of R-12's, and deleting from results would end the search instead of re-running it. A `422` on Load more could get the first-page text, the R-8 test checked `history.length` (a number), and the spec still said BAC-59 (#68) was open.

**What changed:** `requirement.md`: R-6 says a superseded list load never leaves the list on loading; R-11 keeps the unavailable message after the list reload, handles Load more `422` first and adds the `badResponse` override; #68 marked merged. `plan.md`: step 3 adds the loading rule, a separate `searchMessage` state and the error order; step 4 checks Load more `422` first; step 5 says `confirmDelete` picks `rerunSearch` or `reloadItems` instead of always reloading; code no longer waits for #68 and the #68 risk row is gone. `validation.md`: new case for a search during the first list load, the R-11 case checks the text after the list reload, and the R-8 case checks `location.search`, `location.hash`, `history.state` and `pushState`/`replaceState` spies instead of `history.length`.

**Backup:** Git history.

---

## 2026-11-24 — BAC-59: export and account deletion on the privacy page (code)

**Who:** Samuel.

**Why:** BAC-59 plan step 10. BAC-42 (`GET /v1/me`, `DELETE /v1/account`) is on `main` and BAC-44 (`GET /v1/export`) is in PR #69, so the export and delete-account buttons can do what R-26 to R-31 specify (spec change in PR #77).

**What changed:**
- `dashboard/src/api.ts`: `apiDownload` reads a file response as a `Blob` with the filename from `Content-Disposition`, sharing the token header and error mapping with `apiRequest`.
- `dashboard/src/privacy.ts`: `exportData`, `getMe`, `deleteAccount` (`202` or `401` count as deleted).
- `dashboard/src/PrivacyPage.tsx`, `ConfirmDialog.tsx`, `App.tsx`: export download and status line; email and "Member since" from `/v1/me`; delete-account dialog with the account email typed in any case, token refresh before the request, "couldn't confirm" on a network error or `5xx`, and "Your account was deleted." on the signed-out screen.
- `dashboard/src/features.ts`: `ME_AVAILABLE` and `ACCOUNT_DELETE_AVAILABLE` on; `EXPORT_AVAILABLE` stays off until #69 merges (R-31).
- Tests for the `validation.md` rows of R-26 to R-31; `dashboard/README.md` updated. Details in the spec's `CHANGELOG.md`.
- Review fixes (PR #82): a token refresh failing with `auth/user-token-expired`, `auth/user-disabled` or `auth/user-not-found` counts as deleted (covers a lost `202`; Firebase reports a deleted user as `user-token-expired` and signs out by itself, so the notice is shown without another sign-out); only `202` is accepted; the result reaches `App` with the uid even after the page closed, and `App` signs out only that account; the page behind a dialog is `inert`; the export must be JSON and its filename is capped and ends in `.json`.

---

## 2026-11-24 — BAC-17: summarization design spec (prompt structure + evaluation)

**Who:** Samuel; review fixes by Habib.

**Why:** BAC-58 (summarizer job) needs the prompt design and the evaluation agreed before code. BAC-17 asks for a prompt that meets FR-N to FR-R and a two-track evaluation: summary quality (RAGAS and human spot checks, NFR-4) separate from learning outcomes, since Candan Şimşek et al. (2025) found no measurable learning advantage from AI summaries.

**What changed:**
- New `docs/specs/BAC-17-summarization-design/` with `requirement.md` (R-1 to R-23 and R-14a: input limited to titles and descriptions, segmentation inside a topic, prompt structure, captured text and topic names treated as untrusted data, one user per call, output checks, both tiers in one call, a summary deleted with any item that went into it, summaries off by default; eight proposed decisions; thirteen open questions, one settled by the PR #72 review; references to verify against the report's bibliography), `plan.md` (how BAC-58 applies it: job steps, draft prompt template, output shapes, expand flow), `validation.md` (CI tests with a fake endpoint, offline evaluation set from synthetic and public content, metrics with proposed thresholds, human spot-check protocol, learning outcomes handed to BAC-18) and its `CHANGELOG.md`.
- `OVERVIEW.md` lists the new spec folder.
- `openapi.yaml`, the class diagram and the schema are unchanged. Where the summary contract doesn't fit the design (no sources per section, how `expand` marks the longer tier, deletion marking summaries stale, no code for "summaries off"), it is an open question in the spec. Review fixes from PR #80 are in the spec's own `CHANGELOG.md`, including Habib's: section limits that can always be met with 7 or 8 segment calls (R-8), and a summary deleted when any item that went into it is deleted, not only a cited one (R-14a); details in the spec's `CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-24 — BAC-59: export, account details and account deletion specified

**Who:** Samuel; review fixes by Habib.

**Why:** BAC-59 Decision 2 kept the export and account controls disabled until their endpoints exist. BAC-42 (`GET /v1/me`, `DELETE /v1/account`) merged in #52, and the export response is fixed by the BAC-44 spec (#69).

**What changed:** `docs/specs/BAC-59-dashboard-privacy-settings/`: new R-26 to R-31 (export download that is never shown or stored, `/me` details, account deletion with a typed email, sign-out after `202` or a later `401`, wording that matches the contract's scheduled key destruction, what stays in the extension), open question 4, plan step 10 and checks M19 to M25. No code yet. Review fixes: R-30 points at open question 4, and R-29 names all the refresh failures a retry can meet.

**Backup:** Git history.

---

## 2026-11-24 — Extension: automatic sync no longer stalls while in use (BAC-32 R-19)

**Who:** Samuel.

**Why:** A captured video stayed on the device instead of reaching the dashboard: re-creating the sync alarm on every service-worker start kept postponing it, and the first item after a worker start did not trigger the 10-second sync.

**What changed:** `extension/lib/syncScheduler.ts` (`ensurePeriodicAlarm`, `queueGrew`), `extension/entrypoints/background.ts`, `extension/lib/syncScheduler.test.ts`, and the BAC-32 `CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-24 — BAC-60: dashboard search code

**Who:** Samuel.

**Why:** BAC-60 (spec in PR #76): a signed-in user can search their library by meaning in the dashboard. This is the search half of the end-of-sprint demo (BAC-34).

**What changed:**
- `dashboard/`: search form above the library list (search on submit), `GET /v1/items?q=…&mode=SEMANTIC&limit=25` with "Load more", the matched passage under each result, loading, slow-first-search, empty and error states. Delete from results re-runs the search. The search text stays in component state only.
- `dashboard/src/items.ts`: the item check is shared with the search response check.
- `dashboard/README.md`: search section.
- `docs/specs/BAC-60-dashboard-search/CHANGELOG.md`: code entry.

**Backup:** Git history.

---

## 2026-11-24 — BAC-60: spec for dashboard search

**Who:** Samuel; Habib reviews in the pull request.

**Why:** Semantic search (BAC-56) is merged and deployed, so the dashboard search box is unblocked. Spec-driven: requirements, plan and validation before code.

**What changed:** New `docs/specs/BAC-60-dashboard-search/` (`requirement.md` R-1 to R-13 with five proposed decisions, `plan.md`, `validation.md`, `CHANGELOG.md`). The search runs on submit with `mode=SEMANTIC` until keyword search (BAC-55) lands, the search text never goes into the dashboard URL, browser storage or the console, and the code builds on BAC-59 (#68). No code, diagram or API change.

---

## 2026-11-24 — BAC-59: deployed, all manual checks passed

**Who:** Habib.

**Why:** PR #68 merged; the remaining manual checks were run in production.

**What changed:** `docs/specs/BAC-59-dashboard-privacy-settings/CHANGELOG.md` records the deploy (API revision `topictrail-api-00004-qw6`, dashboard bundle `index-Dj3Xj45l.js`, both from `967b823`) and the results of M3 to M15, all passed. The key one is M4: a withdrawal made in the dashboard held, and an item captured offline never left the device. `validation.md`'s definition of done is ticked.

**Backup:** Git history.

## 2026-11-24 — BAC-59: dashboard privacy settings code, with the extension changes

**Who:** Samuel (dashboard code); Habib (review fixes).

**Why:** BAC-59 code (PR #68). Review found the extension half of the spec (R-22 to R-24) missing, so a withdrawal made in the dashboard could still be reversed by the extension.

**What changed:**
- `dashboard/`: privacy page (excluded sites, consent, delete a range or everything, account), per-item delete in the library list, one request helper `api.ts`, export and account deletion disabled behind `features.ts`.
- `extension/`: checks the server's consent on each sync and applies a withdrawal made elsewhere; never re-sends a synced consent.
- Decision 12 (Habib): no pause or resume in the dashboard; tracking is changed only in the extension. R-4 and R-24 removed from `docs/specs/BAC-59-dashboard-privacy-settings/`; BAC-32 R-14 and R-16 point to BAC-59. Details in the spec's `CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-24 — Proposal: Hugging Face endpoint region and processor terms

**Who:** Habib; Samuel reviews in the pull request.

**Why:** PR #65 (BAC-46 check) found that Hugging Face endpoints on Google Cloud run only in `us-east4`, so "on Google Cloud" and "in the EU" can't both hold, and that a DPA needs an Enterprise Hub subscription. Running the model ourselves on a Cloud Run GPU was considered and not chosen: Habib and Samuel keep the managed endpoint (#38).

**What changed:** New `docs/proposals/hf-endpoint-region/` with `README.md` (options, proposal: AWS `eu-west-1`, protected endpoint with scale to zero, no DPA for the prototype and self-testing only, the list of documents to update) and `REVIEW.md` (keeping Hugging Face agreed; the rest proposed). `OVERVIEW.md` lists the folder and points the BAC-47 to-do to R-6.and its to-do replaces the old "create an endpoint on Google Cloud" line. No design document is changed until the region is agreed.

---

## 2026-11-24 — BAC-56 deployed; production migration history corrected; M5 passed

**Who:** Habib.

**Why:** BAC-56's last manual check (M5) runs on the deployed service. The first deploy of `main` stopped at the migrations: production had been migrated on 2026-11-17 from `habib/bac-54-integration`, where the browse index was `004_items_browse_index`. On `main` that same file (identical bytes) is `005_items_browse_index`, and `004_embedding_skipped` (a nullable column) had never run in production.

**What changed:**
- Production database, in one transaction run through the `topictrail-migrate` job after checking the rows were exactly 001–003 plus `004_items_browse_index`: `004_embedding_skipped`'s SQL (`ALTER TABLE content_items ADD COLUMN embedding_skipped_version text`), the `004_items_browse_index` row renamed to `005_items_browse_index` (its checksum already matched), and a `004_embedding_skipped` row with that file's checksum. The migrate job then ran cleanly.
- `main` at `9d38223` deployed: revision `topictrail-api-00003-k8h` (rollback target: `topictrail-api-00002-z2b`). The sweep was run once by hand to re-embed the existing items with the current model version.
- BAC-56 M5 passed; details and screenshot in `docs/specs/BAC-56-semantic-hybrid-search/`. `validation.md` definition of done complete.
- `OVERVIEW.md`: the M5 to-do is gone; new to-do: migration checksums depend on line endings (production's come from CRLF checkouts).

**Backup:** Git history. The database change is recorded above; it can be undone with `004_embedding_skipped.down.sql` and the reverse row changes.

---

## 2026-11-24 — Server: 10 s clock tolerance when verifying sign-in tokens

**Who:** Habib.

**Why:** Found in the BAC-49 manual checks: with the server clock ~2.5 s behind Google, a fresh Firebase ID token was rejected as "used too early" (401) and the extension signed the user out right after sign-in. Firebase Admin's default tolerance is 0 s.

**What changed:** `server/app/auth.py` verifies tokens with `clock_skew_seconds=10`; test updated; BAC-31 R-2, validation and changelog updated.

---

## 2026-11-24 — BAC-42: merged `main` again, migration renumbered to 006

**Who:** Habib (with Claude Code).

**Why:** PR #52 conflicted with `main` after BAC-41 (PR #57, migration `005_items_browse_index`) and BAC-47 (PR #53, Cloud KMS backend) landed.

**What changed:** The tombstone migration is now `006_account_deletion`; its test steps down by name (`down_through`). Conflicts resolved keeping both sides: `app/config.py` (KMS backend choice and the identity pepper), `app/accounts.py` (BAC-47's logged destruction of unused keys is also used when a tombstone stops account creation), `server/README.md` (one environment line, both sections), `notice-draft.md` (BAC-47's bracketed deletion sentence followed by BAC-42's tombstone sentence), `test_migrations.py` and this file. A KMS outage during deletion is a failed step: the request still answers `202` and the reconciler finishes it. Spec `plan.md` and `validation.md` name `006`.

---

## 2026-11-24 — BAC-44: spec review (PR #62)

**Who:** Habib, reviewing Samuel's spec.

**Why:** The data export spec has to be agreed before its code (PR #69) is reviewed, and BAC-41 and BAC-47 merged after it was written.

**What changed:**
- `docs/specs/BAC-44-data-export/`: the seven decisions confirmed as proposed and the three open questions answered (`requirement.md`); references to BAC-41 and BAC-47 as "not on `main` yet" updated, including that a Cloud KMS outage is already `503` (`requirement.md`, `plan.md`); "decisions confirmed" ticked in `validation.md`; entry in the spec's `CHANGELOG.md`.
- Merged `main` into the branch; `CHANGELOG.md` and `OVERVIEW.md` keep both sets of entries.

**Backup:** Git history.

---

## 2026-11-23 — BAC-42: review fixes (resurrection race, Firebase timeout) and merge of `main`

**Who:** Habib (with Claude Code).

**Why:** Samuel's review of PR #52: a first request racing a finished deletion could recreate the account; the Firebase call in the deletion transaction had no timeout; `get_me` used `assert`.

**What changed:** `server/app/accounts.py`, `repo/deleted_identities.py`, `services/privacy_service.py`: account creation and the final deletion step share an advisory lock on the identity hash, and creation re-checks the tombstone under it. `server/app/auth.py`: 10 s Firebase HTTP timeout. Migration renamed `005_account_deletion` after merging `main` (which added 003 and 004). `docs/specs/BAC-42-account-endpoints/` R-5, R-9, plan and validation. Details in the spec's `CHANGELOG.md`.

---

## 2026-11-23 — BAC-44: spec for the data export

**Who:** Samuel; Habib reviews in the pull request.

**Why:** GDPR Art. 15 and 20 require that the user can get all their data as a readable, machine-readable file, and the dashboard's "Export my data" button (BAC-59) stays disabled until `GET /v1/export` exists. Spec-driven: agreed before code.

**What changed:**
- New `docs/specs/BAC-44-data-export/` with `requirement.md` (R-1 to R-16), `plan.md` (7 steps, 4 h), `validation.md` and `CHANGELOG.md`.
- Decisions proposed, for Habib to confirm: a synchronous export; one JSON document built in memory and sent in chunks (past Cloud Run's 32 MiB cap on non-streamed responses); items with events, settings, consent history and the account's email and creation date included, keys, keyed hashes, retry IDs and embeddings left out; one read-only snapshot without the settings lock, so the generation isn't raised; `200` with `topictrail-export-YYYY-MM-DD.json` and no redirect; a `formatVersion` field; no rate limiter in the app. The `openapi.yaml` changes (`500`/`503` responses, `Content-Disposition`, `formatVersion`, what is left out) are made with the code, in the same pull request as the endpoint.
- `OVERVIEW.md`: BAC-44 added to the spec list; new to-do to check the Hosting rewrite with a large export (BAC-54).

**Backup:** Git history.

---



---

## 2026-11-24 — BAC-59: spec review fixes (extension respects a dashboard withdrawal)

**Who:** Habib.

**Why:** PR #61 review found that withdrawing consent in the dashboard wouldn't hold: the extension never reads the server's consent, keeps its queue, and re-sends its consent after a `403`, which reverses the withdrawal. An offline pause choice in the extension also overwrote a later dashboard change.

**What changed:**
- `docs/specs/BAC-59-dashboard-privacy-settings/`: new R-22 to R-24 (extension changes, now in this issue's scope, +2 h) and R-25 (list reload keeps the stale-response guard); host parsing, singular message and site order made exact; plan step 7 and the matching tests and manual checks (M4 rewritten, M16 to M18 added; a stale resume from the extension can never undo a pause, and a pause applied over a dashboard change is shown in the popup); feature `CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-23 — BAC-59: spec for the dashboard privacy settings

**Who:** Samuel; Habib reviews in the pull request.

**Why:** Linear BAC-59 (pause, excluded sites, delete, export and delete account from the dashboard). Spec-driven: agreed before code. The settings, consent and delete endpoints it uses (BAC-33, BAC-43) are merged.

**What changed:**
- New `docs/specs/BAC-59-dashboard-privacy-settings/` with `requirement.md` (R-1 to R-21, ten proposed decisions, three open questions), `plan.md` (8 steps, 8 h), `validation.md` and `CHANGELOG.md`.
- Proposed: the page renders only what the server returns (no optimistic updates); export and account deletion are shown disabled until BAC-44 and BAC-42 (PR #52) merge, and their behaviour is added to the spec then; the per-item delete button waits for `GET /v1/items` (BAC-41) for its manual check. No contract change.
- Open question for Habib: pausing doesn't raise `archiveGeneration`, so items the extension captures before it sees a dashboard pause (up to 5 minutes) are uploaded after resume.
- `OVERVIEW.md`: BAC-59 added to the spec list; that open question added to the to-dos.

**Backup:** Git history.

## 2026-11-24 — BAC-49: manual checks M1–M15 passed

**Who:** Habib.

**Why:** BAC-49 definition of done: article capture checked in real Chrome against the local stack before merging.

**What changed:** All manual checks passed (8 real articles captured; background tab, quick bounce, reload, login, search, YouTube, own origins, excluded site, paused, no consent and signed out stored nothing; incognito off; no titles in API logs; production permissions as expected). `extension/lib/articleCapture.ts` gained a development-only progress log. Follow-ups found: token clock tolerance on the server (own pull request), local key folder not persisted by `compose.yaml`, no local Firebase config in `compose.yaml`. Details in `docs/specs/BAC-49-webpage-capture/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-24 — BAC-49: class diagram, CRC card and explainer show the article rule

**Who:** Habib.

**Why:** BAC-49 R-24: `EngagementDetector` must show the dwell-and-scroll rule for articles next to the video rule.

**What changed:** Class diagram v3 (`EngagementDetector` attributes, `isArticleEngaged`, note), CRC card, `TopicTrail Class Diagram explainer.html`, and the report PDFs `class-diagram-v3.pdf` and `crc-cards.pdf` re-exported. Details in `docs/specs/BAC-49-webpage-capture/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-24 — BAC-49 code: never capture the Firebase auth domain

**Who:** Habib.

**Why:** BAC-49 Decision 10 (confirmed in #59) lists `topictrail.firebaseapp.com` among the extension's own origins.

**What changed:** `extension/lib/config.ts` `ownOrigins()` now also returns `https://` + `WXT_FIREBASE_AUTH_DOMAIN`, with tests; README and `.env.example` updated. Details in `docs/specs/BAC-49-webpage-capture/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-24 — BAC-49 spec: review fixes, decisions confirmed

**Who:** Habib.

**Why:** Review of the BAC-49 spec in pull request #59 before the code (PR #67) is merged.

**What changed:** `docs/specs/BAC-49-webpage-capture/`: the ten decisions confirmed and `topictrail.firebaseapp.com` added to the never-captured own origins via `WXT_FIREBASE_AUTH_DOMAIN`; the three open questions answered (`WXT_DASHBOARD_URL` yes; search pages in the contract stay a follow-up; the 5 s re-check stays); a *Known limitation* on search terms in titles outside the R-3 list; R-2's decision references corrected; the manual checks now use BAC-41's `GET /v1/items` and the dashboard list, since BAC-41 is merged. Details in the feature's `CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-23 — BAC-49 code: article capture

**Who:** Samuel.

**Why:** Linear BAC-49: capture web pages the user actually read, using the BAC-9 probe and rule `web-dwell-scroll-v1` (spec #59).

**What changed:** New article content script and `ArticleCaptureScript`; the BAC-9 probe moved to `extension/lib/webpage/` with a metadata reader that reads only title, description and canonical link; article URL rules (YouTube, search pages, own origins); background checks for `capture-article`, no incognito; `WXT_DASHBOARD_URL`. Details in `docs/specs/BAC-49-webpage-capture/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-23 — BAC-49: spec for article capture

**Who:** Samuel; Habib reviews in the pull request and confirms the decisions.

**Why:** Linear BAC-49: articles captured in the extension using the BAC-9 rule. Spec-driven: agreed before code.

**What changed:**
- New `docs/specs/BAC-49-webpage-capture/` with `requirement.md` (R-1 to R-25, ten proposed decisions), `plan.md` (7 steps, 8 h), `validation.md` and `CHANGELOG.md`. It reuses the BAC-8 capture pipeline and the BAC-9 probe; no contract change is needed (`WEB`, `ARTICLE`, `DWELL`, `SCROLL_DEPTH` already exist in `openapi.yaml`).
- `OVERVIEW.md`: BAC-49 added to the spec list.

**Backup:** Git history.

## 2026-11-24 — BAC-56: `K` = 400 agreed, manual checks M1–M4 passed

**Who:** Habib, on Samuel's PR #70.

**Why:** Decision 4 was waiting for review, and the manual checks hadn't been run.

**What changed:** The Hamming step's default `K` (`TOPICTRAIL_SEARCH_CANDIDATES`) is 400 instead of 200 (`server/app/config.py`, the BAC-56 spec, `server/README.md`). M1–M4 ran with Docker Compose on synthetic data and passed, with screenshots in `docs/specs/BAC-56-semantic-hybrid-search/evidence/`; M5 waits for deployment. Results in `docs/specs/BAC-56-semantic-hybrid-search/CHANGELOG.md`. The missed 500 ms target at 25 000 chunks is BAC-76.

**Backup:** Git history.

---

## 2026-11-24 — BAC-56 code: brought in line with the reviewed spec

**Who:** Habib, on Samuel's PR #70.

**Why:** The spec review (#64) merged after the code branch last took it in: R-9 and R-22 now ask how many items the `K` candidate chunks reach, `validation.md` gained a test for a search ending below `MAX_RESULTS`, and BAC-41's R-8 needed a note that R-2 replaces it for `q`.

**What changed:** Merged `main` into the code branch (changelog and `validation.md` conflicts resolved, keeping both sides). New test `test_k_chunks_can_reach_fewer_items_than_k`. `validation.md` §4 gains the "Items reached" column (equal to `K`, since the bench corpus has one chunk per item) and §5 ticks the agreed decisions. BAC-41 `requirement.md` R-8 note and BAC-41 `CHANGELOG.md` line. Who lines without "(with Claude Code)".

**Backup:** Git history.

---

## 2026-11-24 — BAC-56 spec: review fixes, Decisions 1 and 2 and the ranker interface agreed

**Who:** Habib, on Samuel's PR #64.

**Why:** Review of the BAC-56 spec: BAC-41 had merged since it was written, results could end below `MAX_RESULTS` without the spec saying so, the fused `HYBRID` list had no length limit, and BAC-41's R-8 needed a note like BAC-45's R-23.

**What changed:** `docs/specs/BAC-56-semantic-hybrid-search/` `requirement.md`, `plan.md`, `validation.md` and `CHANGELOG.md` (details there). Decisions 1 and 2 (`KEYWORD`, `HYBRID` and a missing `mode` answer `422` until BAC-55) and the R-12 ranker interface agreed by Habib. `keyword_rank` (BAC-55) may return `matched_chunk` `None`, or later the chunk its words matched.

---

## 2026-11-23 — BAC-56: semantic search code

**Who:** Samuel. Habib reviews in PR #70.

**Why:** BAC-56 implementation: `GET /v1/items?q=…&mode=SEMANTIC` ranks the caller's items by meaning over the encrypted chunk embeddings from BAC-45, with the ranker interface and RRF fusion ready for BAC-55's keyword search (FR-5).

**What changed:** New `server/app/search/` (pure Hamming top-K, cosine, best chunk per item, `fuse_rrf`, snippets); `search_service.search` and `semantic_rank` (two-step search, `TOPICTRAIL_SEARCH_CANDIDATES`, default 200); per-user search reads in `repo/chunks.py` and `repo/items.py`; `browse_routes.py` handles `q` and `mode` (`KEYWORD`, `HYBRID` and no `mode` answer `422` until BAC-55; model trouble answers `503`); search cursor `s1.…`. The model may now load on the first semantic search (BAC-45 R-23 updated). `openapi.yaml` describes `q`, `mode`, the `503` and `matchedChunk`. New tests, `scripts/eval_search.py` with a labelled synthetic set, and `scripts/bench_search.py`; their real-model numbers are in the spec's `validation.md` §4 (SEMANTIC recall@10 0.939; at 25 000 chunks 656 ms with the Hamming step against 1 155 ms without). `server/README.md` and `OVERVIEW.md` updated. Details in `docs/specs/BAC-56-semantic-hybrid-search/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-23 — BAC-56: spec for semantic and hybrid search

**Who:** Samuel. Habib reviews in the PR; decisions 1 and 2 and the ranker interface affect his BAC-55.

**Why:** BAC-45's encrypted chunk embeddings are in place, and FR-5 asks for keyword, semantic and combined search compared against each other. Keyword search (BAC-55) hasn't started, so the spec decides how semantic search ships alone. The spec comes before the code (AGENTS.md).

**What changed:** New `docs/specs/BAC-56-semantic-hybrid-search/` with `requirement.md` (R-1 to R-23, 6 proposed decisions), `plan.md`, `validation.md` and `CHANGELOG.md`. Proposed: `mode=SEMANTIC` works, `KEYWORD`, `HYBRID` and a missing `mode` answer `422` until BAC-55, RRF fusion is built and tested now, the model may load on the first search (changes BAC-45 R-23 in the code PR). `OVERVIEW.md` lists the folder and points the BAC-47 to-do to R-6.

---

## 2026-11-23 — BAC-30: verified Hugging Face facts in the privacy notice draft

**Who:** Samuel.

**Why:** BAC-46 checked Hugging Face's published docs today; the draft claimed Google Cloud processing and an unconfirmed region, both now known to be wrong or restricted.

**What changed:** `docs/proposals/bac30-privacy-notice/notice-draft.md`: the summaries paragraph now says "operated under the project's own account" without naming a provider, and the bracket records that EU processing today means AWS eu-west-1 (GCP endpoints are us-east4 only) and that a GDPR data processing agreement needs an Enterprise Hub subscription. The implementation note records checked GPU prices (L4 about $0.70/h) and the 30-day log retention.

---

## 2026-11-23 — BAC-72: definition of done ticked

**Who:** Habib (with Claude Code).

**Why:** PR #58 was approved and merged with CI green, but `validation.md` still showed two open items.

**What changed:** `docs/specs/BAC-72-youtube-description/validation.md` section 5: all items ticked. Details in the spec's `CHANGELOG.md`.

**Backup:** Git history.

---


---


## 2026-11-23 — BAC-41 code: `from`/`to` date bounds (PR #57 review)

**Who:** Habib (with Claude Code), after Samuel's review of PR #57.

**Why:** The spec fix agreed in PR #56 (R-4: `from`/`to` converted to UTC and bounded to `[1970-01-01T00:00:00Z, 9999-01-01T00:00:00Z]`) wasn't in the code, so an extreme offset date-time could still overflow and answer `500`.

**What changed:** `server/app/api/browse_routes.py` converts `from` and `to` to UTC and answers `422` at `query.from` / `query.to` with the fixed message "Date out of range" when a value overflows or lies outside the bounds. `openapi.yaml` states the bounds. New tests from `validation.md`. Details in `docs/specs/BAC-41-browse-endpoints/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-23 — BAC-41 code: merged `main`, migration renumbered to 005

**Who:** Habib (with Claude Code).

**Why:** PR #57 conflicted with `main` (BAC-43, BAC-45, BAC-54, BAC-72 had landed), and `004` is now taken by `004_embedding_skipped`.

**What changed:** Conflicts resolved keeping both sides (`main.py`, `repo/items.py`, two test files, `OVERVIEW.md`, this file). The browse index migration is now `005_items_browse_index`; BAC-45's downgrade tests step down to a named version. The production database recorded it as `004_items_browse_index` and needs a one-time fix before the next deploy. Details in `docs/specs/BAC-41-browse-endpoints/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-23 — BAC-47: review fixes so a deleted account can't keep a live KMS key

**Who:** Habib (with Claude Code).

**Why:** Samuel's review of PR #53: `destroy` could report success while a key version was still enabled, and a key name outside the configured ring looked like "no such key", which account deletion skips.

**What changed:** `server/app/crypto/gcp_kms.py` verifies destruction with a second listing and answers foreign key names (and Google auth errors) as `KeyServiceUnavailableError`. `docs/specs/BAC-47-cloud-kms-backend/` R-4, R-8, R-9 with matching plan and validation rows; `server/README.md` notes on verified deletion, fresh databases for `gcp-kms` and the SDK logging variable. Details in the spec's `CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-18 — BAC-47: definition of done ticked except the decisions

**Who:** Habib (with Claude Code).

**Why:** The remaining items were done and backed by evidence (test counts, README, notice sentence, changelogs, CI green on all 5 jobs).

**What changed:** `docs/specs/BAC-47-cloud-kms-backend/validation.md` §4: five more items ticked. Only "Decisions confirmed" is open, waiting for Samuel's review of PR #53. Details in the spec's `CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-18 — BAC-47: M9 passed, all KMS manual checks done

**Who:** Habib (with Claude Code; scheduled check).

**Why:** M9 was the last manual check and needed the 24 h destruction period to pass.

**What changed:** Both test keys destroyed on 2026-11-17 are now `DESTROYED` in Cloud KMS. Recorded in `docs/specs/BAC-47-cloud-kms-backend/CHANGELOG.md`, and the M1–M9 box in `validation.md` is ticked. The `OVERVIEW.md` to-do now says the production ring goes in `topictrail` (BAC-54) and the temporary Firebase viewer grant should be removed.

---

## 2026-11-23 — BAC-41 spec: review fixes

**Who:** Habib (with Claude Code), after Samuel's review of PR #56.

**Why:** The review found three gaps: no `422` on `getItem` in the contract, `from`/`to` values that overflow and answer `500`, and associated-data field names that weren't stated.

**What changed:** `docs/specs/BAC-41-browse-endpoints/`: `from`/`to` must lie between 1970-01-01 and 9999-01-01 UTC (else `422`); the code pull request adds `422` to `getItem` in `openapi.yaml`; the plan names the `field` literals used at upload; the snapshot claim is corrected; validation gains the matching tests. Details in the spec's `CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-18 — BAC-72: YouTube description after in-app navigation

**Who:** Habib.

**Why:** BAC-45 manual checks showed videos reached by clicking inside YouTube were uploaded with a title but no description, so the server had only a title chunk for them.

**What changed:**
- `extension/lib/youtube/page.ts`: `readDescription` keeps the meta description when `og:url` names the video; otherwise, on a `/watch` page, it reads the description box (`#expanded` text once "…more" was clicked, else `#attributed-snippet-text`) only when `ytd-watch-flexy[video-id]` names the video and the heading equals the cleaned page title. Otherwise no description. Spaces collapsed, line breaks kept, cut to 5000. Same signature, so the capture code is unchanged.
- `page.test.ts`: 9 new tests (direct load, stale meta tags, expanded text, whitespace and 5000 cut, half-redrawn page, wrong `video-id`, bare "YouTube" title, missing box, Shorts). 269 extension tests pass; lint, compile and build pass.
- Selectors confirmed by Habib in real Chrome on 2026-11-18. Manual checks M1–M5 passed: 5 normal videos each got their own description, 6 Shorts none, none got another video's. Known limitation: after in-app navigation the description can be only its first part (one video got 54 characters).
- BAC-8 `requirement.md` R-12 and decision 3, `plan.md` and `validation.md` note the new rule.
- New spec folder `docs/specs/BAC-72-youtube-description/`.

**Backup:** Git history.

---

## 2026-11-17 — BAC-42: manual checks M1–M6 passed

**Who:** Habib (with Claude Code), on PR #52.

**Why:** The last open item in BAC-42's definition of done: account deletion checked against the real Firebase project, not only the test fake.

**What changed:**
- `docs/specs/BAC-42-account-endpoints/CHANGELOG.md`: the results of M1–M6 (all passed). `validation.md`: the last box ticked, and M5 now leaves the deletion unfinished by setting the mark in SQL in place of a breakpoint.
- `server/README.md`: running locally with `gcloud` Application Default Credentials needs `GOOGLE_CLOUD_QUOTA_PROJECT=topictrail`, or every authenticated request gets `503`.

**Backup:** Git history.

## 2026-11-17 — BAC-30 privacy notice: deleted-account identifier kept for 24 h

**Who:** Habib (with Claude Code), on PR #52 (BAC-42).

**Why:** BAC-42 keeps a keyed hash of a deleted account's identity for 24 h so that a request already in flight can't recreate the account (BAC-42 R-9). The privacy notice draft must say so.

**What changed:** `docs/proposals/bac30-privacy-notice/notice-draft.md`, "Your choices and rights": a paragraph on the hashed identifier, why it is kept and that it is removed after 24 h, with a bracketed note to confirm the removal schedule once BAC-54 runs the clean-up automatically.

**Backup:** Git history.

---

## 2026-11-17 — BAC-41: browse endpoints (code)

**Who:** Habib (with Claude Code).

**Why:** The dashboard calls `GET /v1/items`, which didn't exist, so captured items couldn't be shown.

**What changed:** `GET /v1/items` (newest first by first capture, cursor paging, `from`/`to` on `capturedAt`, `contentType`; `q` and `topicId` answer `422` for now) and `GET /v1/items/{itemId}` (with the description; another user's item is `404`). New `server/app/api/browse_routes.py`, `server/app/services/search_service.py`, `server/app/browse_cursor.py`, migration `004_items_browse_index`, 50 new tests. `openapi.yaml` notes for `q`, `topicId`, `from` and `to`; `server/README.md` section. Details and test results in `docs/specs/BAC-41-browse-endpoints/CHANGELOG.md`.

**Backup:** Git history.

---

## 2026-11-17 — BAC-47: live KMS test and manual checks M1–M8 passed

**Who:** Habib (with Claude Code).

**Why:** BAC-47 could not be called done until it was proven against real Cloud KMS (`validation.md` §3).

**What changed:**
- Ran the one-time KMS setup in a new Google Cloud project, `nomadic-raceway-515009-n8` (`europe-west1`; billing is off on the Firebase project `topictrail`). It has two key rings, the custom role and a test service account bound on the test ring only.
- The live test (6/6) and checks M1–M8 all passed: key creation and decryption through the real API, `503 UNAVAILABLE` with no data change when KMS is unreachable, no restore or production-ring rights for the app account, and destruction scheduled for exactly 24 h. M9 (`DESTROYED`) is due after 2026-11-18 10:01 UTC.
- Results and the follow-ups for BAC-54 (where the production ring lives, Firebase access across projects) are in `docs/specs/BAC-47-cloud-kms-backend/CHANGELOG.md`. The `OVERVIEW.md` to-do now covers only M9 and removing the temporary Firebase viewer grant.

---

## 2026-11-17 — BAC-41 spec: browse endpoints (list items, get one item)

**Who:** Habib (with Claude Code).

**Why:** The deployed dashboard calls `GET /v1/items`, which no branch implements yet, so captured items can't be shown. The filter and paging rules had to be agreed before code.

**What changed:** New `docs/specs/BAC-41-browse-endpoints/` (requirements R-1 to R-20, an 8-step plan, validation with checks M1 to M8, changelog). Decisions agreed on 2026-11-17: the date filter matches the first capture (`capturedAt`) only, the date the list shows, and BAC-43's date-range delete changes to the same rule in its own pull requests (first agreed as "any capture", changed the same day because the user couldn't see why an item matched); the list is ordered by `capturedAt`; `q` and `topicId` answer `422` until BAC-55 and BAC-57; a row that fails to decrypt fails the request with `500`; `topicIds` is left out until BAC-57; the cursor is encoded, not signed. The `openapi.yaml` notes for `q` and `topicId` come with the code. `OVERVIEW.md` lists the new spec folder. No code yet.

**Backup:** Git history.

---

## 2026-11-17 — BAC-54 steps 6 and 7: deployed, and the deploy guides

**Who:** Habib.

**Why:** The prototype must run in the cloud for user testing, and both of us must be able to deploy it.

**What changed:** The API runs on Cloud Run and the dashboard on Firebase Hosting (`https://topictrail.web.app`), in project `topictrail`, `europe-west1`. This deploy came from a local integration branch. The manual checks M1–M11 and M13–M17 pass; the search half of M7 waits for BAC-55, and the item list waits for BAC-41, which is now Habib's. The guides are in `server/README.md` and `dashboard/README.md`, with the extension's production build in `extension/README.md`; `OVERVIEW.md` is updated. Details are in `docs/specs/BAC-54-deploy-google-cloud/CHANGELOG.md`.

## 2026-11-17 — BAC-54 step 5: deploy scripts

**Who:** Habib.

**Why:** Both of us must create and update the Google Cloud resources the same way, safely and repeatably.

**What changed:** New `server/deploy/` (`env`, `lib.sh`, `setup.sh`, `deploy.sh`), `server/.gcloudignore`, and a `shellcheck` step in CI. The BAC-54 spec gains R-12a (Cloud Scheduler calls the embedding sweep), and R-5 and R-21 are corrected. Details are in `docs/specs/BAC-54-deploy-google-cloud/CHANGELOG.md`. The scripts have not been run yet.

**Backup:** Git history.

## 2026-11-17 — BAC-54 steps 2–4: no-store on /v1, Hosting rewrite, PostgreSQL 16

**Who:** Habib.

**Why:** These are the last code and config changes before the first deploy. The dashboard will reach the API through a Hosting rewrite, so its responses must not be cached. Cloud SQL will run PostgreSQL 16.

**What changed:**
- `server/app/no_store.py`: `Cache-Control: private, no-store` on `/v1` responses.
- `dashboard/firebase.json`: `/v1/**` rewrite to Cloud Run `topictrail-api` (`europe-west1`), with a test. New `dashboard/.firebaserc`.
- `compose.yaml` and CI moved to `postgres:16`. `server/README.md` tells you to reset a local volume made with 14 (`docker compose down --volumes`). The BAC-28 validation note is updated.
- Details and test results are in `docs/specs/BAC-54-deploy-google-cloud/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-17 — BAC-54 step 1: access log without query strings

**Who:** Habib.

**Why:** Search text is sent as `GET /v1/items?q=…`, and uvicorn's access log printed the full URL and the client address. On Cloud Run that log is stored in Cloud Logging.

**What changed:** New `server/app/access_log.py` formatter (lines are now `METHOD path status`), used by `server/logging.json`, with tests in `server/tests/test_access_log.py`. In the BAC-54 spec, R-15 now says "no client address" and drops "duration". Details in `docs/specs/BAC-54-deploy-google-cloud/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-17 — BAC-54 spec: deploy to Google Cloud (EU)

**Who:** Habib.

**Why:** User testing (BAC-65) and the security review (BAC-63) need a deployed system. The choices that create billed resources had to be agreed before any scripts.

**What changed:** New `docs/specs/BAC-54-deploy-google-cloud/` (requirements R-1 to R-24, an 8-step plan, validation with checks M1 to M16, changelog). Decisions: everything goes in the Firebase project `topictrail` (`europe-west1`), so the dashboard keeps the same-origin `/v1` route from BAC-27 through a Hosting rewrite. The trial billing account was linked to `topictrail` on 2026-11-17. Also agreed: PostgreSQL 16 everywhere, a €25 per month budget alert, and search text kept out of the app and Cloud Run request logs. No code yet.

## 2026-11-17 — BAC-45: PR #48 review fixes and merge of `main`

**Who:** Habib.

**Why:** PR #48 conflicted with `main` (BAC-9 and the dashboard fix), and Copilot's review found four bugs in the embeddings job.

**What changed:** Merged `main` (this changelog kept both entry sets). Fixed: long descriptions are chunked to their end, the overlap never starts inside a long word (`chunker-2`, so stored chunks are rebuilt), the upload refuses blank titles (`docs/design/api/openapi.yaml`), and items the job can never embed are marked so the sweep skips them (migration `004`, `content_items.embeddingSkippedVersion`, added to the data schema diagram as storage-only). Details in `docs/specs/BAC-45-chunking-and-embeddings/CHANGELOG.md`.

## 2026-11-17 — BAC-43: delete by date range matches the first capture only (code and documents)

**Who:** Habib. Samuel is told in PR #50 (Word and Excel files).

**Why:** Decision 1 changed (entry below): the dashboard dates items by their first capture, so a range delete has to remove exactly the items it shows for that range.

**What changed:** `delete_by_range` in `server/app/repo/items.py` and its tests; `openapi.yaml` and the schema diagram note; NFR-8 in the PRD, the NFR document and the FR/NFR spreadsheet, restored to the version on `main` and made precise ("first capture time"). Details and test results in `docs/specs/BAC-43-delete-endpoints/CHANGELOG.md`.

**Backup:** Git history (the "any capture" versions of the three files are in commit `78e2414`).

## 2026-11-17 — BAC-43 Decision 1 changed: a date range matches the first capture only

**Who:** Habib; Samuel reviews in PR #49.

**Why:** The dashboard lists and dates items by their first capture (BAC-41). Deleting a range by "any capture" removed items whose shown date is outside the range, so the user couldn't see beforehand what would go.

**What changed:** In `docs/specs/BAC-43-delete-endpoints/`, Decision 1 and R-4: a range deletes the items whose `capturedAt` falls in `[from, to)`, as `openapi.yaml` already says; plan and validation follow. Accepted drawback: older items' engagement events inside the range stay until the item is deleted. Details in that spec's `CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-17 — BAC-43: manual checks recorded

**Who:** Habib.

**Why:** The last open item in the BAC-43 definition of done.

**What changed:** M1 to M5 from `docs/specs/BAC-43-delete-endpoints/validation.md` were run against Docker Compose with the extension and passed. The results, and the clock-difference sign-in problem found along the way, are in `docs/specs/BAC-43-delete-endpoints/CHANGELOG.md`. In `validation.md`, the manual-checks box is ticked.

**Backup:** Git history.

## 2026-11-16 — BAC-45: throughput with the database

**Who:** Habib.

**Why:** It was the last unticked item in BAC-45's definition of done.

**What changed:** `server/scripts/bench_embeddings.py --database` times the real job, database included, with one synthetic user that is deleted afterwards. In Docker on the laptop: 848–950 items/min on all threads and 393 items/min on 1 thread. The database adds about 6–9 ms per item. Recorded in `docs/specs/BAC-45-chunking-and-embeddings/validation.md` §4, with detail in that feature's `CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-16 — BAC-45: the API container logs job lines

**Who:** Habib.

**Why:** The app's INFO logs (job names, outcomes, counts) never reached the container log, because only uvicorn's loggers were configured. Manual check M3 relies on them.

**What changed:** `server/logging.json` (new) and `server/Dockerfile` start uvicorn with that log config. New test `server/tests/test_logging_config.py`. BAC-45 manual checks M1–M5 were then run in Docker with real sign-in from the extension, and all passed (`docs/specs/BAC-45-chunking-and-embeddings/validation.md` §4). Detail in `docs/specs/BAC-45-chunking-and-embeddings/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-15 — BAC-45: chunking and embeddings job, design diagrams, server README

**Who:** Habib. Samuel reviews it in PR #48.

**Why:** BAC-45 steps 1–8 are built (`docs/specs/BAC-45-chunking-and-embeddings/CHANGELOG.md` has the detail). The class diagram and data schema have to match the new `content_chunks` table and the job runner (AGENTS.md).

**What changed:**
- `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`:
  - `ContentChunk` gains `textOrigin: TITLE | DESCRIPTION` (Decision 6: it is part of the API's `matchedChunk`).
  - The background-work note says embedding jobs are queued after the upload commits, through Cloud Tasks in production and a worker thread in development.
- `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`, `content_chunks`:
  - The unique keys are `(userId, contentItemId, position)` and `(userId, id)`.
  - `contentFingerprint` is marked as an HMAC under the user's key.
  - `embeddingBin` is taken after subtracting a fixed centre vector.
- `server/README.md`: a section on chunks, embeddings, the job queue and their environment variables.
- `server/Dockerfile` bakes in the model at build time, with each file's SHA-256 checked.
- `compose.yaml` sets the local queue.
- `.github/workflows/ci.yml`: the smoke test checks for `content_chunks` and loads the model inside the image with networking switched off.
- `OVERVIEW.md` to-dos: what BAC-54 and BAC-56 need from this work.

**Backup:** Git history.

## 2026-11-15 — BAC-45: spec for the chunking and CPU embeddings job

**Who:** Habib. Habib agreed the decisions on 2026-11-15; Samuel reviews them in the PR.

**Why:** Topics (BAC-57), semantic search (BAC-56) and, through them, summaries (BAC-58) all need chunks with embeddings. This is also the first background job, so it sets the queue pattern the other jobs follow. The spec comes before the code (AGENTS.md).

**What changed:** New `docs/specs/BAC-45-chunking-and-embeddings/` with `requirement.md` (R-1 to R-26; decisions agreed: multilingual-e5-small on ONNX Runtime, a sweep that re-queues lost jobs, the worker in the API service, the Cloud Tasks adapter built now and tested with fakes; `textOrigin` on `ContentChunk` is proposed), `plan.md` (steps 0–9), `validation.md` and `CHANGELOG.md`. `OVERVIEW.md` lists the new spec folder. The class diagram and schema are updated in the code PR, once the migration exists.
## 2026-11-16 — Merge main into the dashboard fix

**Who:** Copilot, on the dashboard fix PR.

**Why:** The PR conflicted with the BAC-9 changes merged into `main`.

**What changed:** Kept both sets of changelog entries when merging `main`.



---

## 2026-11-15 — BAC-45: chunking and embeddings job, design diagrams, server README

**Who:** Habib. Samuel reviews it in PR #48.

**Why:** BAC-45 steps 1–8 are built (`docs/specs/BAC-45-chunking-and-embeddings/CHANGELOG.md` has the detail). The class diagram and data schema have to match the new `content_chunks` table and the job runner (AGENTS.md).

**What changed:**
- `docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`:
  - `ContentChunk` gains `textOrigin: TITLE | DESCRIPTION` (Decision 6: it is part of the API's `matchedChunk`).
  - The background-work note says embedding jobs are queued after the upload commits, through Cloud Tasks in production and a worker thread in development.
- `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`, `content_chunks`:
  - The unique keys are `(userId, contentItemId, position)` and `(userId, id)`.
  - `contentFingerprint` is marked as an HMAC under the user's key.
  - `embeddingBin` is taken after subtracting a fixed centre vector.
- `server/README.md`: a section on chunks, embeddings, the job queue and their environment variables.
- `server/Dockerfile` bakes in the model at build time, with each file's SHA-256 checked.
- `compose.yaml` sets the local queue.
- `.github/workflows/ci.yml`: the smoke test checks for `content_chunks` and loads the model inside the image with networking switched off.
- `OVERVIEW.md` to-dos: what BAC-54 and BAC-56 need from this work.

**Backup:** Git history.

## 2026-11-15 — BAC-45: spec for the chunking and CPU embeddings job

**Who:** Habib. Habib agreed the decisions on 2026-11-15; Samuel reviews them in the PR.

**Why:** Topics (BAC-57), semantic search (BAC-56) and, through them, summaries (BAC-58) all need chunks with embeddings. This is also the first background job, so it sets the queue pattern the other jobs follow. The spec comes before the code (AGENTS.md).

**What changed:** New `docs/specs/BAC-45-chunking-and-embeddings/` with `requirement.md` (R-1 to R-26; decisions agreed: multilingual-e5-small on ONNX Runtime, a sweep that re-queues lost jobs, the worker in the API service, the Cloud Tasks adapter built now and tested with fakes; `textOrigin` on `ContentChunk` is proposed), `plan.md` (steps 0–9), `validation.md` and `CHANGELOG.md`. `OVERVIEW.md` lists the new spec folder. The class diagram and schema are updated in the code PR, once the migration exists.
## 2026-11-15 — BAC-43: NFR-8 date-range wording

**Who:** Habib; Samuel reviews in pull request #50.

**Why:** BAC-43 Decision 1 (agreed 2026-11-15): a date range deletes every item with any capture in it, not only items whose first capture is in it. The requirement documents still had the older rule from the 2026-10-29 review of Samuel's proposal.

**What changed:** NFR-8 in `docs/requirements/Product Requirements Document (PRD).docx`, `Non_functional_requirements_TopicTrail.docx` and `TopicTrail_FR_NFR_Requirements.xlsx`. The sentence "Clearing a date range [from, to) deletes the items whose capture time falls in it, with their events, chunks and topic links; it does not delete all activity from that period." now reads "Clearing a date range [from, to) deletes every item with any capture in it (its first capture, its last capture or one of its engagement events), with all its events, chunks and topic links, so an item watched again inside the range goes too. An item is always deleted whole, never in part." This matches `openapi.yaml`. Only that sentence changed; the formatting is the same. No other current document had the old wording (searched the Functional requirements, User stories, ToS Feasibility and Tech Stack documents).

**Backup:** Git history (previous versions of the three files in commit `7ed6f45`).

## 2026-11-15 — BAC-43: delete endpoints (code)

**Who:** Habib; Samuel reviews in the pull request (stacked on the spec PR #49).

**Why:** NFR-8 delete controls, built to the agreed BAC-43 spec.

**What changed:**
- `server/`: `DELETE /v1/items/{itemId}` and `POST /v1/items/delete` (`app/api/privacy_routes.py`, `privacy_service.delete_items`/`delete_item`, repo functions, the stale hook `app/services/derived.py`). Tests in `tests/test_delete_schemas.py`, `tests/test_delete_pg.py`, plus a catalogue test that every foreign key to `content_items` cascades.
- `docs/design/api/openapi.yaml`: a date range deletes every item with any capture in it (first capture, last capture or an engagement event); `deleteItem` raises `archiveGeneration` only when it deletes.
- `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`: the *Deleting data* note uses the same range wording.
- `server/README.md`: the new endpoints.
- NFR-8 in the PRD, the NFR document and the FR/NFR spreadsheet: see the entry above.

**Backup:** Git history.

## 2026-11-15 — BAC-43: spec for the delete endpoints

**Who:** Habib; Samuel reviews in the pull request.

**Why:** NFR-8 requires delete controls as real API endpoints (one item, a date range, all data), and the dashboard privacy page (BAC-59) is blocked on them. Spec-driven: agreed before code.

**What changed:**
- New `docs/specs/BAC-43-delete-endpoints/` with `requirement.md` (R-1 to R-17), `plan.md` (7 steps), `validation.md` and `CHANGELOG.md`.
- Decisions agreed 2026-11-15: a date range deletes every item with any capture in `[from, to)` (first capture, last capture or an engagement event), not only items whose first capture is in it; a `404` on `DELETE /v1/items/{itemId}` doesn't raise `archiveGeneration`; upload receipts are deleted with the item and the generation check stops retries from bringing it back. The `openapi.yaml` and NFR-8 wording (PRD, NFR document, FR/NFR spreadsheet) are changed with the code, in the same pull request as the endpoints.
- `OVERVIEW.md`: BAC-43 added to the spec list; new to-do on deleted data in database backups.


**Backup:** Git history.

## 2026-11-15 — BAC-42: account endpoints (`GET /v1/me`, `DELETE /v1/account`)

**Who:** Habib (with Claude Code).

**Why:** NFR-6 promises that deleting the account destroys the user's key, so neither live data nor backups can be read afterwards. This wasn't built, and `GET /v1/me` was in the contract but not implemented. BAC-59 (the dashboard privacy page) needs both.

**What changed:**
- `docs/specs/BAC-42-account-endpoints/`: new spec (R-1 to R-16, decisions agreed 2026-11-15) and its change log.
- `server/`: the two endpoints, a deletion in steps that can each be repeated (mark → Firebase account → key → rows with a tombstone), checks so nothing is written for a marked account, the `python -m app.reconcile` command, migration `003_account_deletion`, and tests.
- `docs/design/api/openapi.yaml`: `getMe` and `deleteAccount` describe the mark, the retry and what happens on a later sign-up.
- `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`: the new `deleted_identities` table. It is storage-only, so the class diagram is unchanged.
- `server/README.md`: a section on the account endpoints and the new `TOPICTRAIL_IDENTITY_PEPPER` variable.

**Backup:** Git history.

## 2026-11-15 — BAC-47: Cloud KMS backend for per-user keys

**Who:** Habib (with Claude Code). Decisions 1–2 agreed by Habib; Decisions 3–6 await Samuel's review.

**Why:** Until now only the BAC-29 local stand-in existed, which keeps every user's key unencrypted on disk. Deployment (BAC-54) and real crypto-shredding on account deletion (BAC-42, NFR-6) need the decided stack's one Cloud KMS key per user.

**What changed:**
- **New spec** `docs/specs/BAC-47-cloud-kms-backend/` (R-1 to R-17, plan, validation, changelog). Agreed: call `google-cloud-kms` directly, and a **24-hour scheduled-destruction period** (the KMS minimum).
- **Server code:**
  - `server/app/crypto/gcp_kms.py`: `CloudKmsKeyEncryptionKeys`. Software keys in one EU key ring, one per user, with no rotation. Wrap and unwrap are CRC32C-checked.
  - KMS outages, quota and permission faults become the new `KeyServiceUnavailableError` and a `503 UNAVAILABLE`, never "key destroyed". Only names under the configured ring are accepted.
  - `app/config.py` chooses the backend with `TOPICTRAIL_KEK_BACKEND` (`local` by default, or `gcp-kms` with `TOPICTRAIL_KMS_KEY_RING`). A bad configuration stops startup.
  - `app/accounts.py` logs an unused key it couldn't destroy because KMS was down.
  - New dependencies: `google-cloud-kms`, `google-crc32c`.
- **Tests:** unit tests against an in-memory KMS fake, plus an opt-in live test (`TOPICTRAIL_KMS_TEST_KEY_RING`).
- **`server/README.md`:** the key backends, the one-time `gcloud` setup, a custom role `topictrailKeyUser` with five permissions (no restore) bound on the key ring only, a dedicated service account, and a cost estimate of about $5 a month for 25 test users.
- **`docs/proposals/bac30-privacy-notice/notice-draft.md`:** a bracketed, proposed deletion sentence ("unreadable immediately … permanently erased within 24 hours") and a review note. It stays bracketed until BAC-42 is built and the live checks pass.
- **BAC-29 spec:** R-12's "the real adapter disables the key version first" is marked as superseded, with the reason.
- **`OVERVIEW.md`:** BAC-47 is in the specs list, and there is a to-do to run the KMS setup and the live checks.
- **Not done yet:** the live test and manual checks M1–M9 have not been run against real KMS (no project setup or `gcloud` on the build machine).

**Backup:** Git history.

## 2026-11-12 — Dashboard: Firebase sign-in crash fix, dev API proxy, friendly load errors

**Who:** Samuel, dashboard fix PR.

**Why:** The dashboard rendered a blank page: `firebase@12.19.0` resolves `@firebase/app@0.16.2` while `@firebase/auth` resolves `0.16.5`, so `getAuth` threw "Component auth has not been registered yet" against a second component registry. After that, `loadItems` fetched `/v1/items` from the Vite dev server itself, got the SPA `index.html` fallback and surfaced a raw `Unexpected token '<'` JSON parse error.

**What changed:**
- `dashboard/package.json` / `package-lock.json`: pins `@firebase/app@0.16.2` as a direct dependency so `firebase/app` and `firebase/auth` share one component registry. If a later `firebase` upgrade splits the versions again, npm errors loudly instead of silently breaking auth.
- `dashboard/vite.config.ts`: dev proxy sends `/v1` to the local FastAPI server on `localhost:8000`.
- `dashboard/src/items.ts`: unreachable API and non-JSON responses now show friendly messages instead of raw parse/network errors.
- `dashboard/src/items.test.ts`: covers the HTML-response, unreachable-server and happy paths.

---

## 2026-11-11 — BAC-9: manual test harness for the real-article checks

**Who:** Habib, on Samuel's PR #31.

**Why:** BAC-9 R5 needs 5–10 checks on real articles, and the probe is not part of the extension build.

**What changed:** `extension/poc/webpage-engagement/harness.ts`: an overlay showing the probe's live dwell, depth, focus, idle and qualified state, bundled with esbuild and pasted into the DevTools console. Steps and expected results are in the PoC README; BAC-9 `validation.md` R5 points to it. Details: `docs/specs/BAC-9-webpage-engagement/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-11 — BAC-9: probe no longer qualifies pages without user input; aligned with merged BAC-7

**Who:** Habib, on Samuel's PR #31.

**Why:** PR #31 review found two ways a page could qualify without the user reading it. Browsers mark every `scroll` event as trusted, including scroll restoration on reload, so a reload alone gave depth and 30 s of dwell. The page height was measured only on scroll, so a page that grew after load stayed "fully scrolled". BAC-7 (#12) is now merged, and the probe's rule version and missing R-10 sampling did not match it.

**What changed:**
- `extension/poc/webpage-engagement/`: a scroll counts as activity and depth only within 2 s of direct input (`pointerdown`, `keydown`, `wheel`, `touchmove`) or while a pointer is held. Other scrolls and the starting position only update geometry. The page is re-measured every second, which also keeps a capped in-memory scroll trace (R-10). Rule version is `web-dwell-scroll-v1`. `observeCurrentPage` returns `{ stop, scrollTrace }`.
- New `browserAdapter.test.ts` (9 tests; 5 of them fail on the previous adapter) and one more probe test.
- BAC-9 `requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md` and the PoC README updated to match; the two 2026-11-09 BAC-9 entries below moved into date order.

**Backup:** Git history.

## 2026-11-11 — BAC-9: engagement probe review fixes (activity, focus, R-7)

**Who:** Samuel (with T3/Devin).

**Why:** PR #31 review against the merged BAC-7 spec: R-6 counts scroll, mouse move, key and touch as activity and needs a focused window; R-7 counts a window-fitting page as scrolled; a document shrink plus a small scroll could inflate depth to 1.

**What changed:** `extension/poc/webpage-engagement/`: trusted scroll and a 1-second-throttled `pointermove` now count as activity; dwell requires `visible` **and** `hasFocus()`; scroll depth is measured against the largest scrollable range seen, reports `1` for window-fitting pages and `null` only before any measurement. Tests and README updated (5/5 pass).

**Backup:** Git history.

## 2026-11-11 — BAC-30: notice wording fixes and the Firebase note in the PRD (PR #29 review)

**Who:** Habib, on Samuel's PR #29.

**Why:** Last review points on PR #29. The page rule was worded as "address begins with", but it checks the first path segment. "You can add your own" excluded sites described a control that BAC-48 hasn't built yet. The notice's promise that only titles and descriptions go to Hugging Face binds the summarizer (BAC-58). BAC-30 also asks for the PRD to note that Firebase Authentication processes sign-in data in the US.

**What changed:**
- `docs/proposals/bac30-privacy-notice/notice-draft.md`: the page rule now names the path (`/admin`, `/login`, …, e.g. `example.com/login`). Adding your own excluded sites is bracketed until BAC-48 is built. The Hugging Face paragraph says addresses and engagement data are not sent and source links are added on our server. A review note says BAC-58 must keep to this. The Firebase note now points at the PRD instead of the ticket.
- `docs/requirements/Product Requirements Document (PRD).docx`: new paragraph "Sign-in data outside the EU" in the GDPR section, after "Controller role". It says Firebase Authentication processes email, user ID, IP address and browser information in Google's US data centres, that this is the exception to the EU-region rule, that captured content never goes to Firebase, and that the notice must disclose it. `PRD (Reviewed).pdf` is re-exported later under BAC-50.

**Backup:** Git history.

## 2026-11-11 — BAC-30: privacy notice names Hugging Face as recipient (PR #29 review)

**Who:** Samuel (Devin, on Samuel's behalf), addressing Habib's review on PR #29.

**Why:** A privacy notice must name the recipient that processes captured content. Habib's review asked the draft to name Hugging Face, state exactly what is sent to it, state what stays on our own server, move deployment notes (GPU cost, EU implication) out of user-facing text, and reflect #11's merged capture scope.

**What changed:**
- `docs/proposals/bac30-privacy-notice/notice-draft.md`: summaries attributed to Hugging Face running the model on Google Cloud under our account; sent data specified as captured items' titles and descriptions; embeddings and topic grouping stated to run on our Cloud Run service and never sent to Hugging Face; DPA and endpoint region kept as bracketed placeholders.
- Same file: "proposed" and the descriptions bracket dropped from the capture paragraph; the default exclusion categories (webmail, banking/payments, Danish public services, digital post and health, account/password managers) and the never-captured first-path-segment rule (admin, wp-admin, login, signin, account, checkout, settings) added.
- Same file: GPU availability/cost and the "do not imply all processing is in the EU" note moved to *Implementation and review notes*; the notes now point at `server/app/sync/defaults.py` as the source of the exact exclusion list.

**Backup:** Git history.

## 2026-11-11 — BAC-30: PR #29 review fixes (capture scope, changelog, overview)

**Who:** Habib, on Samuel's PR #29.

**Why:** PR #11 was merged on 2026-11-10 and decided the capture scope, so the draft's "still under review in #11" was out of date. The merge with `main` had also left the 2026-11-09 entry without its last line.

**What changed:**
- `docs/proposals/bac30-privacy-notice/REVIEW.md` and `notice-draft.md` (review notes): capture scope stated as decided in #11 (titles and descriptions only, no page text); the notes add #11's request to list excluded sites and the page rule.
- `CHANGELOG.md`: the 2026-11-09 BAC-30 entry gets its `Backup` line back.
- `OVERVIEW.md`: `bac30-privacy-notice/` added to the `docs/proposals/` list.

**Backup:** Git history.

## 2026-11-11 — BAC-30: privacy notice updated to the managed Hugging Face endpoint decision

**Who:** Samuel (with T3/Devin).

**Why:** PR #29 review noted the "considering a managed endpoint" paragraph contradicted the then-current self-hosted NFR-6. The design docs now record the managed Hugging Face inference endpoint decision (#38, merged), so the notice states it as decided but pending deployment.

**What changed:** `docs/proposals/bac30-privacy-notice/notice-draft.md`: the endpoint paragraph now says summaries go to a managed HF inference endpoint on Google Cloud under the project's own account (planned, not yet deployed), only text to be summarised is sent, and the DPA, region, GPU availability and cost remain to be confirmed. Merged `main` in; kept both changelog entry sets.

**Backup:** Git history.

## 2026-11-10 — BAC-53: biweekly Agile report for cycle 5, with the cycle 6 plan

**Who:** Habib.

**Why:** Cycle 5 (28 Oct – 10 Nov) ended; the supervisor gets a biweekly report. The plan for cycle 6 comes from the backlog created in Linear on 2026-11-10 (BAC-41 to BAC-70), working back from the report hand-in on 10 December.

**What changed:**
- New `docs/agile-reports/Formal_Agile_Biweekly_Student_Report_cycle 5.docx` and its PDF export, in the same format as cycle 4.
- Section 1: the 12 tasks planned in the cycle 4 report plus the unplanned work (BAC-7, 39, 35/36, 38/40, the model-hosting change, BAC-9). Three tasks changed owner (encryption and sync endpoints to Habib, dashboard to Samuel). **The hours column shows planned estimates, not tracked actual hours**, and says so. Habib filled in estimates for the five unplanned tasks; total 109 h.
- Section 2: the 22 Linear Cycle 6 issues with their estimates (about 143 h; Habib added BAC-9 = 4, BAC-17 = 6, BAC-18 = 6, also set in Linear). Each task names its owner from the Linear assignee at the start of cycle 6 (2026-11-11): about 73 h for Habib, 66 h for Samuel and 4 h shared for the demo (BAC-34).
- Section 3: why the demo moved to cycle 6, the unverified Hugging Face endpoint, and the plan being above the usual capacity.
- `OVERVIEW.md`: `docs/agile-reports/` now lists cycle 5.

**Backup:** Git history.

## 2026-11-10 — Report: PR #17 brought up to date with `main`

**Who:** Habib, on Samuel's PR #17.

**Why:** #14 (the report branch #17 targeted) and #38 (model hosting) were merged, so #17 conflicted with `main` in the changelog and all five chapters. Its model-hosting wording was written before #38 decided it.

**What changed:** Merged `main` into `samuel/bac-40-report-corrections`.
- **Kept from `main`:**
  - the agreed managed Hugging Face wording (Abstract, Introduction, SG-4/SG-5, NFR-6, stack comparison, summarisation row, accepted drawbacks),
  - the Bemmann et al. wording checked against the paper,
  - crypto-shredding (built in BAC-29) instead of "a proposed account-deletion mechanism".
- **Kept from #17:** SG-5 says "source links", since only titles and descriptions are captured and a summary has no timestamps to cite.
- **Combined:** the feasibility section keeps `main`'s specifics with #17's caution ("the design addresses these rules", "GDPR assessment", and a closing sentence that everything must be verified before participant data is processed). The stale-summary paragraph gets #17's "the implementation must define and test" this interval.
- #17's other changes (Lin et al., binge-scrolling, RAGAS metric names, Gonzalez figures, unmeasured search latency, Theme 2/4/6 conclusions) merged without conflict.
- `CHANGELOG.md`: every entry from both sides kept, newest first, one copy each.

**Backup:** Git history.

## 2026-11-10 — BAC-35/36: activity and sequence drafts redrawn after review

**Who:** Habib, on Samuel's PR #30.

**Why:** PR #30 review: the drafts lacked UML start and end nodes and had dead-end branches; the sequence diagram had no dashboard sign-in, no replies and no self-messages. They also predated the sync contract now on `main`.

**What changed:**
- `docs/proposals/bac35-36-diagrams/TopicTrail_Activity_Sequence_Drafts.drawio`: both pages redrawn. Activity: swimlanes (extension, API, dashboard), initial, final and flow-final nodes, merge nodes for the next-item and retry loops, separate consent and settings calls, three upload outcomes (accepted or rejected IDs removed, since rejections are final; `409`/`403`/`5xx`/network errors keep the queue). Sequence: numbered calls with dashed replies, self-messages for extension and API steps, `loop` and `alt` fragments, a Firebase sign-in for the dashboard, and "PostgreSQL" instead of "Encrypted database" (the API encrypts with Tink). Token verification stays an API → Firebase call because the server uses `check_revoked=True`.
- `docs/proposals/bac35-36-diagrams/REVIEW.md`: status, review history and open points.
- `OVERVIEW.md`: lists the new proposal folder.

**Backup:** Git history (Samuel's first draft is commit `9bef65e`).

## 2026-11-10 — Report: citations checked against the sources

**Who:** Habib.

**Why:** Samuel's review of PR #14 asked for a source and citation check. The bibliography metadata and the numbers were already checked on 2026-11-09, and the text fixes for those are in PR #17. This pass checks that the cited sources actually support the sentences that cite them (107 citations of 40 sources), using the papers' abstracts.

**What changed:**
- `Project_Background.tex`:
  - Chen et al. 2023: the Stroop task came after the videos, not during them.
  - Bemmann et al. 2022: "deters users, who then use the app less", as in the paper, instead of "increases feelings of surveillance".
  - Chaudhry & Alajmi 2024: described as an interview study with scientists, with the challenges they report.
  - Mean Reciprocal Rank is now credited to Voorhees (TREC-8 QA, 1999), which is added to `References.bib`. Manning et al. is cited for Precision@k and Recall@k only.
- `Problem.tex`: neither cited source supports "switching rapidly between sources during a single browsing session", so the sentence now states only what Chaudhry & Alajmi support (information fragmented across sources) and no longer cites Lin et al. there.
- `References.bib`:
  - `wu2018beyond` no longer has both volume and number, which removes the BibTeX warning.
  - Added the arXiv DOI for BERTopic and the ACL Anthology link for V-measure.
- Confirmed against the abstracts with no change needed: Nguyen et al. 2025 (71 studies, N = 98,299, r = −.38 and −.41), Biedermann et al. 2023 (565 students, eight texts, up to 70%), Zhan et al. 2022 (D2Q), and Bemmann et al.'s N = 227.
- Every cited key is defined. `alami2019does`, `alami2022scrum` and `chrome_extensions_get_started` are in the file but not cited, so they don't appear in the bibliography.
- Build: 51 pages, no undefined citations or references, no BibTeX warnings.

**Backup:** Git history.

## 2026-11-10 — Report: review fixes for PR #14, diagrams re-exported, schema layout fix

**Who:** Habib.

**Why:** Samuel's review of #14 asked for the branch to be brought up to date, the model-hosting and diagram alignment, and a full build. The Copilot review of #14 found six places where the report no longer matched the code or the design, each checked against the source before changing it.

**What changed:**
- Merged `main` (BAC-28/31/33 and the model-hosting decision, #38) into `habib/report-setup`.
- `docs/report/Chapters/`:
  - Retention rule: the watch ratio is capped at 1, and a video also needs at least the continuation checkpoint (default 5 s, or the whole video if shorter), as in `extension/lib/engagement.ts`. Changed in `Solution` (formula, examples and the "if engaged" arrow), `Introduction` and FR-2 in `Project_Background`.
  - Only titles and descriptions are captured, never page text (BAC-39). The report now says `description` (not `text`) for `content_items`, `TITLE`/`DESCRIPTION` chunk origins and the encrypted-field list, and no longer calls this an open decision.
  - The 24-site default exclusion list and the login/account/checkout/settings path rule are now described as current defaults, not a proposal.
  - EU residency of captured content is described as a requirement, with the summarisation endpoint's EU region still to be verified.
  - Same-owner integrity: summaries → topics uses separate foreign keys, so that link is kept by the server, not the database.
  - Stale summaries are described as asynchronous invalidation; until the rebuild, a stale summary can still contain deleted material.
  - The schema now has eleven tables, including `upload_receipts`.
- `docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio`: moved `upload_receipts` (added in #36) to a free spot under `topic_memberships`. It overlapped the topics → summaries line, and its text overlapped its title. No content change.
- `docs/report/Images/`: re-exported `class-diagram-v3.pdf`, `crc-cards.pdf` and `data-schema.pdf` from the current `.drawio` files (draw.io `--export --format pdf --crop`), so they now show the managed endpoint and `description`.
- Build: `latexmk -pdf main.tex` gives 51 pages with no undefined citations or references. Two harmless warnings remain: the font warning `T1/cmtl/b/n`, and a BibTeX warning that `wu2018beyond` has both volume and number.

Still open: the full source and citation check, and the open questions in the PR description.

**Backup:** Git history.

## 2026-11-10 — Report: model-hosting wording aligned with the managed Hugging Face decision

**Who:** Samuel, with T3/Devin review fix for PR #14.

**Why:** The report is aligned with the managed Hugging Face hosting direction recorded in the design docs (PR #38): the summarising LLM runs on a managed Hugging Face Inference Endpoint on Google Cloud, operated under our own account (planned, not yet deployed). NFR-6's intent is kept (no captured content sent to a third-party AI service outside our control); a Hugging Face data processing agreement (a second GDPR processor) is still to be confirmed. CPU embeddings stay in our own server.

**What changed:** `docs/report/Chapters/` (`Abstract`, `Introduction`, `Problem`, `Project_Background`, `Solution`): replaced the "self-hosted" / "Cloud Run L4 GPU" / "own container" claims with the managed-endpoint wording, marked the endpoint as planned, replaced the "about 20 s first summary" figure with "latency and cost still to be measured", and named Hugging Face as a second processor with the DPA still to be confirmed. Comparison claims about other stacks (Stack D, Stack F) and the CPU embedding row are unchanged. `References.bib` and the encryption/consent/architecture text are untouched. **Stale diagram PDFs:** `docs/report/Images/class-diagram-v3.pdf` and `docs/report/Images/crc-cards.pdf` still show the old self-hosted wording and must be re-exported from the updated drawio files (`docs/design/diagrams/`, after PR #38 is merged); they were not regenerated here.

**Backup:** Git history.

## 2026-11-10 — BAC-33: sync endpoints spec

**Who:** Habib; review by Samuel pending.

**Why:** Spec-driven rule: BAC-33 (upload, settings and consent endpoints) gets its spec agreed before the code.

**What changed:** New `docs/specs/BAC-33-sync-endpoints/` (requirement R-1 to R-28, plan, validation, changelog). Agreed decisions: BAC-33 also creates the user, key and default settings on the first verified request; `text` becomes `description` in storage and diagrams; article `engagementScore` is the best scroll depth (proposed until BAC-9); unpausing without consent is refused. `openapi.yaml`, the data schema and the class diagram are updated with the code, not in this change.

**Backup:** Git history.

## 2026-11-10 — Model hosting: managed Hugging Face inference endpoint on Google Cloud (was self-hosted)

**Who:** Samuel, with T3/Devin.

**Why:** Recorded decision: the model is a managed Hugging Face Inference Endpoint on Google Cloud, operated under our own account, replacing a self-hosted open-weight LLM on a Cloud Run GPU. NFR-6's intent is unchanged: captured content is never sent to a third-party AI service outside our project boundary, and the model runs under our control on our cloud boundary. Only the mechanism changed, from self-hosting to a managed endpoint under our account. This is a design decision only: the endpoint is planned and not yet deployed or implemented.

**What changed:**
- `docs/requirements/Non_functional_requirements_TopicTrail.docx`, `Product Requirements Document (PRD).docx`, `Functional_requirements_TopicTrail.docx`, `ToS Feasibility.odt` and `TopicTrail_FR_NFR_Requirements.xlsx`: reworded the "self-hosted models" statements (NFR-6, GDPR, metrics, embeddings and summaries). The PRD and ToS Feasibility now say the managed endpoint is meant to act only as our processor, with a data processing agreement with Hugging Face still to be confirmed.
- `docs/design/TopicTrail Tech Stack Options.docx`: added an update note (2026-11-10), changed the Decision section (Summaries row, reasons 1, 4 and 5, drawbacks, plan) and the stack B description. The option comparison is kept as evaluated on 2026-10-29.
- `docs/design/diagrams/` class diagram v3, CRC cards and class diagram v2, and `docs/design/TopicTrail Class Diagram explainer.html`: Summarizer and the background-work wording now name the managed endpoint.
- `AGENTS.md` (Decided stack), `OVERVIEW.md` (comparison table and to-dos) and `server/README.md` (stack line, marked planned): same wording.
- **Needs a manual edit, not changed:** `docs/design/TopicTrail Tech Stack.pdf` is an export that still has the old wording; re-export it from the updated .docx.
- Left unchanged on purpose: `docs/archive/`, `docs/proposals/` and earlier `CHANGELOG.md` entries (history), and the option-by-option comparison in the Tech Stack Options document.
- Merge with `main` (Habib, with Claude Code): kept the new BAC-31/BAC-33 sections in `server/README.md` with the new stack line, and changed the last "self-hosted AI models" note in class diagram v3 to the managed endpoint (embeddings stay on the CPU in our server).

**Backup:** Git history.

## 2026-11-10 — BAC-33: sync endpoints built

**Who:** Habib; review by Samuel pending.

**Why:** BAC-33: the extension needs to upload captures and manage settings and consent.

**What changed:** The server now implements `GET`/`PATCH /v1/settings`, `GET`/`POST`/`DELETE /v1/consent` and `POST /v1/sync/items`, creates the user and key on the first verified request, and answers errors as problem+json without captured content. Migration 002 renames `content_items.text` to `description`. `openapi.yaml` gains a 403 on `PATCH /v1/settings` and clearer merge and `engagementScore` rules; the data schema and class diagram use `description`. Details and open checks: `docs/specs/BAC-33-sync-endpoints/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-10 — BAC-33: concurrent first sign-in no longer returns 401

**Who:** Habib.

**Why:** A timing-dependent CI failure (on PR #30) showed that two simultaneous first requests from the same account could give one of them 401. The clash was reported on the unique `users.email` index, which `ON CONFLICT` doesn't cover.

**What changed:** `server/app/accounts.py` looks the identity up again after that error and returns the account if it now exists. A new test triggers the case every time, and the BAC-33 `validation.md` has a new row for it. Details: `docs/specs/BAC-33-sync-endpoints/CHANGELOG.md`.

**Backup:** Git history.

## 2026-11-09 — Implement isolated BAC-9 engagement probe

**Who:** Samuel.

**Why:** Verify the provisional webpage-engagement logic without enabling collection or upload.

**What changed:** Added the standalone `extension/poc/webpage-engagement/` observer, deterministic tests and usage/limitations notes. Updated the BAC-9 plan and validation status. Real-article checks remain pending.

**Backup:** Git history.

## 2026-11-09 — BAC-9 webpage engagement proposal

**Who:** Samuel.

**Why:** Prepare the webpage proof of concept while its engagement thresholds are under review.

**What changed:** Added a draft requirements, plan and validation package. It does not capture, store or upload data.

**Backup:** Git history.

## 2026-11-09 — BAC-30 privacy notice proposal

**Who:** Samuel.

**Why:** Prepare consent and privacy wording for peer review while the project confirms its data flows and research arrangements.

**What changed:** Added an explicitly incomplete notice draft and review notes under `docs/proposals/bac30-privacy-notice/`. No participant-facing notice or shared requirements document was changed.

**Backup:** Git history.

## 2026-11-09 — Report bibliography checked against Crossref and the sources

**Who:** Habib.

**Why:** PR #14 review asked for a source and citation check before the report is treated as submission-ready.

**What changed:** `docs/report/References.bib`: every DOI checked against Crossref and every author list compared. Fixed: `li2024delving` authors (Dasong Li et al., not "Dingquan Li and others") and venue (ECCV 2024 main proceedings, not the workshops); wrong DOIs for `reder1980comparison`, `xie2025using` and `chaudhry2024personal`; wrong first names in `lush2014fundamental` (Antoinette), `grusky2017modeling`, `gonzalez2023automatically` and `kolovson2020understanding`; `bendersky2025searching` year (2024); `tauscher1997how` pages; added missing DOIs for `tauscher1997how`, `cockburn2001what` and `es2024ragas`. Numerical claims in Chapters 1–4 were checked against the papers; the text corrections they need are in PR #17's paragraphs, so they are left to that PR. No chapter text changed here.

## 2026-11-09 — BAC-7: spec updated with BAC-8 findings

**Who:** Habib.

**Why:** BAC-8 (PR #20) tested the video rule in real Chrome; PR #12 also conflicted with its base.

**What changed:** BAC-7 `requirement.md` R-1 (the stretch before a pause counts), R-5 (live streams recognised from the player, not their length) and decision 3 (ad check confirmed); `validation.md` and the BAC-7 `CHANGELOG.md` updated. Merged the updated BAC-39 branch.

## 2026-11-09 — BAC-8: PR #20 review fixes

**Who:** Habib.

**Why:** PR #20 review: the last playback step before a pause was lost, and a refused save was dropped silently.

**What changed:** `extension/lib/engagement.ts` counts the step that ends in a pause or the end of the video (visible, no ad). `extension/lib/contentCaptureScript.ts` handles `{ saved: false }` on purpose (not resent) and retries failed sends no sooner than 5 s later. BAC-8 `requirement.md` (R-5, R-10), `plan.md`, `validation.md` and `CHANGELOG.md` updated. Branch merged with the updated BAC-32 branch.

**Backup:** Git history.

## 2026-11-09 — BAC-32: brought up to date with main

**Who:** Habib.

**Why:** PR #16 review: the branch conflicted with main after the BAC-29 work and the BAC-32 account-isolation clarification (PR #15) were merged.

**What changed:** Merged `main` into `habib/bac-32-code`. BAC-32 `requirement.md`, `plan.md` and `validation.md` keep the merged rule that unowned BAC-26 data and consent are never assigned to the first account (the plan no longer says they are moved), together with what the implementation added (R-7 **Cancel**, the switch warning surviving the popup closing, `npm run mock-api`). `validation.md` uses the real function name `waitingCountFor`. `OVERVIEW.md` lists the BAC-29 and BAC-32 spec folders.

**Backup:** Git history.

## 2026-11-09 — BAC-35/36 activity and sequence drafts

**Who:** Samuel.

**Why:** Prepare current browser-extension and web-application flows for team review.

**What changed:** Added two editable draw.io draft pages and review notes. The diagrams describe a proposed flow, not completed implementation. No existing diagram was replaced.

**Backup:** Git history.

## 2026-11-08 — BAC-27 dashboard skeleton

**Who:** Samuel with Codex.

**Why:** Add the first authenticated dashboard slice with safe captured-text rendering.

**What changed:** Added Google sign-in via Firebase, bearer-token item loading, plain-text title rendering, safe link protocols, restrictive Firebase Hosting headers and BAC-27 spec records. No API rewrite is configured because the base server has no item endpoint and no verified Cloud Run target; Hosting no longer has a catch-all rewrite that could return HTML for API requests.

**Backup:** Git history.

## 2026-11-08 — Remove key aliases during local destruction

**Who:** Samuel with Codex.

**Why:** Interrupted local key creation could leave a temporary hard link to a key after destruction.

**What changed:** Local destruction removes temporary key files, including on retry. An unwrap that loses a race with destruction reports a destroyed key. Tests cover both cases, and the server README explains the lifetime of an open cipher.

**Backup:** Git history.

## 2026-11-08 — BAC-32: clarify account isolation

**Who:** Samuel, during PR review.

**Why:** Unowned legacy data and consent must not be assigned to the first person who signs in.

**What changed:** Aligned the requirements, plan and validation with preserving legacy data untouched, and clarified the different handling of HTTP 200 rejections and 422 isolation.

**Backup:** Git history.

## 2026-11-08 — BAC-31 Firebase token verification candidate

**Who:** Samuel with Codex.

**Why:** Protected server requests need a verified Firebase identity before later account or tenant work can be built safely.

**What changed:** Added a reusable FastAPI dependency that verifies Firebase ID tokens through the Admin SDK, requires an explicit project ID, checks revocation and derives the principal from verified claims. This candidate does not create a database user, add protected API routes or implement account lifecycle coordination; BAC-31 remains incomplete.

**Backup:** Git history.

## 2026-11-08 — BAC-28 integration contract

**Who:** Samuel.

**Why:** Give dependent authentication and encryption work a concrete contract for review.

**What changed:** Documented verified identity mapping, fresh user IDs and key lifecycle safeguards; clarified deferred service work and receipt handling. No authentication or cloud provisioning was added.

**Backup:** Git history.

## 2026-11-03 — Report review and theme conclusions

**Who:** Samuel, with Codex.

**Why:** The theme copies omitted the conclusions approved in the shared literature review, and selected report claims needed to reflect the evidence and the later managed-inference direction.

**What changed:** Added the approved conclusions to Themes 2, 4 and 6. Corrected selected literature descriptions and qualified claims about model hosting, privacy assessment, deletion and unmeasured latency in the report chapters. The report diagrams and other project requirements still need a coordinated architecture update; this PR does not claim that implementation, compliance or the full literature audit is complete.

**Backup:** Git history; the shared literature review remains unchanged.

## 2026-11-03 — Encryption module implemented (BAC-29)

**Who:** Written by Claude Code at Habib's request.

**Why:** Build the per-user encryption described in `docs/specs/BAC-29-encryption-module/`; BAC-33 (sync endpoints) needs it.

**What changed:** `server/app/crypto/` (per-user envelope encryption with Tink, `urlHash`, key destruction) with tests, including the crypto-shredding test for NFR-6. `server/pyproject.toml` adds `tink`; `server/.gitignore` adds `.keys/`; `server/README.md` documents the module. No diagram change: the schema already has `wrappedDataKey` and `kmsKeyName`, and these stay storage-only.

**Backup:** Git history.

## 2026-11-03 — Spec files for BAC-29 (encryption module)

**Who:** Written by Claude Code at Habib's request.

**Why:** The team works spec-driven: requirements, plan and validation before code. BAC-29 blocks BAC-33 (sync endpoints) and the end-of-sprint demo.

**What changed:** New `docs/specs/BAC-29-encryption-module/` (`requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md`). Four decisions are open for review, including storing both data keys in the single `wrappedDataKey` column and how account creation calls key provisioning (PR #18). `OVERVIEW.md` lists the new spec folder.

**Backup:** Git history.

## 2026-11-03 — BAC-32: spec decisions agreed (sign-in first, queue per account)

**Who:** Habib; Samuel to review in the pull request.

**Why:** Habib settled the four open decisions in the BAC-32 draft.

**What changed:** `docs/specs/BAC-32-extension-sign-in-and-upload/` reworked. Sign-in is now required before consent and tracking. The queue, consent and settings are stored per account; switching accounts warns and offers to keep or delete the other account's waiting items, instead of clearing them. Items the server rejects as invalid move to a "couldn't upload" list that the user can see. Sign-in uses `launchWebAuthFlow` with the Firebase SDK's extension build instead of hand-written REST calls. Host permissions shrink to the API origin. Requirements renumbered (R-1 to R-26). No code, schema or API change yet.

**Backup:** Git history.

## 2026-11-03 — YouTube capture implemented (BAC-8)

**Who:** Written by Claude Code at Habib's request.

**Why:** Build the capture described in `docs/specs/BAC-8-youtube-capture/`; needed for the end-of-sprint demo (BAC-34).

**What changed:**
- `extension/`: a content script on `https://www.youtube.com/*` measures watched time (playing, visible, no ads, no seeks) and sends a video once it meets the BAC-7 rule; the background re-checks consent, pause, excluded sites and the rule before queuing it. New `lib/` modules and tests; `README.md` updated.
- `TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`: `EngagementDetector` gains `-continuationTimeSec: int`, and its note mentions the 5 s gate. The CRC cards and the v2 diagram are unchanged (older version, left as is).
- `docs/specs/BAC-32-extension-sign-in-and-upload/requirement.md`: R-21 notes that BAC-8 adds the YouTube content script.

**Backup:** Git history.

## 2026-11-03 — Spec files for BAC-8 (YouTube capture)

**Who:** Written by Claude Code at Habib's request.

**Why:** The team works spec-driven: requirements, plan and validation before code. BAC-8 is needed for the end-of-sprint demo (BAC-34).

**What changed:** New `docs/specs/BAC-8-youtube-capture/` (`requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md`), applying the BAC-7 watch-ratio rule to YouTube. Five decisions are open for review, including adding a content script for `https://www.youtube.com/*` (replaces BAC-32 R-21's "no content scripts"). `OVERVIEW.md` lists the new spec folder.

**Backup:** Git history.

## 2026-11-03 — BAC-32: Firebase project set up, real sign-in works

**Who:** Habib.

**Why:** BAC-32 needed a real Firebase sign-in in the extension (check M3).

**What changed:**
- Firebase project `topictrail` created with Google sign-in, plus a Google OAuth web client for the extension's fixed ID; recorded in BAC-32 `requirement.md` section 6. Values stay out of the repo (`.env.local`).
- `extension/wxt.config.ts`: `npm run dev` keeps its Chrome profile in `.wxt/chrome-data`, so sign-in survives a restart during development.
- BAC-32 check M3 passed; `validation.md`, `plan.md`, the BAC-32 changelog and `extension/README.md` updated.

**Backup:** Git history.

## 2026-11-03 — BAC-32: manual checks run, test-token leak fixed

**Who:** Habib.

**Why:** Running the BAC-32 manual checks showed that a test token in `.env.local` reached the production bundle (R-20).

**What changed:**
- `extension/lib/config.ts` reads each `WXT_*` variable by name (reading `import.meta.env` whole inlined all of them); a new test guards this.
- `extension/test/mockServer.ts`: offline switch (`o` + Enter) for check M2; `validation.md` M2 and `.env.example` updated.
- Results of M1, M2, M4 (test tokens), M5 and M6 are in the BAC-32 `CHANGELOG.md`. M3 waits for the Firebase project.

**Backup:** Git history.

## 2026-11-03 — BAC-32: extension sign-in and upload implemented

**Who:** Habib; Samuel to review in the pull request.

**Why:** BAC-32 (sprint task 5): the extension must sign the user in and upload the pending queue, removing items only once the server confirms them.

**What changed:**
- `extension/`: sign-in first (Google via `launchWebAuthFlow` + Firebase `signInWithCredential`, run in the service worker), per-account storage with the account-switch warning, `SyncClient` (upload in batches of 100, consent, settings push and fetch, 401 refresh, 413/422 splitting with a "could not upload" list), a sync scheduler (start-up, sign-in, popup, 5-minute alarm, 10 s after new items, backoff 1 to 30 min), popup screens, `.env.example`, a dev-only test token that a post-build check keeps out of production builds, `npm run mock-api`. Manifest permissions: `storage`, `identity`, `alarms`, API origin. New dependency: `firebase`; dev: `ajv`, `ajv-formats`, `yaml`, `jiti`. 133 tests.
- Class diagram v3: `BrowserExtension.signOut()`, `SyncClient.updateSettings(partial)`, `ExtensionStorage.failedItems` (BAC-32 R-26).
- BAC-26 `requirement.md`: R-1, R-19 and R-21 point to what BAC-32 replaced.
- BAC-32 spec: R-7 gains **Cancel** and the warning survives the popup closing; plan and validation list the real files and use `npm run mock-api` instead of Prism (Prism returns fixed example IDs, so the queue would never empty).
- Real Google sign-in is not tried in Chrome yet: the Firebase project does not exist (validation M3).

**Backup:** Git history.

## 2026-11-03 — BAC-28 local database foundation

**Who:** Samuel, with Codex assistance and independent review.

**Why:** Provide a testable local backend database foundation for the sync and authentication work.

**What changed:** Added the initial schema, transactional migration runner, PostgreSQL integration tests, Compose development setup and CI smoke test. Authentication, encryption and tenant access isolation remain separate work. Key provisioning and capture defaults need alignment before finalising the schema.

**Backup:** Git history. No cloud resources or real user data were used.

## 2026-11-02 — BAC-28 working specification

**Who:** Samuel, with Codex assistance.

**Why:** Prepare the assigned backend and database foundation against the current design and its dependent tasks.

**What changed:** Added a draft requirements, plan and validation package under `docs/specs/BAC-28-backend-database/`. No implementation or cloud deployment yet.

**Backup:** Git history.

## 2026-11-01 — Design diagrams added to the report

**Who:** Habib, with Claude Code.

**Why:** The report described the class diagram and data schema but showed neither; its only architecture figure was a hand-drawn TikZ sketch captioned as "Class Diagram v3", which it is not.

**What changed:**
- docs/report/Images/: added `class-diagram-v3.pdf`, `data-schema.pdf` and `crc-cards.pdf`, exported (cropped, vector) from the matching `.drawio` files in `docs/design/diagrams/` with the draw.io Desktop CLI.
- docs/report/Chapters/Solution.tex: new Figure 4.2 (class diagram v3, full page) and Figure 4.3 (data schema, landscape page); the TikZ figure (4.1) is now captioned as a simplified overview and points to Figure 4.2; Sections 4.2 and 4.4.1 reference the new figures.
- docs/report/Chapters/Appendix.tex and main.tex: replaced the empty template sections with Appendix A "Design Diagrams" holding the CRC cards (Figure A.1); the appendix chapter title no longer repeats "Appendix A".
- Not included: the detailed v2 class diagram, because it predates v3 and contradicts the current design (e.g. `SyncController`, `SOCIAL_POST`, a `changesSince` pull endpoint); and the archived Electron diagrams.
- OVERVIEW.md: notes that the report's diagram PDFs must be re-exported when a `.drawio` file changes.

**Backup:** Git history.

## 2026-11-01 — Report chapters 1–4 checked against the design and requirement documents

**Who:** Habib, with Claude Code (review).

**Why:** The drafted Abstract and Chapters 1–4 contradicted the class diagram v3, data schema, API spec, tech stack decision, PRD, ToS Feasibility, Theme 4 and `OVERVIEW.md` in several places.

**What changed:**
- docs/report/Chapters/Abstract.tex, Introduction.tex, Project_Background.tex (Table 2.1, FR-2): 0.1 is now the watch-ratio threshold; the continuation checkpoint is a separate secondary signal in seconds (matches `engagementThreshold` and `continuationTimeSec` in openapi.yaml). Web-page engagement (active dwell time, scroll depth) is now mentioned.
- "Encrypted semantic search" reworded: embeddings are encrypted at rest and searched in memory per user after decryption (PRD, tech stack decision).
- Project_Background.tex: removed the claim that users can delete topics (no such endpoint) and noted that ToS Feasibility recommends it; the Firebase footnote no longer claims an existing privacy notice; the MitID/borger.dk exclusion list is marked as proposed; the scope no longer settles the open "titles only vs. page text" question; Gonzalez et al. now notes the non-significant difference; Grusky et al. figures stated without the "tripling" claim; NFR-5/NFR-6 sources aligned with the FR/NFR spreadsheet; added label `sec:feasibility`.
- Problem.tex: explains how the sub-goals differ from the proposal's.
- Solution.tex: `EngagementEvent` no longer listed as a class-diagram concept (v3 has no such class; it exists only as the `engagement_events` table) and the step-2 text uses `EngagementDetector.onSignal()`; API table method names match openapi.yaml (`saveConsent`, `revoke`, `WebApp.showSummary`), the missing `/summary/expand` endpoint is added, search modes are upper-case with the topic filter, and export cites GDPR Art. 15 and 20 without embeddings; Plasmo is "development has slowed", not "maintenance mode"; embedding models are marked as still to be compared; Stack F described as running our own servers; added the accepted drawbacks the tech stack decision says the report must name (US CLOUD Act, Firebase account data in the US, GPU cold start); removed the uncited embedding-inversion claim; binary-quantisation recall is now something the evaluation measures, not a result; crypto-shredding mentions the KMS destruction period and that encryption does not protect the running server; chunk text added to the encrypted fields; web-page engagement noted as not yet fixed. Layout: Figure 4.1 labels no longer overlap boxes or the server zone title, and Sections 4.3–4.5 use short running-header titles so the page header no longer collides with the chapter name.
- Fixed the entry below (tab characters in "themes 1–6", bibliography entry count, title and Why now mention the drafted chapters).
- Not changed, pending a decision with Samuel: whether NFR-1–3 and FR-13/FR-14 are in the MVP (the NFR/FR documents and the spreadsheet disagree), and the spreadsheet-only requirements FR-H, FR-N and FR-R.

**Backup:** Git history.

## 2026-11-01 — Research themes 2, 4, 6 added; report cover page, BibTeX bibliography and Chapters 1–4 drafted

**Who:** Habib (added Theme 2, 4, 6 documents) and Antigravity.

**Why:** Complete the six literature review themes (docs/project/) and prepare the LaTeX bachelor report (docs/report/) with project metadata, all references from the proposal, themes 1–6 and ToS feasibility study, and a first draft of the Abstract and Chapters 1–4.

**What changed:**
- docs/project/: added Theme 2 - Personal Information Management and Retrieval.docx, Theme 4 - Automatic Summarisation.docx and Theme 6 - Privacy in Activity Tracking.docx. Updated OVERVIEW.md (themes 1, 3 and 5 → themes 1–6).
- docs/report/main.tex: filled in project subtitle (*TopicTrail: A Passive System for Semantic Organisation of Online Content*), running header title, authors (Habib Ahmed Wasi and Samuel Osei Adjabeng with SDU emails), supervisor (Amir Ghomashi), matched \bibliography{References} to the file's casing, and set \usepackage[expansion=false]{microtype} so pdflatex compiles cleanly with cmbright.
- docs/report/Chapters/: drafted Abstract.tex, Introduction.tex (Ch. 1), Project_Background.tex (Ch. 2, synthesising Themes 1–6, Table 2.1 of FR/NFRs, ToS/GDPR feasibility, and scope), Problem.tex (Ch. 3, problem formulation, SG-1 to SG-6 sub-goals, and engineering challenges), and Solution.tex (Ch. 4, Electron vs. Web App + Server transition, TikZ Class Diagram v3 architecture figure, Stack B and rejected languages justification, PostgreSQL schema, Cloud KMS + Tink crypto-shredding, two-step binary-quantised search, and OpenAPI /v1 contract).
- docs/report/References.bib: added 43 BibTeX entries across all six themes: Theme 1 passive/implicit interaction detection (Serim & Jacucci 2019, Biedermann et al. 2023, Grusky et al. 2017, Wu et al. 2018, Zhan et al. 2022, Li et al. 2024), Theme 2 PIM and retrieval (Lush 2014, Chaudhry & Alajmi 2024, Dumais et al. 2003, Elsweiler & Ruthven 2007, Bendersky et al. 2025), Theme 3 short-form video consumption and attention (Nguyen et al. 2025, Yan et al. 2024, Chen et al. 2023, Lin et al. 2024, Park & Jung 2024, Karunakaran et al. 2022, Alruwaili 2025), Theme 4 automatic summarisation (Reder & Anderson 1980, Leopold et al. 2013, Shimada et al. 2018, Gonzalez et al. 2023, Xie et al. 2025, Candan Şimşek et al. 2025), Theme 5 IR and clustering evaluation (Järvelin & Kekäläinen 2002, Manning et al. 2008, Rosenberg & Hirschberg 2007, Amigó et al. 2009, Es et al. 2024, Tauscher & Greenberg 1997, Cockburn & McKenzie 2001), Theme 6 privacy in activity tracking (Nissenbaum 2004, Shilton et al. 2009, Almuhimedi et al. 2015, Bemmann et al. 2022, Kolovson et al. 2020, Nicholas et al. 2019), plus embeddings/clustering and platform docs (Reimers & Gurevych 2019, Grootendorst 2022, Chrome Extension docs).

**Backup:** Git history.

## 2026-10-31 — BAC-32: draft spec for extension sign-in and upload

**Who:** Habib (drafted with Claude Code); Samuel to review.

**Why:** Spec-driven rule: the spec comes before the code. BAC-32 is in progress.

**What changed:** New `docs/specs/BAC-32-extension-sign-in-and-upload/` (requirement, plan, validation, changelog). Three points go beyond the Linear text: the extension must push `trackingPaused` to the server, because new users start paused and uploads would get `409`; the manifest needs `identity`, `alarms` and host permissions (replaces BAC-26 R-21); a different account signing in clears the pending queue. No code, schema or API change yet.

**Backup:** Git history.

## 2026-10-31 — PR review: consent renewal and concurrent storage

**Who:** Samuel, during PR review.

**Why:** Renewed consent could inherit tracking on, and a module-local queue lock did not coordinate separate extension contexts.

**What changed:** Consent renewal pauses tracking; the badge checks current consent and watches consent changes. Storage uses a browser-managed Web Lock across extension pages and the service worker. Added consent, badge and independent-context queue regression tests and aligned the requirements, plan and validation notes. Future content scripts must route storage writes through the background context.

**Backup:** Git history.

## 2026-10-31 — Extension skeleton implemented (BAC-26)

**Who:** Written by Claude Code at Habib's request.

**Why:** Build the privacy shell described in `docs/specs/BAC-26-extension-skeleton/` before any capture code exists.

**What changed:**
- `extension/`: `lib/` (`ExtensionStorage`, `ConsentManager`, `badge`, types, consent version), popup consent and main screens with the withdraw warning, background badge updates, placeholder privacy page, manifest limited to the `storage` permission, ESLint rule keeping React out of `lib/`, and tests for all of it. `@testing-library/user-event` added as a dev dependency. `extension/README.md` describes the structure.
- `TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`: `ConsentManager.requestOptIn(): boolean` → `requestOptIn(allowedTypes): boolean` (the screen passes the user's choice in). The CRC cards and explainer never named this method, so they are unchanged. `TopicTrail_ClassDiagram_WebApp_v2.drawio` still shows the old signature (older version, left as is).

**Backup:** Git history.

## 2026-10-31 — Spec files for BAC-26 (extension skeleton)

**Who:** Written by Claude Code at Habib's request.

**Why:** The team works spec-driven: each issue gets requirements, a plan and a validation list before code is written.

**What changed:**
- New `docs/specs/BAC-26-extension-skeleton/` with `requirement.md`, `plan.md`, `validation.md` and its own `CHANGELOG.md`.
- New convention: this file is the changelog for the whole repo; each feature or issue spec in `docs/specs/<issue>/` keeps its own `CHANGELOG.md` for changes to that spec and its code.
- `OVERVIEW.md`: `docs/specs/` added to the folder table.
- `AGENTS.md`, *Rules*: the *Changelog* rule mentions the per-feature changelogs, and a new *Specs* rule describes the `docs/specs/<issue>-<name>/` folder (`requirement.md`, `plan.md`, `validation.md`, `CHANGELOG.md`).
- The plan notes one proposed class-diagram change (`ConsentManager.requestOptIn` takes the chosen content types); the diagram is **not** changed yet, only when the code is written.

## 2026-10-31 — Validate stored engagement events and exports

**Who:** Samuel, during PR review.

**Why:** The event response added a required `id` to an input schema that rejected additional fields, making valid stored events impossible to validate.

**What changed:** The API shares event fields between separately closed input and response schemas. Contract tests validate exported events, required IDs, unknown fields and watch-ratio duration fields. Server development dependencies include the schema validator and YAML reader used by these tests.

**Backup:** Git history.

## 2026-10-31 — BAC-39: open API defaults decided

**Who:** Habib (decisions agreed in Claude Code session; Samuel to confirm in the PR review).

**Why:** BAC-16 left three defaults open. Code for sync (BAC-33), the privacy text (BAC-30) and the detection proofs of concept (BAC-8, BAC-9) needs them settled.

**What changed:**
- **Excluded sites and page rule:** the proposed default list and the never-captured first-path-segment rule (`admin`, `wp-admin`, `login`, `signin`, `account`, `checkout`, `settings`) are agreed. "Proposed" removed from `openapi.yaml`. BAC-30 must list them.
- **`continuationTimeSec` default = 5** (Li et al. 2024, see BAC-7). Set in `openapi.yaml` and the data schema (`DEFAULT 5`), and in the extension's `DEFAULT_SETTINGS`, its test and BAC-26 `requirement.md` R-18 (was 0).
- **Titles and descriptions only, no page text:** `ContentItem.text` is now `description` (max 5000 characters, optional) in `openapi.yaml`, the data schema, class diagram v3 and `extension/lib/types.ts`. `PAGE_TEXT` removed from `textOrigin`. PRD (data-minimization requirement, edge cases, ToS section) and the NFR document say "description" instead of "extracted text". `ContentChunk.text` stays: it is the encrypted chunk of the title or description.
- `OVERVIEW.md`: removed the titles-only to-do.
- Not changed: the FR document, PRD continuation paragraph and spreadsheet don't state the 5-second default as a number; the spreadsheet row already says "5-second continuation checkpoint". ToS Feasibility.odt already says titles and metadata only.
- Word files edited (PRD, NFR): only the sentences above.

**Backup:** Git history.

## 2026-10-31 — BAC-7: draft spec for engagement thresholds

**Who:** Habib (drafted with Claude Code); Samuel to review.

**Why:** BAC-8 (YouTube) and BAC-9 (web page) detection proofs of concept need concrete "meaningful consumption" values to build and test against.

**What changed:** New `docs/specs/BAC-7-engagement-thresholds/` (requirement, plan, validation, changelog). Video: watch ratio 0.1 and the 5 s checkpoint as a gate. Web page: 30 s active dwell and 25% scroll depth, with a 30 s idle cutoff. These web values and the 0.1 ratio are marked *proposed*, since the literature gives no numbers for them. No schema or API change.

**Backup:** Git history.

## 2026-10-30 — API spec: "clear all data" and default excluded sites (NFR-8)

**Who:** Edited by Claude Code at Habib's request.

**Why:** Checking the API spec against the NFRs found two gaps in NFR-8 as the PRD states it: "clear all data" had no endpoint (only deleting items, a date range or the whole account), and the "default exclusion list for sensitive sites" was mentioned but never defined.

**What changed:**
- `docs/design/api/openapi.yaml`:
  - `POST /v1/items/delete` takes a third form, `{ "all": true }`: deletes every item, topic and summary but keeps the account, settings and consent history.
  - `excludedSites` has a **proposed** default list (email, Danish banks and payments, MitID / borger.dk / e-boks / mit.dk / skat.dk / sundhed.dk, Google account and password-manager pages), filled in by the server when it creates a user.
  - New rule *Pages never captured*: pages whose first path segment is `admin`, `wp-admin`, `login`, `signin`, `account`, `checkout` or `settings` are never captured on any site (also **proposed**). Rejected uploads report `SITE_EXCLUDED`.
- `TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`: `PrivacyService.deleteItems(userId, ids or dateRange)` → `deleteItems(userId, ids, dateRange or all)`.
- `TopicTrail_CRC_Cards_WebApp.drawio` (PrivacyService) and `TopicTrail Class Diagram explainer.html`: the same, in words.

**Backup:** Git history (previous commit).

## 2026-10-30 — AGENTS.md: task owners come from Linear

**Who:** Edited by Claude Code at Habib's request.

**Why:** `AGENTS.md` said Habib works on the extension and dashboard and Samuel on the server (including the API and encryption). The sprint's Linear assignments no longer follow that split (e.g. BAC-29 encryption and BAC-33 sync endpoints are Habib's, BAC-27 dashboard skeleton is Samuel's), so coding agents were naming the wrong owner.

**What changed:**
- `AGENTS.md`, *Working together*: the fixed split is replaced by "who owns a task is its Linear assignee", with a pointer to Linear. The Agile report path now points to `docs/agile-reports/`.

## 2026-10-30 — NFR-6 and ToS Feasibility: per-user KMS keys instead of `user_keys`

**Who:** Edited by Claude Code at Habib's request.

**Why:** Two documents still described the earlier design, where wrapped user keys were kept in a separate `user_keys` store outside the database backups. The current design (data schema, PRD, tech stack decision) gives each user their own Cloud KMS key, which wraps their data key.

**What changed:**
- `docs/requirements/Non_functional_requirements_TopicTrail.docx`, NFR-6: "encrypted with a per-user key kept in a separate user_keys store outside main database backups" → "encrypted with a per-user data key, which is wrapped by that user's own key in Google Cloud KMS" (the PRD's wording).
- `docs/requirements/ToS Feasibility.odt`, *Minimization and defaults*: the `user_keys` database replaced by the per-user Cloud KMS key, and how deleting the account makes old backups unreadable (crypto-shredding).
- Checked and already correct: the PRD, the FR/NFR spreadsheet, and the Tech Stack Options document (which mentions a separate key store only as the option not chosen).

**Backup:** Git history (previous commit).

## 2026-10-30 — API spec (BAC-16)

**Who:** Written by Claude Code at Habib's request.

**Why:** BAC-16 (sprint task 2) is written first because the sync endpoints (BAC-33) and the extension's upload (BAC-32) both build on it. One agreed contract lets the extension, the dashboard and the server be built in parallel.

**What changed:**
- New `docs/design/api/openapi.yaml` (OpenAPI 3.1). Endpoints under `/v1`, each mapped to a method in the v3 class diagram: `GET /me`, `DELETE /account`, `POST /sync/items`, `GET`/`PATCH /settings`, `GET`/`POST`/`DELETE /consent`, `GET /items` (list and search, with `mode` = keyword / semantic / hybrid for FR-5), `GET`/`DELETE /items/{id}`, `POST /items/delete` (by IDs or date range), `GET /export`, `GET /topics`, and the summary endpoints (marked as a later sprint).
- Rules written into the spec: Firebase login token on every request, `userId` only from the token, another user's IDs answered with `404`; upload is idempotent per `clientItemId`, checked in one transaction and confirmed after commit; per-item rejections (`STALE_GENERATION`, `CONTENT_TYPE_NOT_ALLOWED`, `SITE_EXCLUDED`) versus whole-request failures (`CONSENT_REQUIRED`, `TRACKING_PAUSED`); re-capturing the same URL merges into the existing item; errors as RFC 9457 problem details with a fixed list of codes.
- Decisions not stated in the design before: URL normalization keeps YouTube's `v` parameter (stripping every query string, as the PRD says, would make YouTube URLs useless); revoking consent also pauses tracking; the export leaves out embeddings; the extension refreshes settings often, because items captured between a deletion and the next refresh are rejected as stale.
- CI: new `api-spec` job lints the spec with Redocly (rules in the new top-level `redocly.yaml`).
- `OVERVIEW.md` and `server/README.md` point to the spec.

## 2026-10-30 — Starter projects and CI

**Who:** Done by Claude Code at Habib's request (BAC-25, CI part).

**Why:** BAC-25 asks for a CI check (lint + tests) on pull requests. A CI check needs code to run on, so each code folder now has a minimal starter project with its linter and one test. From the first real pull request on, every change is checked automatically.

**What changed:**
- `extension/`: WXT + React + TypeScript starter (popup with a heading, empty background script). ESLint, TypeScript type check, Vitest with one popup test. The template's demo content script (on google.com) and logos were removed.
- `dashboard/`: Vite + React + TypeScript starter (one page with a heading). The Vite template's oxlint was replaced with the same ESLint setup as the extension, and TypeScript is pinned to 5.9, because typescript-eslint doesn't support TypeScript 7 yet. Vitest with one page test.
- `server/`: FastAPI starter with `GET /health`. Ruff (lint + format check) and pytest with one test. Dependencies in `pyproject.toml`.
- `.github/workflows/ci.yml`: three jobs (extension, dashboard, server) on every pull request and push to `main`.
- READMEs of the three folders list the commands. `OVERVIEW.md` and `AGENTS.md` mention CI.

## 2026-10-30 — Repository reorganised for coding

**Who:** Done by Claude Code at Habib's request.

**Why:** Implementation is starting. The documents were spread over the top level and two long folder names with spaces, and there was nowhere for code to go. Now everything is grouped by purpose, and the old design is moved out of the way.

**What changed:** (files moved only; no document content changed, and file names are the same)
- All documents moved under `docs/`:
  - `docs/project/`: project proposal, research themes 1/3/5.
  - `docs/requirements/`: PRD, FR, NFR, user stories, FR/NFR spreadsheet, ToS Feasibility (all from the top level).
  - `docs/design/`: the four current `.drawio` files (in `diagrams/`), the class diagram explainer, the Tech Stack Options document and its PDF export (from `New - Web app + server storage/`).
  - `docs/proposals/bac14-v2-samuel-2026-10-29/`: was `New - Web app + server storage/Proposals/BAC14_V2 (Samuel, 2026-10-29)/`. Its contents are unchanged except one path in `REVIEW.md`, so `SHA256.json` still matches.
  - `docs/agile-reports/`: cycle 3 PDF, cycle 4 .docx, and the cycle 4 PDF export (newly added).
  - `docs/report/`: the LaTeX report template (newly added; was `Bachelor_Project_Report___Latex_Template/`).
  - `docs/archive/electron-design/`: everything from `Old - Electron app + local storage/` (its `Documents/Before 2026-10-28 edit/` is now `documents/before-2026-10-28-edit/`), plus `TopicTrail_Data_Schema_BAC-14.png`.
  - `docs/archive/earlier-drafts/`: the two `Earlier drafts/` folders, as `diagrams/` and `documents/`.
- New empty code folders `extension/`, `dashboard/` and `server/`, each with a README naming its stack. New top-level `README.md`.
- `OVERVIEW.md` and `AGENTS.md` updated to the new paths; `AGENTS.md` has a new *Repository layout* section. Older entries below still use the old paths.

**Backup:** Git history (previous commit).

## 2026-10-29 — Tech stack: why not C# or C

**Who:** Edited by Claude Code at Habib's request.

**Why:** The tech stack decision explained why Rust wasn't chosen, but not C# (only a row in the backend table) or C (never discussed). The reasons should be written down in case the supervisor asks.

**What changed:**
- `New - Web app + server storage/Documents/TopicTrail Tech Stack Options.docx`: two new entries under *Options considered and not chosen*, after Rust. **C# (ASP.NET Core):** small ML ecosystem, so Python would still be needed (two backends for two people); its Azure fit only matters for Stack C, which NFR-6 rules out; no .NET background in the team. **C:** no mainstream web API or ML tooling, and manual memory management is risky in a server that parses untrusted web content.

**Backup:** Git history (previous commit).

## 2026-10-29 — Changes now go through branches and pull requests

**Who:** Edited by Claude Code at Habib's request.

**Why:** So each of us sees and checks the other's changes before they reach `main`, and nobody overwrites the shared version by accident.

**What changed:** `AGENTS.md` → *Working together*: never push to `main`. Pull `main`, work on a branch named after who and what (e.g. `samuel/encryption-module`), push the branch, open a pull request, and let the other person read it before merging. The changelog entry goes in the same pull request. The first two commits went directly to `main`, before this rule existed.

## 2026-10-29 — Ideas from Samuel's BAC-14 V2 adopted; V2 kept as a proposal

**Who:** Edited by Claude Code at Habib's request, based on Samuel's BAC-14 V2 delivery.

**Why:** Samuel delivered a schema revision (BAC-14 V2) that assumed Supabase and plain-text storage, because the tech stack decision wasn't recorded yet when he checked. Those parts conflict with the decision and with NFR-6, but several of his ideas close real gaps in the current design.

**What changed:**
- `TopicTrail_Data_Schema_WebApp.drawio`:
  - `user_settings`: new `archiveGeneration` (raised on every deletion and on consent revocation); `trackingPaused` now defaults to **true**.
  - `consent_records`: at most one active consent per user.
  - `content_items`, `topics` and `summaries` get `UNIQUE (userId, id)`. Engagement events, chunks, topic memberships and summary sources point to their parents through `(userId, id)` pairs, so the database refuses links between accounts. Topic memberships and summary sources now carry `userId`.
  - *Keys & rules* note: upload rules (user from the login token; consent, settings and generation checked in one transaction; confirmation only after commit; retries never duplicate). *Deleting data* note: the date-range definition and how `archiveGeneration` rejects stale queued uploads.
- `TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`: `UserSettings.archiveGeneration`. The login note now says `userId` is always taken from the token.
- `TopicTrail_CRC_Cards_WebApp.drawio`: SyncService, PrivacyService and UserSettings cards updated to match.
- NFR-8 in the PRD, the NFR document and the FR/NFR spreadsheet now define clearing a date range: items whose capture time falls in [from, to), not all activity in that period. The PRD's deletion edge case mentions `archiveGeneration`.
- Samuel's delivery moved, unchanged, to `New - Web app + server storage/Proposals/BAC14_V2 (Samuel, 2026-10-29)/`, after checking it against his own `SHA256.json`. New `REVIEW.md` there lists what was adopted and what wasn't, and why. The duplicate zip had already been removed.
- `OVERVIEW.md`: new `Proposals/` folder; new to-do on titles only vs. page text. `AGENTS.md`: proposals go in `Proposals/` or a pull request.

**Backups:** `…_before-samuel-merge` copies of the data schema, class diagram and CRC cards are in `Diagrams/Earlier drafts/`; those of the PRD, the NFR document and the FR/NFR spreadsheet are in `Documents/Earlier drafts/`.

## 2026-10-29 — Project folder put under Git and shared on GitHub

**Who:** Set up by Claude Code at Habib's request.

**Why:** So Habib and Samuel work on one shared copy, instead of sending files back and forth, and so both of their coding agents can see the same history and rules.

**What changed:**
- The folder is now its own Git repository, pushed to a private GitHub repository.
- `AGENTS.md` (with `CLAUDE.md` pointing to it): what to read first, the decided stack, the documentation rules (changelog, class diagram vs. schema, keeping documents consistent) and how to handle Word files, which can't be merged.
- `.gitignore` leaves out installers (`WisprFlowInstaller.exe`) and Office lock and temp files (`~$…`, `~WRL….tmp`). `.gitattributes` marks Office files, PDFs and images as binary.

## 2026-10-29 — Tech stack decided: B, Google Cloud serverless + Python

**Who:** Edited by Claude Code at Habib's request.

**Why:** The tech stack decision was a planned Phase 2 task. These facts decided it:
- NFR-6 requires self-hosted models.
- Evaluation and clustering use Python tools.
- The budget is about €0 (free credits), and the team prefers managed services.
- User testing has 10 to 30 people.

Rust and Supabase were also considered. The document records why they weren't chosen.

**What changed:**
- `TopicTrail Tech Stack Options.docx`:
  - New **Decision** section before *Sources*: a stack table (choice and reason per part), why B, options not chosen (Rust, Supabase alone or as a hybrid, the other stacks), a table of accepted drawbacks with mitigations, and a short plan.
  - The update note, the Encryption requirement and the Layer 6 key note now describe per-user KMS keys.
- `TopicTrail_Data_Schema_WebApp.drawio`:
  - **Removed `user_keys`.** On Google Cloud it would need its own Cloud SQL instance (backup retention is set per instance). Each user gets their own Cloud KMS key instead: about $2 a month for 30 users, and simpler to explain.
  - `users` has `wrappedDataKey` back, plus `kmsKeyName`.
  - Deleting an account destroys the user's KMS key, so the wrapped key in old backups can never be unwrapped. The *Deleting data* and *Changed from BAC-14* notes were updated to match.
- `Product Requirements Document (PRD).docx`:
  - The four `user_keys` mentions now describe per-user Cloud KMS keys: NFR-6, the privacy success metric, *Considerations* 1 and GDPR *Minimization and defaults*.
  - *Open design questions* now records the decisions: BERTopic with a k-means baseline for clustering, and Firebase Authentication as the OAuth 2.0 provider.

**Backups:**
- `New - Web app + server storage/Documents/Earlier drafts/TopicTrail Tech Stack Options_before-decision.docx`
- `New - Web app + server storage/Documents/Earlier drafts/Product Requirements Document (PRD)_before-decision.docx`
- `New - Web app + server storage/Diagrams/Earlier drafts/TopicTrail_Data_Schema_WebApp_before-kms-keys.drawio`

## 2026-10-29 — PRD, FR, NFR, and ToS documents cleaned up and aligned with the web-app + server design

**Who:** Edited at Habib's request.

**Why:** The PRD still had its old *Considerations* section describing the Electron + `chrome.storage.local` + native-messaging idea, an outdated `FR-J` disclaimer before the two-step encrypted search was chosen, a typo in `FR-B` ("video A" vs. "video B"), unfinished template placeholders in *Goals & Success Metrics* and *UX & Design Considerations*, and leftover draft review highlights. `Functional_requirements_TopicTrail.docx`, `Non_functional_requirements_TopicTrail.docx`, and `ToS Feasibility.odt` were also updated so their wording stays identical to the PRD.

**What changed** in `Product Requirements Document (PRD).docx`:
- **Considerations:** replaced the old `Local web storage` / Electron section with three current subsections: (1) *Web app + server architecture (superseding the earlier Electron + local-storage draft)*, including the rationale for why the Electron design was superseded; (2) *Background chunking, encrypted two-step search, and on-demand summarization*; and (3) *Transcripts and captions*.
- **FR-B:** fixed the calculation typo (`0.3.3333…` → `0.3333`) and corrected the ranking conclusion so Video B ranks above Video A.
- **FR-J:** updated semantic matching to describe `ContentChunk` splitting and the two-step encrypted search (`embeddingBin` Hamming scan for top 50 + cosine similarity re-ranking), removing the old green-highlighted disclaimer.
- **NFR-6 & GDPR → Minimization and defaults:** updated to mention the separate `user_keys` store outside main database backups for crypto-shredding on account deletion.
- **Goals & Success Metrics** and **UX & Design Considerations:** removed `(Not Done)` and replaced the bracketed template placeholders with the project's actual evaluation metrics (MRR/Hit@k, nDCG@10/Recall@k, V-measure/BCubed, RAGAS, privacy guardrail) and the extension + `WebApp` UX flows, screens, and edge cases.
- **Formatting:** removed all leftover draft review highlights (`yellow`, `red`, `green`) and blank spacer paragraphs.

**What changed** in the companion requirement files:
- `Functional_requirements_TopicTrail.docx`: updated `FR-1` (matches `FR-B`) and `FR-5` (matches `FR-J`, removing the outdated PRD disclaimer and adding the two-step encrypted search description).
- `Non_functional_requirements_TopicTrail.docx`: updated `NFR-6` to mention the separate `user_keys` store outside main database backups.
- `ToS Feasibility.odt`: updated *Minimization and defaults* to mention the separate `user_keys` store for crypto-shredding on account deletion.

**Backups** in `New - Web app + server storage/Documents/Earlier drafts/`:
- `Product Requirements Document (PRD)_before-2026-10-29.docx`
- `Functional_requirements_TopicTrail_before-2026-10-29.docx`
- `Non_functional_requirements_TopicTrail_before-2026-10-29.docx`
- `ToS Feasibility_before-2026-10-29.odt`

## 2026-10-29 — Tech Stack Options aligned with the schema; wrapped keys moved out of backups

**Who:** Edited by Claude Code at Habib's request.

**Why:** `TopicTrail Tech Stack Options.docx` was written on 2026-10-14, before the data schema and v3 class diagram. Some of its rows no longer matched the design (search method, login, sync endpoints), and it had no section on topic grouping. A review also found that the schema kept `wrappedDataKey` on the `users` table. That table is in every database backup, so deleting an account did not make old backups unreadable. The tech stack document itself warns against this.

**What changed** in `TopicTrail_Data_Schema_WebApp.drawio`:
- New table **user_keys** (userId, wrappedDataKey, kmsKeyId, createdAt) in a separate key database whose backups are kept for 7 days. `wrappedDataKey` was removed from `users`. The two are joined by a dashed line, because a foreign key can't cross databases.
- *Deleting data* note: deleting an account now deletes the `user_keys` row. Within 7 days no copy of the key is left, so old main-database backups can't be read. *Changed from BAC-14* note lists `user_keys`.
- The class diagram is unchanged: this is a storage detail (rule from the entry below).

**What changed** in `TopicTrail Tech Stack Options.docx`:
- Byline says "updated Oct 29, 2026", and an *Update* paragraph under the intro lists the changes.
- *What the stack must support*:
  - Backend API now lists the class diagram's endpoints. The cursor pull and deletion markers were removed, because the extension only uploads.
  - Authentication: OAuth sign-in with no stored passwords.
  - Encryption: keys outside backups, plus `urlHash`.
  - Search: the chosen two-step method.
  - Summaries cite their sources.
  - New *Topic grouping* row.
  - Background jobs now list chunking, regrouping topics and rebuilding stale topics and summaries.
- Layer 5:
  - The semantic search heading now says the choice is made.
  - The memory estimate is per chunk.
  - New row *Binary quantization + re-ranking (chosen)* and a note pointing to `embeddingBin`.
- Layer 6: the crypto-shredding note says the schema now uses a separate `user_keys` store.
- Layer 7: the job list was updated.
- Layer 8:
  - The title now includes topic grouping.
  - New *NFR-6 check* paragraph: Bedrock, Vertex, Azure AI Foundry and Modal/RunPod conflict with NFR-6 as written.
  - The embedding note says to test recall after binary quantization and to fix the vector size.
  - New *Topic grouping (clustering)* table: HDBSCAN, BERTopic, k-means/agglomerative, incremental assignment.
- *Complete stack options*: the intro mentions the two-step search, and the summary options that conflict with NFR-6 are marked.

**Moved:** the document from the top level to `New - Web app + server storage/Documents/` (the move that was blocked on 2026-10-28).

**Backups:**
- `New - Web app + server storage/Documents/Earlier drafts/TopicTrail Tech Stack Options_before-2026-10-29.docx`
- `New - Web app + server storage/Diagrams/Earlier drafts/TopicTrail_Data_Schema_WebApp_before-2026-10-29.drawio`

## 2026-10-29 — Class diagram explainer updated to match v3

**Who:** Edited by Claude Code at Habib's request.

**Why:** `TopicTrail Class Diagram explainer.html` was written on 2026-10-28, before the class diagram gained ContentChunk and ConsentRecord. It still put consent on User and the embedding on ContentItem.

**What changed** in `New - Web app + server storage/TopicTrail Class Diagram explainer.html`:
- Overview map: the stored-data row now shows all 7 classes (ConsentRecord and ContentChunk added).
- Story steps 4 and 5: SyncService stores consent as a ConsentRecord; background jobs split items into chunks and embed each chunk.
- Class list: User no longer holds consent; added ConsentRecord and ContentChunk; ContentItem and Summary attributes match v3 (`text?`, SourceLink).
- Data-model figure and its cards: added User ◆ ConsentRecord (1 : *) and ContentItem ◆ ContentChunk (1 : *).
- Likely questions: added "Why split items into chunks?" and "Why is consent its own class?".

## 2026-10-29 — Class diagram and CRC cards aligned with the data schema

**Who:** Edited by Claude Code at Habib's request.

**Why:** The data schema made design decisions that the v3 class diagram didn't show yet. **Rule from now on:** the class diagram decides which concepts exist, and the schema decides how they're stored. A schema change that adds a new concept also goes into the class diagram. A storage-only detail (for example `embeddingBin`, `urlHash`, `clientItemId`, `wrappedDataKey`, `isStale`) stays in the schema only.

**What changed** in `TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`:
- New class **ContentChunk** (id, position, text, embedding), with ContentItem ◆ ContentChunk 1 : *. `embedding` was removed from ContentItem.
- New class **ConsentRecord** (consentVersion, allowedTypes, givenAt, revokedAt?), with User ◆ ConsentRecord 1 : *. `consentVersion` and `consentGivenAt` were removed from User. The SyncService "records consent" line now goes to ConsentRecord.
- `ContentItem.text` → `text?` (optional, since some sources may only be stored by title).
- `Summary.sources: URL[]` → `sources: SourceLink[]` (an item plus an optional video timestamp, FR-Q).
- The encryption note was moved next to ContentChunk and now also explains SourceLink and `?`. The background-work note mentions chunking.

**CRC cards** (`TopicTrail_CRC_Cards_WebApp.drawio`): added ContentChunk and ConsentRecord (18 cards now), and updated User, ContentItem, Summary, SyncService and SearchService to match.

**Backup:** the previous v3 is at `Diagrams/Earlier drafts/TopicTrail_ClassDiagram_Simplified_WebApp_v3_before-2026-10-29.drawio`.

## 2026-10-29 — Binary-quantized embeddings for encrypted search

**Who:** Edited by Claude Code at Habib's request.

**Why:** Encrypted embeddings can't be indexed by PostgreSQL, so every search has to decrypt and scan a user's whole archive. The other option, unencrypted pgvector columns, would leak what the content is about. A binary (1-bit) copy of each embedding is 32× smaller and fast to compare. Scanning it is cheap enough that no index is needed, so everything can stay encrypted.

**What changed** in `New - Web app + server storage/Diagrams/TopicTrail_Data_Schema_WebApp.drawio`:
- `content_chunks`: added `embeddingBin?: bytea 🔒` (1 bit per dimension, encrypted like `embedding`).
- The *Search with encrypted data* note now describes the two-step search: a Hamming scan over the decrypted binary vectors (top 50), then exact cosine re-ranking with the full embeddings of those 50. The note also says encryption protects stored data and backups, not the running server. It replaces the old "trade-off to decide" line.

## 2026-10-28 — Data schema redone for the web-app design

**Who:** Created by Claude Code at Habib's request.

**Why:** `TopicTrail_Data_Schema_BAC-14.png` describes the old Electron design (single local JSON archive, no users). The current design is a web app with a PostgreSQL server, so the schema has to match it.

**What happened:** Added `New - Web app + server storage/Diagrams/TopicTrail_Data_Schema_WebApp.drawio`. It has 11 tables with crow's-foot relationships, plus notes on keys, deletion and encrypted search.
- New tables: `users`, `user_settings`, `consent_records`, `summaries`, `summary_sources`.
- Kept from BAC-14 and extended: `content_items`, `engagement_events`, `content_chunks`, `topic_memberships`. `TopicCluster` is renamed `topics`.
- Added `userId` to every table for per-user separation; `urlHash` and `clientItemId` to prevent duplicates; encrypted columns marked 🔒; `isStale` and version fields for derived data; fixed lists for `metric` and `textOrigin`.
- `TopicTrail_Data_Schema_BAC-14.png` was left unchanged.

**Note:** Files stay where Habib placed them. The documents are at the top level, not in `New - Web app + server storage/Documents/`.

## 2026-10-28 — CRC cards for the web-app design

**Who:** Created by Claude Code at Habib's request.

**Why:** The old CRC cards (`Old - Electron app + local storage/Diagrams/TopicTrail_CRC_Cards.drawio`) describe the Electron design (RelayHost, SocketBridge, ElectronApp). The web-app class diagram had no matching CRC cards.

**What happened:** Added `New - Web app + server storage/Diagrams/TopicTrail_CRC_Cards_WebApp.drawio`, with 16 cards (one per class in `TopicTrail_ClassDiagram_Simplified_WebApp_v3`), grouped and coloured the same way as the class diagram (extension, web app, services, stored data). Each card's responsibilities come from the class's attributes and methods; its collaborators come from the lines connected to it in the class diagram. It uses the same card layout as the old CRC file.

## 2026-10-28 — Files split into Old (Electron + local) and New (Web app + server)

**Who:** Organized by Claude Code at Habib's request.

**Why:** Diagrams and documents from both architectures were mixed in one folder, so it was hard to tell which ones describe the current design.

**What happened:**
- Created `Old - Electron app + local storage/` (Diagrams, Documents) and `New - Web app + server storage/` (Diagrams, Diagrams/Earlier drafts, Documents).
- Files were sorted by content. Anything mentioning Electron, native messaging or `chrome.storage.local` went to Old; WebApp / server / PostgreSQL went to New.
- The backup folder `_backup_2026-10-28/` (from the entry below) was moved to `Old - Electron app + local storage/Documents/Before 2026-10-28 edit/`.
- Files that apply to both designs (proposal, Agile report, functional requirements, user stories, research themes) stay at the top level.
- Added `OVERVIEW.md`, a side-by-side comparison of the two designs and a guide to the folders.
- Files were moved only. No file contents changed.

**Not moved:** `TopicTrail Tech Stack Options.docx` (it was open in another program, so Windows refused the move). It belongs in `New - Web app + server storage/Documents/`.

## 2026-10-28 16:09 — Storage requirement aligned with the server-based design

**Who:** Edited by Claude Code at Habib's request.

**Why:**
The class diagram (`TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio`) and `TopicTrail Tech Stack Options.docx` describe a **server design**: a PostgreSQL database, server-side embeddings and summaries, per-user encryption and self-hosted AI models.
The requirement documents still said storage was **local-first** and that "the user's data doesn't need to go out of their device." That contradicts the diagram, and an examiner would likely point it out. The requirements were therefore updated to describe the design as it now stands.

**What changed:**

| File | Section | Before (summary) | After (summary) |
|---|---|---|---|
| `Product Requirements Document (PRD).docx` | NFR-6 | Local-first storage in `chrome.storage.local`; data never leaves the device | Data minimization (only URL, title, text, type, timestamps, engagement score) + synced over HTTPS to the server, encrypted per user, self-hosted models, full user controls (pause, exclude, delete, export, delete account) |
| `Product Requirements Document (PRD).docx` | Legal → GDPR → *Minimization and defaults* | "Art. 5(1)(c) and Art. 25 support local-first" | Explains how minimization and privacy by default are met with server storage: opt-in, minimal capture, per-user encryption, self-hosted models |
| `Product Requirements Document (PRD).docx` | Legal → GDPR → *Controller role* | "If data stays on-device, controller exposure is limited" | The project team is the data controller, the hosting provider is a processor (DPA needed), and an EU region is used to avoid international transfers |
| `Product Requirements Document (PRD).docx` | Legal → GDPR → *DPIA* (the university note) | "Check whether the university requires ethics approval" | A DPIA would likely be required for production. Before any user testing, confirm with the supervisor / university ethics board, because participants' data will be stored on our server |
| `Non_functional_requirements_TopicTrail.docx` | NFR-6 | Local-first (CSV/JSON), data stays on the device | Same new NFR-6 wording as the PRD |
| `TopicTrail_FR_NFR_Requirements.xlsx` | NFR-6 row | "favor local-first storage/processing" | Stored on the TopicTrail server, encrypted per user, processed only by self-hosted models |
| `ToS Feasibility.odt` | GDPR → *Minimization and defaults*, *Controller role* | Same local-first / on-device wording as the PRD | Same new wording as the PRD |

Formatting note: in the PRD's NFR-6, the old red and yellow review highlights were removed because the text they marked was replaced.

**Not changed (on purpose):**
- `PRD (Reviewed).pdf` and `ToS Feasibility.pdf`: snapshots / exports. Re-export them from the edited files when you're ready.
- PRD → *Considerations*: the old Electron + `chrome.storage.local` + native-messaging idea is still there. It's a historical note, but it no longer matches the design. Decide whether to delete it or mark it "superseded".

**Backups:** the originals were saved in `_backup_2026-10-28/`, now at `Old - Electron app + local storage/Documents/Before 2026-10-28 edit/` (see the entry above).
