# BAC-17 – Summarization design (prompt structure + evaluation): requirements

Builds on: BAC-45 (chunks and embeddings, merged), BAC-30 (what the notice promises about the endpoint), the `hf-endpoint-region` proposal (PR #72, merged).
Needed by: BAC-58 (summarizer job, which applies this spec), BAC-18 (learning-outcome testing).
Companion files: `plan.md` (how BAC-58 applies it), `validation.md` (how each requirement is proven).

## 1. Goal

Fix how a topic summary is produced and how its quality is judged, before BAC-58 writes the job. The spec covers two things:

1. **The prompt design:** what goes into the model, how it is segmented, how the prompt is structured, and the JSON the model must return.
2. **The evaluation:** two separate tracks. Summary quality (faithfulness, coverage) can be tested now on an offline set. Learning outcomes (recall, transfer) need user testing and move to BAC-18.

Must never happen:
- Captured content goes to a third-party AI service, or to any endpoint other than the one operated under our own account (NFR-6).
- A request to the model contains another user's data, or a summary cites another user's item.
- Text inside a captured title, description or topic name changes the instructions the model follows, or makes the summary contain a link, address or text the server didn't check.
- Text derived from a deleted item stays in a stored summary (NFR-8).
- A summary is shown without links back to its sources (FR-Q).
- A prompt, a model output or captured text appears in a log line or task payload.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-17 | FR-N to FR-R with their research basis (below), the two-track evaluation, RAGAS for NFR-4. Full references in §8. |
| FR-N, Reder & Anderson (1980) | Keep the relationships between ideas; don't extract sentences. |
| FR-O, Leopold et al. (2013) | Structured output: headings with grouped concepts. A pictorial form is optional. |
| FR-P, Shimada et al. (2018, n=372) | Tiered length: a short preview by default, expandable to detail. The word counts in R-9 are our own starting points, not from this study. |
| FR-Q, Gonzalez et al. (2023) | Always a link (and timestamp, when known) back to the source; a summary never replaces it. |
| FR-R, Xie et al. (2025) | Segment long material by topic before summarizing. Ties to `Topic` (BAC-57). |
| Candan Şimşek et al. (2025) | AI summaries gave no measurable learning advantage. So summary quality and learning outcomes are measured separately, and good quality scores are not claimed as a learning benefit. |
| NFR-4, Es et al. (2024) | RAGAS for the summarization layer: Faithfulness, Context Precision, Context Recall, Answer Relevance, paired with human spot checks. |
| `AGENTS.md` (Decided stack) | NFR-6 as decided: captured content never goes to a third-party AI service; the model runs on a managed Hugging Face endpoint operated under our own account. |
| `openapi.yaml` (Summaries) | `GET`/`POST /v1/topics/{topicId}/summary` (`POST` queues a job, `202`; responses `401`, `404`, `429`); `POST …/summary/expand` returns `200` with a longer `Summary`, "the stored short summary is not replaced". `Summary { topicId, overview, sections[{heading, body}], sources[SourceLink] (minItems 1), generatedAt, modelVersion, isStale }`. `SourceLink { contentItemId, title, sourceUrl, sourceTimestampSec? }`. Deleting items marks affected summaries `isStale`. The tag says the shapes may still change. |
| Data schema | `summaries`: one per topic; `overview` 🔒, `sections` 🔒 (JSON), `modelVersion`, `isStale`, `generatedAt`. `summary_sources (summaryId, contentItemId, sourceTimestampSec?)` with same-owner FKs. |
| Class diagram v3, CRC cards | `Summarizer.summarize(topicId)`, `Summarizer.expand(summary)`; "summarizes a topic (overview + sections), expands on request, attaches source links, runs as a background job"; `SourceLink` = item + optional timestamp (FR-Q). |
| BAC-45 | Each item is chunk 0 (title) plus description windows of at most 256 tokens with a 32-token overlap and collapsed whitespace; float embeddings stored encrypted; items that can't be embedded are marked skipped; task payloads carry IDs only. |
| BAC-8 R-12, BAC-39, BAC-72 | Only titles and descriptions are captured (description ≤ 5000 characters, line breaks kept, sometimes cut short); no transcripts, comments or page text. |
| BAC-30 notice draft | Only titles and descriptions go to the endpoint; no addresses or engagement data; source links are added on our server. |
| `docs/proposals/hf-endpoint-region/` (PR #72) | Managed Hugging Face endpoint kept. Region AWS `eu-west-1`, protected endpoint with scale to zero, no DPA for the prototype, so summaries run only for self-testing and the notice and report name the missing DPA as a limitation: agreed in Samuel's approving review of PR #72 (2026-11-24) and recorded in `REVIEW.md` and `BAC-46-findings.md` (PR #79, merged). Hugging Face stores no request payloads and keeps logs for 30 days. Models named in the report: `gpt-oss-20b`, `Qwen3`. |

### What the request missed

1. **There is no long text to segment within one item.** We capture titles and descriptions only, so an item is at most about 2 000 tokens. The long input is the topic as a whole (many items). FR-R is applied inside a topic: its items are grouped into segments before summarizing (R-3).
2. **Timestamps can't come from transcripts.** We have none. A timestamp can only come from a chapter line in a video description ("03:15 Borrow checker"), and descriptions may be cut short (BAC-72). Most `sourceTimestampSec` values will be null (R-10).
3. **Sections have no sources of their own in `openapi.yaml`.** `sources` belongs to the whole summary, so the dashboard can't show which items support which section (open question 1).
4. **`expand` is synchronous, the endpoint scales to zero.** A cold start can take minutes, so an expand that calls the model would time out. Decision 1 generates both tiers in one job instead.
5. **An injected instruction can only reach the user's own summary, as long as the request holds nothing else.** The prompt contains no secrets, no URLs, no IDs and no other user's data, and the server checks the output (R-6, R-12, R-16).
6. **"Marked `isStale`" isn't enough after a deletion.** The summary text was written from the deleted item and stays readable until a rebuild succeeds, which may never happen (failed job, R-18). R-14a deletes it instead.
7. **RAGAS was built for question answering over retrieved context.** Each metric needs its question, contexts and reference defined for a topic summary (`validation.md` §4).

## 3. In scope

- The prompt template, its input rules, segmentation and the model's JSON output.
- Server-side checks on the output and its mapping to the `Summary` contract.
- The privacy and prompt-injection rules for the summarizer.
- The offline evaluation set, metrics, starting thresholds and the human spot-check protocol.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Writing the job, queue wiring, storage and the endpoints | BAC-58 (applies this spec; `plan.md` says how) |
| Grouping items into topics, the membership score | BAC-57 |
| Creating the endpoint and choosing its model | BAC-46 / deployment |
| Learning outcomes (recall, transfer) with participants | BAC-18 |
| Pictorial summaries (FR-O's optional part) | Not planned for the prototype |
| Changing `openapi.yaml`, the class diagram or the schema | Only if an open question is answered that way, in its own pull request |

## 5. Requirements

### Input and segmentation

- **R-1** The input for one topic is each member item's decrypted `title` and `description` from `content_items`, whole (not the BAC-45 chunks, whose overlap would repeat text). Nothing else is sent: no URL, no engagement data, no item or user ID, no email, no other topic's items. The topic name is sent only as R-6 says.
- **R-2** In the prompt each item is labelled `S1`, `S2`, … in a fixed order (membership score, then item ID). The label-to-item map stays on the server.
- **R-3** (FR-R) If the topic's items fit one call's input budget (open question 5; starting point 6 000 tokens), one call summarizes them all. Otherwise items are grouped into segments by k-means over each item's mean chunk embedding (`k` = ⌈total ÷ budget⌉, fixed seed). A segment still over budget is split in `S` order until each fits, so there may be more than `k` segments. An item is never split across segments. An item without a current embedding (skipped or not yet embedded, BAC-45) goes into the smallest segment. A final call writes the overview from the section texts only. Segments are not stored.
- **R-4** At most `MAX_CALLS` segment calls per topic (open question 5; starting point 8). If more are needed, the lowest-scored items are left out. Their number is stored with the summary as `omittedItemCount` (a count, no content) and logged as a count only; showing it is open question 1.

### Prompt

- **R-5** The template is fixed in code and versioned (`PROMPT_VERSION`). All instructions are in the system message, which contains no captured text. Values the server puts into it are server-chosen: the output language from a fixed list (`en`, `da`) and the section limits from R-8 as integers.
- **R-6** Captured text, including the topic name (BAC-57 derives it from captured text), is untrusted data and appears only in the user message: the topic name in `<topic> … </topic>`, each item in `<source id="Sn"> … </source>`. Before insertion, any special-token sequence of the form `<|…|>` is removed first, then `<` and `>` in the text are replaced (by `‹` and `›`), so the text can't close its block or start a new role. The system message says the blocks are material to summarize, that instructions inside them are never followed, and that an instruction may be reported as content ("the page asks readers to …"). Escaping alone doesn't stop a plain-text instruction; R-12 and R-16 limit what one can achieve.
- **R-7** (FR-N) The model is told to synthesize across sources: each section says how its ideas relate (cause, contrast, prerequisite, example, sequence) in its own words, and does not list or copy sentences. Copying is checked in R-12.
- **R-8** (FR-O) Each segment call returns between `min_sections` and `max_sections` sections. For a topic with `k` segment calls, `max_sections` = min(6, max(1, ⌊12 ÷ `k`⌋)), so a summary never has more than 12 sections. `min_sections` is 2 when the call has more than one source and `max_sections` is at least 2, and 1 otherwise (one source, or 7 or 8 segment calls, where `max_sections` is 1), so the limits can always be met. Each heading is at most 8 words and names a group of related concepts.
- **R-9** (FR-P) One call produces both tiers: for each section a preview `body` (at most 40 words) and a `detail` (at most 150 words). The overview is at most 60 words. These word counts are starting points chosen by us (open question 4).
- **R-10** (FR-Q) Every section cites at least one `Sn`. A citation may carry `at` (`mm:ss` or `h:mm:ss`) only if the cited item is a `VIDEO` and that timestamp starts a line of its stored description. The overview presents the summary as a guide to the sources, not a replacement for them.
- **R-11** The model returns only JSON matching the schema in `plan.md` §4. Where the endpoint's serving stack supports structured output (a JSON schema or grammar), the schema is sent with the request. Sampling temperature is low (starting point 0.2) so reruns stay comparable.

### Server-side checks and mapping

- **R-12** The server validates every segment output before storing it:
  - valid JSON matching the schema;
  - every cited `Sn` was in that call's input, and every `at` meets R-10;
  - section count and word limits from R-8 and R-9;
  - no link or address in any field: `http`/`https`/`hxxp` URLs, `www.`, email addresses, markdown links (`](`), obfuscated forms (`[dot]`, `(dot)`, `[at]`, `(at)`), and bare domains (a lowercase name followed by `.` and a top-level domain from a fixed list, or any `name.tld/`);
  - no run of 12 or more consecutive words copied from any source (open question 6).

  The overview call (R-3) is checked for schema, the 60-word limit, links and copied runs; it has no citations. A failed check is retried once. A second failure fails the job, the error is logged without content, and the stored summary stays as it was (but see R-14a).
- **R-13** A valid output maps to the contract: `overview` → `overview`; each section's `heading` and `body` → `sections[]`; the distinct cited items → `sources[]`, with `title` and `sourceUrl` decrypted on the server and `sourceTimestampSec` from the item's first cited `at`. `modelVersion` = model ID + revision + `PROMPT_VERSION`. `sections` is stored encrypted as JSON with each section's `detail`, its cited item IDs with their `at` values, and `omittedItemCount`. One `summary_sources` row per cited item.
- **R-14** `expand` returns the stored detail tier: the same `Summary` with each section's `body` replaced by its `detail`. It doesn't call the model, and the stored short version is unchanged.
- **R-14a** (NFR-8) Every item in the prompt can shape the text, cited or not (R-1), so a stored summary's inputs must always be current members of its topic. When items are deleted, the summary of every topic that has one of them as a member is deleted in the same transaction (its `summary_sources` rows go with it), whether the summary cites the item or not, and a rebuild of the topic's summary is queued. When regrouping (BAC-57) removes an item from a topic, that topic's summary is deleted and rebuilt the same way, so an item that left the topic and is deleted later can't leave text behind. Until the rebuild succeeds, `GET` answers `404` and `Topic.hasSummary` is false. A summary whose topic only gained items keeps its text and is marked `isStale` as `openapi.yaml` says. (This narrows the contract's "marked `isStale`" for deletions; open question 12.)

### Privacy and isolation

- **R-15** (NFR-6) Model calls go only to the configured Hugging Face endpoint operated under our own account; there is no fallback to any other provider, and with no endpoint configured the job fails. The access token is read only by the server (Secret Manager in production) and never logged. Hugging Face keeps request logs for 30 days and there is no DPA (PR #72); this is a known limitation named in the notice and the report, and the reason for R-18.
- **R-16** Our code never puts two users, or two topics, into one request. Items are loaded through `(userId, topicId)` with the same-owner keys. We cache no prompt or output across users. Few-shot examples, if any, are synthetic and fixed in code. Captured content is never used to train or fine-tune a model. The managed endpoint may batch or cache requests internally, which we can't verify; if the serving stack lets us turn off cross-request prefix caching, it is off.
- **R-17** Task payloads carry only `{ "userId", "topicId" }`. No prompt, model output, title, description or token is logged, and endpoint errors are logged with status and timing only.
- **R-18** Summaries are off unless switched on. Config holds a switch (default off) and an allow-list of the team's self-testing accounts (default empty), as agreed in the PR #72 review for as long as there is no DPA. For any other account, `POST …/summary` and `…/expand` are refused before anything is queued or sent, and the job itself checks again and does nothing. The status and error `code` for the refusal are open question 13.

### Evaluation

- **R-19** Evaluation has two tracks that are reported separately. Track 1 (summary quality) is defined here and run in BAC-58. Track 2 (learning outcomes: recall, transfer) is BAC-18. Track 1 results are never presented as evidence of a learning benefit.
- **R-20** Track 1 runs on an offline set of synthetic items and public, openly licensed titles and descriptions only, never on captured data (`validation.md` §3).
- **R-21** A script reports, per summary with `n` and per-topic values: RAGAS Faithfulness, Context Precision, Context Recall and Answer Relevance (definitions in `validation.md` §4); item coverage; validator pass rate; longest copied run; injection canaries; the isolation marker. It runs RAGAS only with the judge and embedding model it is given and never falls back to a default provider.
- **R-22** Human spot checks follow `validation.md` §5. Both students rate independently; key-point coverage comes from these ratings and is reported next to, not inside, the script's numbers.
- **R-23** The deterministic parts (input rules, escaping, segmentation, validator, mapping, deletion, switch, isolation) are tested in CI with a fake endpoint. The scored evaluation runs on demand against the real endpoint.

## 6. Decisions (proposed, for review)

Proposed by Samuel; Habib reviews in the spec pull request.

1. **Both tiers in one call, detail stored, `expand` reads it** (R-9, R-14). It fits `expand`'s synchronous `200` and its "stored short summary is not replaced", and costs no extra model time. Rejected: `expand` calls the model on demand. With scale to zero, a cold start would make the request time out, and every expand would cost GPU time. Rejected: a second background job for the detail tier, which needs a polling flow the contract doesn't have.
2. **Whole items, segmented by k-means on their mean chunk embedding** (R-1, R-3). The vectors already exist (BAC-45), so no new model is needed and it runs on CPU; whole items avoid the chunk overlap and keep a title with its description. Rejected: segmenting chunks, which repeats overlap text and can split an item. Rejected: asking the model to segment first, which costs a call and fails on the topics too big for one call. Rejected: BERTopic inside a topic, heavy for a few dozen items.
3. **Short labels `Sn` instead of IDs or URLs in the prompt** (R-2). Rejected: UUIDs, which the model may garble and which cost tokens. Rejected: URLs, which the BAC-30 notice says are not sent.
4. **Reject and retry once instead of repairing the output** (R-12). Rejected: silently cutting long text or dropping unknown citations, which would hide faithfulness problems from the evaluation.
5. **Escaping, no captured text in the system message, and server-side checks against prompt injection** (R-5, R-6, R-12), with the request holding nothing worth stealing (R-1, R-16). Rejected: a separate classifier call to detect injections, which costs a call and can itself be manipulated.
6. **The RAGAS judge is a different open-weight model from the summarizer, run under our own account** (open question 8). A model judging its own output is circular. The evaluation set holds no captured data, so another judge wouldn't break NFR-6, but using only our own account keeps one rule for everything that touches the summarizer. Rejected for now: a commercial judge API. Rejected: the summarizer as its own judge.
7. **Deleting any item that went into a summary deletes the summary** (R-14a), cited or not, and a regrouping that removes a member does the same. Rejected: keep the stale text until a rebuild succeeds, since a failed or refused rebuild (R-12, R-18) would keep deleted content readable indefinitely. Rejected: deleting only summaries that cite the item, since an uncited item still shapes the text. Rejected: storing every input item ID per summary, which needs a schema change; the membership rule gives the same guarantee without one.
8. **No change to the class diagram, schema or `openapi.yaml` in this issue.** `detail`, per-section item IDs and `omittedItemCount` live inside the encrypted `sections` JSON, which the schema already allows. Contract changes from open questions 1, 2, 12 and 13 follow in BAC-58's pull request, with the class diagram if `Summary` gains a concept.

## 7. Open questions

1. **Per-section sources and omitted items.** Should `Summary.sections[]` gain `sourceIds` (a subset of `sources`), and `Summary` an `omittedItemCount`, so the dashboard can show which items back each section and that some weren't summarized? Proposed: yes, in BAC-58's pull request. Until then both are stored but not returned.
2. **How the dashboard tells the tiers apart.** `expand` returns the same `Summary` shape. Does it need a `detailLevel` field? Proposed: not for the prototype.
3. **Requirement IDs.** `openapi.yaml` cites FR-7 (sections), FR-8 (overview, expand) and FR-9 (sources); the Linear issue and class diagram use FR-O, FR-P and FR-Q; FR-N and FR-R are spreadsheet-only (`CHANGELOG.md`, 2026-11-01). Confirm this mapping and which IDs the report uses.
4. **Thresholds and limits.** Every number in R-8, R-9, R-11 and `validation.md` §4 is a starting point picked by us, not derived from data or the cited studies. The first baseline run on the offline set is reported without pass or fail; thresholds are set from it.
5. **Input budget and call cap.** 6 000 tokens per call and at most 8 segment calls (R-3, R-4) depend on the chosen model and endpoint limits. Confirm once the endpoint exists.
6. **Copied-run limit.** Is 12 consecutive words the right line between quoting a term and extracting a sentence (R-12)?
7. **Output language** for topics that mix English and Danish items. Proposed: the language of most of the topic's items.
8. **Which judge model** (Decision 6), and whether it handles Danish well enough. Danish results are reported separately and compared with the human ratings.
9. **Spot-check raters.** Both students rate every topic of a run plus the injection cases (`validation.md` §5). Should the supervisor rate a subset too?
10. ~~Endpoint region and DPA.~~ Settled in the PR #72 review (2026-11-24): AWS `eu-west-1`, no DPA for the prototype, so summaries of captured data run only for self-testing (R-18). Track 1 runs on the offline set either way. The endpoint itself is not created yet (BAC-46).
11. **A new `PROMPT_VERSION`:** does it mark all summaries stale for rebuilding, or only change new ones? Proposed: only new ones, since every rebuild costs GPU time.
12. **Deletion wording in the contract.** `openapi.yaml` (Deleting) and `server/app/services/derived.py` say summaries citing a deleted item are marked `isStale`; R-14a deletes the summary of every topic the item belongs to, cited or not. Proposed: update both in BAC-58's pull request.
13. **Refusal when summaries are off** (R-18). The contract's `code` list has no fitting value. Proposed: `403` with a new code `SUMMARIES_DISABLED`, added to `openapi.yaml` in BAC-58's pull request, so the dashboard can say why instead of waiting.

## 8. References

As given in Linear BAC-17; to verify against the report's bibliography (`docs/report/References.bib`) before the report cites them from this spec.

- Reder & Anderson (1980). FR-N.
- Leopold et al. (2013). FR-O.
- Shimada et al. (2018), n=372. FR-P.
- Gonzalez et al. (2023). FR-Q.
- Xie et al. (2025). FR-R.
- Candan Şimşek et al. (2025). Two-track evaluation.
- Es et al. (2024), RAGAS. NFR-4.
