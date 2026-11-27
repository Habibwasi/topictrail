# BAC-46: Hugging Face endpoint spike, findings

Samuel, 2026-11-24. Answers the five questions in Linear BAC-46 from the documentation check recorded in this folder's `README.md` (Habib, PR #65 and #72) and the #72 review. The measured part (one test endpoint, latency and cost) has not been run yet; see section 3.

## 1. Answers

| # | Question | Answer | Source |
|---|---|---|---|
| 1 | Which EU regions and GPUs? | Dedicated endpoints on Google Cloud run only in `us-east4` (Virginia), so none in the EU. The EU region on offer is AWS `eu-west-1` (Ireland), with 24 GB GPUs (L4, A10G). Agreed in the #72 review: AWS `eu-west-1`. | [Inference Endpoints FAQ](https://huggingface.co/docs/inference-endpoints/faq), `README.md` §1 |
| 2 | Cost, scale to zero, cold start | One 24 GB GPU is listed at about $0.80–1 per hour, billed per minute to a Hugging Face card (not our Google Cloud credits). Scale to zero is supported and agreed. Cold-start time: **not measured yet** (section 3). The summary job (BAC-58) retries while the endpoint wakes, so a cold start delays a summary but doesn't fail it. | [Pricing](https://huggingface.co/docs/inference-endpoints/en/pricing), `README.md` §3.3 |
| 3 | Which open-weight model? | Candidates that fit one 24 GB GPU: `openai/gpt-oss-20b` (Apache 2.0) and a Qwen3 model of 14B or smaller (Apache 2.0). Both are open-weight under a licence that allows our use. The choice depends on summary quality against the BAC-17 evaluation, so it is made when the test endpoint runs. | Model cards on huggingface.co; BAC-17 spec |
| 4 | DPA, retention, where content is processed | A GDPR DPA with Hugging Face needs an Enterprise Hub subscription (quote on request). Hugging Face states it stores no request payloads and keeps logs for 30 days. Content is processed in the endpoint's region (Ireland). Agreed for the prototype: no DPA; summaries only for the team's own self-testing; the privacy notice and the report name the region and the missing DPA as a known limitation. | FAQ, `README.md` §1 and §3.5, #72 review |
| 5 | How does the server authenticate? | Access mode *protected*: public HTTPS with a Hugging Face access token, kept in Secret Manager and read only by the server. *Private* endpoints need AWS PrivateLink, which Cloud Run can't use. | `README.md` §3.3 |

## 2. Go / no-go

**Go, with conditions.** The managed endpoint can run in the EU and is affordable for a prototype. The conditions are the ones agreed in #72: AWS Ireland instead of Google Cloud, no real-user summaries until a DPA is in place, and the limitation stated in the notice and the report. This file records the agreement only: until the documents listed in `README.md` §4 are updated, they still say "on Google Cloud" and the region is not yet the current design.

## 3. Still open (deferred to after the 2026-11-25 demo)

The measured part of the spike: create one protected endpoint in `eu-west-1` with a candidate model, send only synthetic text, record cold-start time, latency per summary and the cost of the session, then delete the endpoint so no running cost is left. It needs a Hugging Face account with a card on file, and Habib and Samuel agreeing the spend (about $1–2), which also settles point 6 (billing) in `REVIEW.md`. BAC-46 stays open until this is done.
