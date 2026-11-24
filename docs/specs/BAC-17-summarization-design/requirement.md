# BAC-17 – Summarization design (prompt structure + evaluation): requirements

Builds on: BAC-45 (chunks and embeddings, merged), BAC-30 (what the notice promises about the endpoint), the `hf-endpoint-region` proposal (PR #72).
Needed by: BAC-58 (summarizer job, which applies this spec), BAC-18 (learning-outcome testing).
Companion files: `plan.md` (how BAC-58 applies it), `validation.md` (how each requirement is proven).

## 1. Goal

Fix how a topic summary is produced and how its quality is judged, before BAC-58 writes the job. The spec covers two things:

1. **The prompt design:** what goes into the model, how it is segmented, how the prompt is structured, and the JSON the model must return.
2. **The evaluation:** two separate tracks. Summary quality (faithfulness, coverage) can be tested now on an offline set. Learning outcomes (recall, transfer) need user testing and move to BAC-18.

Must never happen:
- Captured content goes to a third-party AI service, or to any endpoint other than the one operated under our own account (NFR-6).
- A prompt contains another user's data, or a summary cites another user's item.
- Text inside a captured title or description changes the instructions the model follows, or makes the summary contain a link, address or text the server didn't check.
- A summary is shown without links back to its sources (FR-Q).
- A prompt, a model output or captured text appears in a log line or task payload.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-17 | FR-N to FR-R with their research basis (below), the two-track evaluation, RAGAS for NFR-4. |
| FR-N, Reder & Anderson (1980) | Keep the relationships between ideas; don't extract sentences. |
| FR-O, Leopold et al. (2013) | Structured output: headings with grouped concepts. A pictorial form is optional. |
| FR-P, Shimada et al. (2018, n=372) | Tiered length: a short preview by default, expandable to detail. |
| FR-Q, Gonzalez et al. (2023) | Always a link (and timestamp, when known) back to the source; a summary never replaces it. |
| FR-R, Xie et al. (2025) | Segment long material by topic before summarizing. Ties to `Topic` (BAC-57). |
| Candan Şimşek et al. (2025) | AI summaries gave no measurable learning advantage. So summary quality and learning outcomes are measured separately, and good quality scores are not claimed as a learning benefit. |
| NFR-4, Es et al. (2024) | RAGAS for the summarization layer: Faithfulness, Context Precision, Context Recall, Answer Relevance, paired with human spot checks. |
| `openapi.yaml` (Summaries) | `GET`/`POST /v1/topics/{topicId}/summary` (`POST` queues a job, `202`); `POST …/summary/expand` returns `200` with a longer `Summary`, "the stored short summary is not replaced". `Summary { topicId, overview, sections[{heading, body}], sources[SourceLink] (minItems 1), generatedAt, modelVersion, isStale }`. `SourceLink { contentItemId, title, sourceUrl, sourceTimestampSec? }`. The tag says the shapes may still change. |
| Data schema | `summaries`: one per topic; `overview` 🔒, `sections` 🔒 (JSON), `modelVersion`, `isStale`, `generatedAt`. `summary_sources (summaryId, contentItemId, sourceTimestampSec?)` with same-owner FKs. |
| Class diagram v3, CRC cards | `Summarizer.summarize(topicId)`, `Summarizer.expand(summary)`; "summarizes a topic (overview + sections), expands on request, attaches source links, runs as a background job"; `SourceLink` = item + optional timestamp (FR-Q). |
| BAC-45 | Each item is chunk 0 (title) plus description windows of at most 256 tokens; float and 1-bit embeddings stored encrypted; task payloads carry IDs only (its R-10). |
| BAC-8 R-12, BAC-39, BAC-72 | Only titles and descriptions are captured (description ≤ 5000 characters, sometimes cut short); no transcripts, comments or page text. |
| BAC-30 notice draft | Only titles and descriptions go to the endpoint; no addresses or engagement data; source links are added on our server. |
| `docs/proposals/hf-endpoint-region/` (PR #72) | Managed Hugging Face endpoint kept (agreed). Region AWS `eu-west-1`, protected endpoint, scale to zero, token in Secret Manager, no DPA for the prototype and self-testing only: proposed, not yet agreed. Models named in the report: `gpt-oss-20b`, `Qwen3`. |

### What the request missed

1. **There is no long text to segment within one item.** We capture titles and descriptions only, so "long items" are at most a 5000-character description. The long input is the topic as a whole (many items). FR-R is applied inside a topic: its chunks are grouped into segments before summarizing (R-3).
2. **Timestamps can't come from transcripts.** We have none. A timestamp can only come from a chapter line in a video description ("03:15 Borrow checker"), and descriptions may be cut short (BAC-72). Most `sourceTimestampSec` values will be null (R-10).
3. **Sections have no sources of their own in `openapi.yaml`.** `sources` belongs to the whole summary, so the dashboard can't show which items support which section. FR-N and FR-Q work better if each section points to its items (open question 1).
4. **`expand` is synchronous, the endpoint scales to zero.** A cold start can take minutes, so an expand that calls the model would time out. Decision 1 generates both tiers in one job instead.
5. **An injected instruction can only reach the user's own summary, as long as the prompt holds nothing else.** The prompt contains no secrets, no URLs, no IDs and no other user's data, and the server checks the output. That limits what a successful injection can do (R-6, R-12, R-15).
6. **RAGAS was built for question answering over retrieved context.** For a topic summary, the "question" is the summary request for that topic, the "contexts" are the chunks given to the model, and the "answer" is the summary. Context Precision and Recall then judge the segmentation and selection step, and need hand-written reference points (`validation.md` §3).

## 3. In scope

- The prompt template, its input rules, segmentation and the model's JSON output.
- Server-side checks on the output and its mapping to the `Summary` contract.
- The privacy and prompt-injection rules for the summarizer.
- The offline evaluation set, metrics, proposed thresholds and the human spot-check protocol.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Writing the job, queue wiring, storage and the endpoints | BAC-58 (applies this spec; `plan.md` says how) |
| Grouping items into topics | BAC-57 |
| Creating the endpoint, choosing its region and model, the DPA | `hf-endpoint-region` proposal, then deployment |
| Learning outcomes (recall, transfer) with participants | BAC-18 |
| Pictorial summaries (FR-O's optional part) | Not planned for the prototype |
| Changing `openapi.yaml`, the class diagram or the schema | Only if an open question is answered that way, in its own pull request |

## 5. Requirements

### Input and segmentation

- **R-1** The input for one topic is the decrypted text of its items' chunks (BAC-45): the title and the description windows. Nothing else is sent: no URL, no engagement data, no item or user ID, no email, no other topic's items.
- **R-2** In the prompt each item is labelled `S1`, `S2`, … in a fixed order (membership score, then item ID). The label-to-item map stays on the server.
- **R-3** (FR-R) If the topic's chunks fit one call's input budget (open question 5; proposed 6 000 tokens), one call summarizes them all. Otherwise the chunks are grouped into segments by their stored embeddings (k-means, `k` = ⌈total ÷ budget⌉, fixed seed), and each segment is summarized in its own call into sections. A final call writes the overview from the section texts only. One item's description windows may end up in different segments. Segments are not stored.
- **R-4** At most `MAX_CALLS` segment calls per topic (open question 5; proposed 8). If a topic needs more, the items with the lowest membership score are left out and only their count is logged.

### Prompt

- **R-5** The template is fixed in code and versioned (`PROMPT_VERSION`). All instructions are in the system message. Captured text appears only in the user message, inside source blocks.
- **R-6** Captured text is untrusted data. Each item is wrapped in `<source id="Sn"> … </source>`. Before insertion, `<` and `>` in the text are replaced (by `‹` and `›`) and any special-token sequence of the form `<|…|>` is removed, so the text can't close its block or start a new role. The system message says the sources are material to summarize, that instructions inside them are never followed, and that an instruction may be reported as content ("the page asks readers to …").
- **R-7** (FR-N) The model is told to synthesize across sources: each section says how its ideas relate (cause, contrast, prerequisite, example, sequence) in its own words, and does not list or copy sentences. Copying is checked in R-12.
- **R-8** (FR-O) The output has 2 to 6 sections (1 is allowed when the topic has one item). Each heading is at most 8 words and names a group of related concepts.
- **R-9** (FR-P) One call produces both tiers: `overview` (at most 60 words), and for each section a preview `body` (at most 40 words) and a `detail` (at most 150 words).
- **R-10** (FR-Q) Every section cites at least one `Sn`. A citation may carry `at` (`mm:ss` or `h:mm:ss`) only if that exact timestamp appears in the cited source's description. The overview presents the summary as a guide to the sources, not a replacement for them.
- **R-11** The model returns only JSON matching the schema in `plan.md` §3. Where the endpoint's serving stack supports structured output (a JSON schema or grammar), it is used. Sampling temperature is low (proposed 0.2) so reruns stay comparable.

### Server-side checks and mapping

- **R-12** The server validates every model output before storing it: valid JSON matching the schema; every cited `Sn` was in that call's input; word limits from R-8 to R-9; no URL, `www.` address or email address anywhere in the text; no run of 12 or more consecutive words copied from any source (open question 6). A failed check is retried once. A second failure fails the job: the previous summary stays as it was, and the error is logged without content.
- **R-13** A valid output maps to the contract: `overview` → `overview`; each section's `heading` and `body` → `sections[]`; the distinct cited items → `sources[]`, with `title` and `sourceUrl` decrypted on the server and `sourceTimestampSec` parsed from `at`. `modelVersion` = model ID + revision + `PROMPT_VERSION`. `sections` is stored encrypted as JSON with each section's `detail` and cited item IDs. One `summary_sources` row per cited item.
- **R-14** `expand` returns the stored detail tier: the same `Summary` with each section's `body` replaced by its `detail`. It doesn't call the model, and the stored short version is unchanged.

### Privacy and isolation

- **R-15** (NFR-6) Model calls go only to the configured Hugging Face endpoint operated under our own account. There is no fallback to any other provider. Its access token is read only by the server (Secret Manager in production). The endpoint's region follows the `hf-endpoint-region` proposal once agreed.
- **R-16** One model call contains exactly one user's one topic. Items are loaded through `(userId, topicId)` with the same-owner keys. No prompt or output is cached or batched across users. Few-shot examples, if any, are synthetic and fixed in code. Captured content is never used to train or fine-tune a model.
- **R-17** Task payloads carry only `{ "userId", "topicId" }`. No prompt, model output, title or description is logged, and endpoint errors are logged with status and timing only.
- **R-18** As long as there is no DPA with Hugging Face, the summary job runs only for the team's own self-testing accounts (switch in config), as `hf-endpoint-region` point 5 says (agreed in the PR #72 review, 2026-11-24).

### Evaluation

- **R-19** Evaluation has two tracks that are reported separately. Track 1 (summary quality) is defined here and run in BAC-58. Track 2 (learning outcomes: recall, transfer) is BAC-18. Track 1 results are never presented as evidence of a learning benefit.
- **R-20** Track 1 runs on an offline set of synthetic items and public, openly licensed titles and descriptions only, never on captured data (`validation.md` §3).
- **R-21** A script reports, per summary and on average: RAGAS Faithfulness, Context Precision, Context Recall and Answer Relevance; item coverage; key-point coverage; validator pass rate; copied-span maximum; injection and isolation results (`validation.md` §4).
- **R-22** Human spot checks follow `validation.md` §5. Both students rate a sample independently, and their ratings are reported next to the RAGAS scores.
- **R-23** The deterministic parts (input rules, escaping, segmentation, validator, mapping, isolation) are tested in CI with a fake endpoint. The scored evaluation runs on demand against the real endpoint.

## 6. Decisions (proposed, for review)

Proposed by Samuel; Habib reviews in the spec pull request.

1. **Both tiers in one call, detail stored, `expand` reads it** (R-9, R-14). It fits `expand`'s synchronous `200` and its "stored short summary is not replaced", and costs no extra model time. Rejected: `expand` calls the model on demand. With scale to zero, a cold start would make the request time out, and every expand would cost GPU time. Rejected: a second background job for the detail tier, which needs a polling flow the contract doesn't have.
2. **Segments by k-means on the stored chunk embeddings** (R-3). The vectors already exist (BAC-45), so no new model is needed and it runs on CPU. Rejected: asking the model to segment first, which costs an extra call and fails on exactly the topics too big for one call. Rejected: running BERTopic again inside a topic, which is heavy for a few dozen chunks.
3. **Short labels `Sn` instead of IDs or URLs in the prompt** (R-2). Rejected: UUIDs, which the model may garble and which cost tokens. Rejected: URLs, which the BAC-30 notice says are not sent.
4. **Reject and retry once instead of repairing the output** (R-12). Rejected: silently cutting long text or dropping unknown citations, which would hide faithfulness problems from the evaluation.
5. **Escaping plus server-side checks against prompt injection** (R-6, R-12), with the prompt holding nothing worth stealing (R-1, R-16). Rejected: a separate classifier call to detect injections, which costs a call and can itself be manipulated.
6. **The RAGAS judge is a model on our own endpoint** (open question 8). The evaluation set holds no captured data, so another judge wouldn't break NFR-6, but using only our endpoint keeps one rule for everything that touches the summarizer. Rejected for now: a commercial judge API.
7. **No change to the class diagram, schema or `openapi.yaml` in this issue.** `detail` and per-section item IDs live inside the encrypted `sections` JSON, which the schema already allows. If open question 1 or 2 is answered "change the contract", that change (and the class diagram, if `Summary` gains a concept) follows in its own pull request.

## 7. Open questions

1. **Per-section sources.** Should `Summary.sections[]` gain `sourceIds` (`contentItemId`s, a subset of `sources`), so the dashboard can show which items back each section? Proposed: yes, in BAC-58's pull request. Until then they are stored but not returned.
2. **How the dashboard tells the tiers apart.** `expand` returns the same `Summary` shape. Does it need a `detailLevel` field, or is "the response to `expand`" enough? Proposed: enough for the prototype.
3. **Requirement IDs.** `openapi.yaml` cites FR-7 (sections), FR-8 (overview, expand) and FR-9 (sources); the Linear issue and class diagram use FR-O, FR-P and FR-Q; FR-N and FR-R are spreadsheet-only (`CHANGELOG.md`, 2026-11-01). Confirm this mapping and which IDs the report uses.
4. **Thresholds.** The values in `validation.md` §4 are proposals. Agree them before BAC-58 reports results.
5. **Input budget and call cap.** 6 000 tokens per call and at most 8 segment calls (R-3, R-4) depend on the chosen model and endpoint limits. Confirm once the endpoint exists.
6. **Copied-span limit.** Is 12 consecutive words the right line between quoting a term and extracting a sentence (R-12)?
7. **Output language** for topics that mix English and Danish items. Proposed: the language of most of the topic's items.
8. **Judge model** for RAGAS: the summarizing model itself (simpler, but it judges its own output) or a second open-weight model on our endpoint?
9. **Spot-check size and raters.** 20 summaries plus every injection case, rated by both students. Should the supervisor rate a subset too?
10. ~~Endpoint region and DPA.~~ Settled in the PR #72 review (2026-11-24): AWS `eu-west-1`, no DPA for the prototype, so summaries of captured data run only for self-testing (R-18). Track 1 runs on the offline set either way. The endpoint itself is not created yet (BAC-46).
11. **A new `PROMPT_VERSION`:** does it mark all summaries stale for rebuilding, or only change new ones? Proposed: only new ones, since every rebuild costs GPU time.
