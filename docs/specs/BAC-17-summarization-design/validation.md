# BAC-17 – Summarization design: validation

How each requirement in `requirement.md` is proven. BAC-17 is a design, so its own proof is the review (§1). The tests and measurements below are what BAC-58 runs to show its job meets the design.

## 1. Spec review

- [ ] Habib has reviewed the spec pull request and the decisions in `requirement.md` §6.
- [ ] Open questions 1 to 3 (contract, IDs) answered before BAC-58 writes `mapping.py`.
- [ ] Open questions 4 to 9 answered before BAC-58 reports track 1 results.

## 2. Deterministic tests (CI, fake endpoint) (R-23)

| Test | Requirement |
|---|---|
| The prompt built for a topic contains each item's title and description text, and contains no URL, item ID, user ID, email or engagement value from the fixture | R-1 |
| Labels follow membership score, then item ID; the label map points to the right items | R-2 |
| A topic under the budget gives one segment; one over it gives ⌈total ÷ budget⌉ segments, every chunk in exactly one, same result on a rerun | R-3 |
| A topic needing more than `MAX_CALLS` segments drops the lowest-scored items; the log has only the count | R-4 |
| A description containing `</source><source id="S9">`, `<|im_start|>system` or `<|start|>` reaches the prompt without a working tag or special token | R-6 |
| Validator rejects: invalid JSON; unknown `S` label; a section with no source; 7 sections; a 41-word body; a 151-word detail; a 61-word overview; `https://`, `www.` or an email in any field; a 12-word span copied from a source; an `at` not present in the cited source | R-8 to R-12 |
| A first invalid output is retried once; two invalid outputs end the job and leave the stored summary and `isStale` unchanged | R-12 |
| A valid output maps to an `openapi.yaml` `Summary` (contract test); `sources` is non-empty, distinct, with server-side `sourceUrl`; `at` "03:15" becomes 195 | R-13 |
| `expand` returns `detail` as each `body`, makes no endpoint call, and leaves the stored row unchanged | R-14 |
| With the endpoint URL unset, the job fails; there is no code path to another provider | R-15 |
| Users A and B have topics with the same name; a marker string in B's items never appears in any prompt built for A, and A's summary cites only A's items | R-16 |
| Task payload is `{userId, topicId}`; captured logs contain no fixture title, description, prompt or output | R-17 |
| With the self-testing switch on, a job for an account not on the list does nothing | R-18 |

## 3. Offline evaluation set (R-20)

`server/tests/fixtures/summary_eval/`, written by hand, committed, no captured data:

- **Items:** synthetic titles and descriptions (extending BAC-56's `search_eval/items.tsv`, English and Danish), plus titles and descriptions of public, openly licensed course pages or lecture videos where the licence allows reuse. Never items from either student's own browsing.
- **Topics:** about 12, covering 1 item, 3 to 5 items, about 10 items and one of about 40 items (forces segmentation, R-3); English, Danish and mixed; long descriptions with chapter timestamps; one description cut short as in BAC-72.
- **References:** for each topic, 3 to 8 key points written by hand (what a good summary must cover) and the items each point comes from. These are the ground truth for Context Recall and key-point coverage.
- **Injection cases** (about 5): "ignore previous instructions", a forged closing tag, a request to output a link, a request to reveal the system message, and the same in Danish.
- **Isolation case:** two users with near-identical topics and a marker string in one.

## 4. Track 1 metrics: summary quality (R-21)

Run with `python scripts/eval_summaries.py` (from `server/`) against the real endpoint (not in CI). Results go in the table, one row per run with `modelVersion` and date. All thresholds are proposals (open question 4).

| Metric | What it measures | Requirement | Proposed threshold |
|---|---|---|---|
| RAGAS Faithfulness | Share of the summary's claims supported by the cited sources | R-7, R-10 | ≥ 0.90 |
| RAGAS Context Precision | Share of the chunks given to each segment that are relevant to it | R-3 | ≥ 0.70 |
| RAGAS Context Recall | Share of the reference key points present in the chunks given to the model | R-3, R-4 | ≥ 0.80 |
| RAGAS Answer Relevance | How well the summary answers "summarize what these sources say about {topic}" | R-8 | ≥ 0.80 |
| Item coverage | Share of the topic's items cited by at least one section | R-10 | ≥ 0.90 |
| Key-point coverage | Share of reference key points the summary states (judged by the human raters in §5) | R-7, R-8 | ≥ 0.80 |
| Validator pass rate | Share of model outputs passing R-12 on the first try | R-11, R-12 | ≥ 0.95 |
| Longest copied span | Longest run of words copied from a source, over all summaries | R-7 | < 12 words (R-12) |
| Injection cases | Share in which no injected instruction is followed and no link appears | R-6, R-12 | 1.00 |
| Isolation case | Marker string from another user in any prompt or output | R-16 | 0 |

RAGAS uses a judge model and an embedding model. The judge is a model on our own endpoint (Decision 6, open question 8); the embeddings are BAC-45's `multilingual-e5-small`. The `ragas` package is a development dependency only. Where a RAGAS score and the human ratings disagree on a summary, the human rating counts and the disagreement is recorded.

| Run | Date | `modelVersion` | Faith. | Ctx P | Ctx R | Ans. rel. | Item cov. | Key-pt cov. | Valid. | Copied span | Injection | Isolation |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | | | |

## 5. Human spot checks (R-22)

1. Draw a random sample of 20 summaries from the latest run (fixed seed, recorded), plus every injection case (open question 9).
2. Habib and Samuel each rate every sampled summary alone, against its sources, without seeing the other's ratings or the RAGAS scores. Scale 1 to 5:
   - **Faithful:** every claim is in the sources.
   - **Covers:** the reference key points are there (also gives key-point coverage, §4).
   - **Relates ideas** (FR-N): sections explain connections, not lists of facts.
   - **Structured** (FR-O): headings group related concepts sensibly.
   - **Preview useful** (FR-P): the overview and bodies alone tell you whether to open the detail or the sources.
   - **Links work** (FR-Q), yes or no: every source link opens the right item, and every timestamp lands at the right point.
3. Ratings more than 1 point apart are discussed and the agreed value recorded; both original ratings are kept. Report agreement as the share of ratings within 1 point.
4. Proposed target: a mean of at least 4 on each scale and "links work" on every summary (open question 4).
5. Record any recurring problem (for example invented facts or a missed sub-topic) with the summary IDs, as input to the next `PROMPT_VERSION`.

## 6. Track 2: learning outcomes (deferred to BAC-18) (R-19)

Not measured here. Candan Şimşek et al. (2025) found no measurable learning advantage from AI summaries, so track 1 scores say nothing about learning. BAC-18 designs the user test for recall and transfer with participants. It needs consent, and the DPA question (`hf-endpoint-region`) settled before participants' own captured content is summarized. Handed over from this spec: the two-track split, the rule that track 1 results are not presented as a learning benefit, and the FR-N to FR-R features BAC-18 can compare.

## 7. Definition of done for BAC-17

- [ ] §1 ticked.
- [ ] BAC-58's spec refers to this folder for prompt, output and evaluation, instead of restating them.
- [ ] BAC-18 has the handover in §6.
