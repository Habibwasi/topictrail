# BAC-17 – Summarization design: change log

Newest entries at the top.

## 2026-12-06 — Handover to BAC-18 ticked

**Who:** Habib.

**Why:** BAC-18 (PR #137) records the summary evaluation's Track 2 as future work in `docs/testing/evaluation-design.md` §5.

**What changed:** `validation.md`: the BAC-18 handover item is ticked, with a pointer to that section.

**Backup:** Git history.

## 2026-11-27 — Review fixes by Habib (PR #80)

**Who:** Habib.

**Why:** Review of PR #80. R-8's limits contradicted each other: with 7 or 8 segment calls (allowed by R-4) `max_sections` was 1 while a multi-source call needed at least 2, so no output could pass R-12. R-14a deleted only summaries that cite a deleted item, but every member item is in the prompt (R-1) and can shape the text, so an uncited deleted item could leave derived text behind (NFR-8, §1).

**What changed:**
- `requirement.md` R-8: `max_sections` = min(6, max(1, ⌊12 ÷ k⌋)); `min_sections` is 1 when `max_sections` is 1.
- `requirement.md` R-14a and Decision 7: a summary's inputs must be current members of its topic; deleting any member item deletes the topic's summary, cited or not, and a regrouping that removes a member does the same. Open question 12 follows.
- `requirement.md` R-6: the order of the two escaping steps is stated (special tokens removed first). §2: the region agreement is recorded in `REVIEW.md` and `BAC-46-findings.md` (#79 merged).
- `plan.md` (§1, §2 step 4 and the deletion line) and `validation.md` (R-8 and R-14a rows) follow.

**Backup:** Git history.

## 2026-11-24 — Review fixes (PR #80)

**Who:** Samuel; Habib reviews in the pull request.

**Why:** A review of PR #80 found 22 points: privacy and injection gaps, requirements that didn't match the plan or tests, RAGAS metrics without definitions, and citations with no reference list. The region and no-DPA points were agreed in the PR #72 review on 2026-11-24.

**What changed:**
- `requirement.md`:
  - **Input and segmentation:** input is whole items from `content_items`, not overlapping chunks. Segmentation keeps items whole, adds the split rule and the handling of unembedded items, and stores `omittedItemCount` (R-1, R-3, R-4).
  - **Prompt-injection hardening:** the topic name moves to a `<topic>` block in the user message. The system message holds only server-chosen values (R-5, R-6). The link check now covers obfuscated forms, markdown links and bare domains (R-12).
  - **Privacy:** new R-14a deletes a summary when an item it cites is deleted (NFR-8). R-18 is now off by default with an empty allow-list, and refuses requests before queuing. R-16 is limited to what our code controls. Hugging Face's 30-day logs are named as a limitation (R-15).
  - **Prompt and output rules:** section limits per call with a cap of 12 per summary (R-8). Timestamps only on `VIDEO` items at a line start (R-10). The overview call has its own checks (R-12).
  - **Decisions:** the judge is a different model from the summarizer (Decision 6). New Decision 7 (deleting a cited item deletes the summary).
  - **Open questions:** 4 now says all numbers are starting points. New 12 (deletion wording in the contract) and 13 (refusal code). 10 is settled.
  - **Rest:** the §2 region row cites the #72 review. New §8 lists the references as given in Linear, to verify against the report's bibliography.
- `plan.md`: job steps, the prompt template (`<topic>` block, server-set section limits and language) and the stored JSON follow the new requirements; deletion handled in `derived.py`.
- `validation.md`:
  - **Tests:** test rows for every requirement, including R-5, R-11, R-14a, R-15, R-17, R-18 (default off) and R-20 (fixture guard). Manual checks for R-16 and R-19.
  - **Injection set:** injection cases have substring canaries.
  - **RAGAS:** question, contexts, answer and reference are defined. The sanity check, the embedding wrapper and the no-fallback and no-tracking rules are added.
  - **Baseline and spot checks:** the first run is a baseline without pass or fail. Key-point coverage now comes from human ratings only. The spot check covers every topic of a run.

**Backup:** Git history.

## 2026-11-24 — Spec first written

**Who:** Samuel.

**Why:** BAC-58 (summarizer job) needs the prompt design and the evaluation settled before code, and BAC-17 asks for both: FR-N to FR-R for the prompt, and a two-track evaluation (summary quality now with RAGAS and human spot checks, learning outcomes later in BAC-18).

**What changed:** New `requirement.md` with R-1 to R-23, six points the request missed, seven proposed decisions and eleven open questions. New `plan.md` with the server layout for BAC-58, the job steps, the draft prompt template (`PROMPT_VERSION` 1), the model, storage and API output shapes and the expand flow. New `validation.md` with deterministic tests per requirement, the offline evaluation set, track 1 metrics with proposed thresholds, the human spot-check protocol and the handover of track 2 to BAC-18. `openapi.yaml`, the class diagram and the schema are unchanged; where they don't fit the design, it is listed as an open question.

**Backup:** Git history.
