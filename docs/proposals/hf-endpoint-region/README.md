# Hugging Face endpoint: region and processor terms

Proposed by Habib, 2026-11-24. Status and what was agreed: `REVIEW.md`.

## 1. Why this proposal

On 2026-11-10 (PR #38) we chose a managed Hugging Face Inference Endpoint "on Google Cloud, operated under our own account" for the summarising LLM (BAC-58), instead of running the model ourselves on a Cloud Run GPU. The design documents say it runs on Google Cloud next to the rest of Stack B, which is in the EU (`europe-west1`).

The BAC-46 check of Hugging Face's own documentation (2026-11-23, recorded in PR #65) found two facts the decision didn't have:

1. **Region.** Dedicated endpoints on Google Cloud run only in `us-east4` (Virginia). The EU region on offer is AWS `eu-west-1` (Ireland). "On Google Cloud" and "in the EU" can't both be true today.
2. **Processor terms.** A GDPR data processing agreement (DPA) with Hugging Face needs an Enterprise Hub subscription (quote on request). Hugging Face states that it stores no request payloads and keeps logs for 30 days.

Sources: [Inference Endpoints FAQ](https://huggingface.co/docs/inference-endpoints/faq), [Inference Endpoints pricing](https://huggingface.co/docs/inference-endpoints/en/pricing).

## 2. Options considered

| | A. HF endpoint, AWS `eu-west-1` (Ireland) | B. HF endpoint, Google Cloud `us-east4` (Virginia) | C. Our own model on Cloud Run GPU, `europe-west1` |
|---|---|---|---|
| Where captured text goes | Out of Google Cloud, to Hugging Face on AWS in the EU | To Hugging Face on Google Cloud in the US | Stays in our Google Cloud project, in the EU |
| GDPR | Hugging Face is a second processor; DPA needs Enterprise Hub | Same, plus a transfer to the US that needs safeguards | No new processor |
| Work | Low: pick a model and create the endpoint | Low | Higher: build and maintain the model container |
| Billing | Hugging Face account, its own card; GPU about $0.80–1/h | Same; L4 about $0.70/h | Google Cloud; GPUs most likely need the trial account upgraded to paid |
| Documents to change | "On Google Cloud" → "on AWS (Ireland)" | Only the EU claims | Reverse #38 everywhere |

C was the design before #38 and is the cleanest for privacy, but it brings back the container work #38 removed, four days before the prototype date (2026-11-28). B keeps the "Google Cloud" wording but moves the text to the US, which goes against the EU region in the stack decision.

## 3. Proposal

1. **Keep the managed Hugging Face endpoint** (the #38 decision). *Agreed, see `REVIEW.md`.*
2. **Run it in AWS `eu-west-1` (Ireland)** (option A), so captured text stays in the EU. *Agreed, see `REVIEW.md`.*
3. **Endpoint settings:**
   - Access mode *protected*: public HTTPS with a Hugging Face access token. *Private* endpoints need AWS PrivateLink, which our Cloud Run service can't use.
   - One 24 GB GPU (L4 or A10G), enough for the models the report names (`gpt-oss-20b`, `Qwen3`).
   - Scale to zero after an idle period. The summary job (BAC-58) retries while the endpoint wakes up, so a cold start delays a summary but never fails it.
   - The token is kept in Secret Manager and read only by the server, never by the dashboard or the extension.

   *Agreed, see `REVIEW.md`.*
4. **Request content stays as the notice promises:** only titles and descriptions, no addresses or engagement data. Source links are added on our server (BAC-30 notice, BAC-58).
5. **DPA:** don't buy Enterprise Hub for the prototype. While no DPA is in place, summaries run only for the team's own self-testing, and the report and privacy notice name this as a known limitation. A real deployment would need the DPA (or option C). *Agreed, see `REVIEW.md`.*
6. **Billing:** Hugging Face bills its own card per minute of running time; our Google Cloud trial credits don't cover it. Pause the endpoint between test sessions. *Proposed.*

NFR-6 keeps the intent #38 gave it: captured content goes only to a model endpoint operated under our own account, not to a third-party AI service. Only the location changes.

## 4. What changes now that point 2 is agreed

Every place that says the endpoint runs "on Google Cloud" changes to "on AWS in the EU (Ireland), operated under our own account". Search the repo for "Inference Endpoint on Google Cloud" and "managed Hugging Face"; on 2026-11-24 this covered:

- `AGENTS.md` (Decided stack), `OVERVIEW.md` (tech stack line and to-dos), `server/README.md` (stack line)
- `docs/design/diagrams/` class diagram v3 and CRC cards, `TopicTrail Class Diagram explainer.html`, then re-export the report's PDF images of them
- `docs/report/Chapters/` (`Abstract`, `Introduction`, `Project_Background`, `Solution`)
- Word, Excel and ODT files (pull first and tell Samuel before editing): NFR document (NFR-6), PRD (GDPR section), FR document, FR/NFR spreadsheet, ToS Feasibility, Tech Stack Options (Decision section), then re-export `TopicTrail Tech Stack.pdf`
- `docs/proposals/bac30-privacy-notice/notice-draft.md`: fill in the region bracket that PR #65 left open
