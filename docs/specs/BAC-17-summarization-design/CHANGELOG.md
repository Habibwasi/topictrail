# BAC-17 – Summarization design: change log

Newest entries at the top.

## 2026-11-24 — Spec first written

**Who:** Samuel.

**Why:** BAC-58 (summarizer job) needs the prompt design and the evaluation settled before code, and BAC-17 asks for both: FR-N to FR-R for the prompt, and a two-track evaluation (summary quality now with RAGAS and human spot checks, learning outcomes later in BAC-18).

**What changed:** New `requirement.md` with R-1 to R-23, six points the request missed, seven proposed decisions and eleven open questions. New `plan.md` with the server layout for BAC-58, the job steps, the draft prompt template (`PROMPT_VERSION` 1), the model, storage and API output shapes and the expand flow. New `validation.md` with deterministic tests per requirement, the offline evaluation set, track 1 metrics with proposed thresholds, the human spot-check protocol and the handover of track 2 to BAC-18. `openapi.yaml`, the class diagram and the schema are unchanged; where they don't fit the design, it is listed as an open question.

**Backup:** Git history.
