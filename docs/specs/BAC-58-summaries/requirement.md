# BAC-58 – Summaries: Summarizer job and summary endpoints: requirements

Builds on: BAC-17 (prompt, output, checks and evaluation; merged), BAC-57 (topics, memberships, the regroup job; merged as PR #102), BAC-45 (job queue, chunk embeddings), BAC-29/BAC-47 (per-user encryption), BAC-43 (`derived.py` in the delete transaction), BAC-44 (export).
Waits on, for its last steps only: BAC-46 §3 (the measured test endpoint in AWS `eu-west-1`).
Needed by: BAC-61 (dashboard topic summary, Samuel), BAC-66 (summary evaluation run).
Companion files: `plan.md` (how to build it), `validation.md` (how to prove it works).

**How this spec relates to BAC-17.** BAC-17 decides *what* a summary is: the input rules, segmentation, prompt, JSON output, server checks, mapping, deletion rule, privacy rules and evaluation (its R-1 to R-23 and R-14a). This spec does not repeat them. It adds what BAC-17 left to BAC-58: storage, the job and its queueing, the endpoints, the endpoint client, rate limits, the mock endpoint, and the answers to BAC-17's contract questions (1, 2, 3, 12, 13). Where this spec says "BAC-17 R-n", that requirement applies unchanged.

## 1. Goal

A user on the allow-list can ask for a summary of one of their topics. The server queues a background job that builds it from the topic's items through our own Hugging Face endpoint, checks it, and stores it encrypted. The dashboard reads it (`GET`), sees the short version with its source links, and can expand it to the stored detail tier (`POST …/expand`). When an item that went into a summary is deleted, the summary is deleted and rebuilt.

Must never happen (in addition to BAC-17 §1):
- A request to the endpoint contains anything but the escaped titles, descriptions and topic name BAC-17 R-1 and R-6 allow (no URL, ID, engagement value or email), as the BAC-30 notice promises.
- One `POST` queues two jobs, or a job stores a summary built from a membership that changed while it ran.
- A summary of a deleted item's topic is readable after the delete commits.
- A user not on the allow-list causes a model call.
- The endpoint token, a prompt, a model output or captured text appears in a log line, task payload, error body or exception message.
- CI or local Docker needs a GPU, a Hugging Face account or network access to run the tests.

## 2. Sources

| Source | What it gives us |
|---|---|
| Linear BAC-58 | Migrations for `summaries` and `summary_sources`, text encrypted per user; an endpoint client with timeouts, retries and no content in logs or errors; the BAC-17 prompt; stale handling on delete; `429` on request and expand; a mock endpoint for Docker and CI. Done when: spec agreed; tests against the mock (idempotent queueing, sources only from the user's own items, stale lifecycle); one real run on synthetic data with latency and cost; a first RAGAS faithfulness data point; changelogs. Privacy constraint from BAC-30: only titles and descriptions go to Hugging Face; a test checks the request payload. |
| BAC-17 spec | Everything about the prompt and the output (see above). Its plan §1 gives the module layout (`app/summary/`), §2 the job steps, §3 the template, §4 the output and storage shapes, §5 the expand flow. Its open questions 1, 2, 3, 12 and 13 are answered here (§6). |
| `openapi.yaml` (Summaries) | `GET /v1/topics/{topicId}/summary` (`200` `Summary`, `404` none yet); `POST` (`202` queued, "requesting again while a job is queued doesn't queue a second one", `404`, `429`); `POST …/expand` (`200` longer `Summary`, stored short one not replaced, `404`, `429`). `Summary`, `SourceLink`. `Topic.hasSummary` ("always `false` until BAC-58"). Export has `summaries: Summary[]`. The *Deleting* text says affected summaries are "marked `isStale`". The `code` enum has no value for "summaries off". |
| Data schema | `summaries`: one per topic, `overview` 🔒, `sections` 🔒 (JSON), `modelVersion`, `isStale`, `generatedAt`. `summary_sources (userId, summaryId, contentItemId, sourceTimestampSec?)`, PK on the three IDs, same-owner FKs. |
| Class diagram v3 | `Summarizer(llmEndpoint)`, `summarize(topicId)`, `expand(summary)`; `Summary(overview, sections, sources, generatedAt)`; `SourceLink`. |
| BAC-57 code | `topics.lock_user` (per-user advisory lock, taken first by embed, regroup, delete and account deletion; R-21d); `repo.topics.write` replaces the ALGORITHM memberships and keeps matched topic IDs; `derived.topics_of_items` / `mark_stale` in the delete transaction; the regroup is debounced and queued after commit. Topic names are nullable and encrypted. |
| BAC-45 code | `JobQueue` (`LocalJobQueue`, `CloudTasksJobQueue`), OIDC-checked `/internal/jobs/*`, `Outcome` with `RETRY`, the sweep. Payloads are IDs only. |
| `hf-endpoint-region` proposal, BAC-46 findings | Protected endpoint in AWS `eu-west-1`, scale to zero, token in Secret Manager, no DPA, so summaries only for self-testing. Cold start not measured yet. Candidate models `gpt-oss-20b`, a Qwen3 ≤ 14B. |
| `app/problems.py` | Problem bodies with a `code`; `429` maps to `RATE_LIMITED`. No rate limiter exists in the server yet. |

### What the request missed

1. **"Marked `isStale`, may still contain deleted material" is overruled.** The Linear scope says a summary stays readable, marked stale, after a source is deleted. BAC-17 R-14a (merged, agreed in PR #80) deletes it instead, because a failed or refused rebuild would keep deleted text readable indefinitely (NFR-8). This spec follows BAC-17, so the report must not say a summary can hold deleted material (R-14).
2. **A rebuild after a delete must wait for the regroup.** The delete makes the topic stale and unnamed; its membership is rebuilt by the debounced regroup. A summary built before that would be built from the old membership and lose its name block. So the rebuild is queued by the regroup, not by the delete (R-11).
3. **"No double-queueing" needs state.** The local queue has no task names, and a Cloud Tasks name blocks a reused name for about an hour, so neither can tell a queued job from a finished one. A storage-only marker on the topic does (R-7).
4. **Rate limits need somewhere to count.** The server has no limiter. Cloud Run may run more than one instance, so an in-process counter only limits per instance (R-9, Decision 4).
5. **Who is on the allow-list?** BAC-17 R-18 says "accounts". The server's `users.id` is not known before first sign-in, and Firebase UIDs are what we can read in the console. The allow-list holds Firebase UIDs (R-8).
6. **The output language needs a rule.** BAC-17 open question 7 proposes "the language of most items" but there is no language detection in the server. The BAC-57 stop-word lists (English, Danish) give a cheap one (R-5).
7. **Summaries in the export.** BAC-44 writes `"summaries": []`; a user's export must now hold their summaries (R-15).

## 3. In scope

- Migration `008`: `summaries`, `summary_sources`, and the storage-only `topics.summary_requested_at`.
- `app/summary/` (BAC-17 plan §1): `prompt.py`, `segment.py`, `validate.py`, `mapping.py`, `endpoint.py` (real client and in-process fake), `language.py`.
- The `summarize_topic` job, its queue methods on both queues, an internal endpoint, the sweep part.
- `GET`, `POST` and `POST …/expand` on `/v1/topics/{topicId}/summary`, with the switch, allow-list and rate limits.
- `derived.py` and the regroup write: delete or mark summaries as BAC-17 R-14a says; queue rebuilds after the regroup commits.
- `Topic.hasSummary`, summaries in the export.
- A mock endpoint server for Docker Compose (`server/scripts/mock_llm.py`).
- `openapi.yaml` changes from §6 and the schema diagram; server README; changelogs.
- The offline evaluation set and `scripts/eval_summaries.py` from BAC-17 `validation.md` §3–4, a first baseline run and one latency/cost measurement against the real endpoint.

## 4. Out of scope

| Not here | Where it belongs |
|---|---|
| Prompt wording, output schema, check rules, evaluation metrics | BAC-17 (changes go through its spec, with a new `PROMPT_VERSION`) |
| Dashboard summary view, polling, expand button | BAC-61 (Samuel) |
| Creating the production endpoint, picking the model | BAC-46 §3 / deployment (this spec only reads its URL and model ID from config) |
| Thresholds for the metrics | Set from the first baseline run (BAC-17 open question 4) |
| The full summary evaluation with human spot checks | BAC-66 |
| Learning outcomes | BAC-18 |
| Summaries for anyone outside the team | Needs a DPA with Hugging Face (`hf-endpoint-region`) |
| Automatic rebuild of a summary whose topic only gained items | Not planned; see Decision 3 |

## 5. Requirements

### Storage

- **R-1** Migration `008` adds `summaries`: `id uuid PK`, `user_id uuid NOT NULL → users ON DELETE CASCADE`, `topic_id uuid NOT NULL`, `FOREIGN KEY (user_id, topic_id) → topics(user_id, id) ON DELETE CASCADE`, `UNIQUE (user_id, topic_id)` (one summary per topic), `UNIQUE (user_id, id)`, `overview bytea NOT NULL` and `sections bytea NOT NULL` (both encrypted with the user's cipher, bound to `("summaries", id, field)`), `model_version text NOT NULL`, `is_stale boolean NOT NULL DEFAULT false`, `generated_at timestamptz NOT NULL`.
- **R-2** `summary_sources`: `user_id`, `summary_id`, `content_item_id` (PK on all three), `FOREIGN KEY (user_id, summary_id) → summaries(user_id, id) ON DELETE CASCADE`, `FOREIGN KEY (user_id, content_item_id) → content_items(user_id, id) ON DELETE CASCADE`, `source_timestamp_sec real NULL CHECK (source_timestamp_sec >= 0)`, `position smallint NOT NULL` (the `S` order, so `sources[]` comes back in the stored order).
- **R-3** `topics.summary_requested_at timestamptz NULL` (storage-only, schema diagram only): set when a summary is wanted and not yet built; `NULL` otherwise (R-7, R-11). The down migration drops it and both tables.
- **R-4** `sections` holds the BAC-17 plan §4 storage JSON (`omittedItemCount`, and per section `heading`, `body`, `detail`, `sources[{contentItemId, sourceTimestampSec}]`). Nothing of a summary is stored in plaintext except `model_version`, the flags, the timestamps and the IDs.

### The job

- **R-5** `summarize_topic(userId, topicId)` follows BAC-17 plan §2, with these additions:
  1. It checks the switch and allow-list first (R-8), and that the account is not marked for deletion (`users.deletion_requested_at`, BAC-42 R-4). If refused it clears `summary_requested_at` (R-5.8) and ends `DONE` without loading content. It checks the mark again under the topic lock in R-5.2, before each model call, and in the store step, so a deletion marked while the job runs stops it before the next call and nothing is stored (the cascade removes the rest).
  2. It reads the topic, its members and their chunks in one transaction that first takes `topics.lock_user` (BAC-57 R-21d), so all three come from one membership and one topic name (BAC-57 R-21b), and releases the lock before any model call. If the topic no longer exists, or `summary_requested_at` is `NULL` (another job already answered), it ends `DONE`. If the topic is stale (`topics.is_stale`, a regroup is pending), it ends `DONE` without a model call and leaves `summary_requested_at` set; the regroup queues it again (R-11).
  3. Output language: `da` if more of the topic's items have more Danish than English stop words (the BAC-57 lists), else `en` (answers BAC-17 open question 7).
  4. The input budget, `MAX_CALLS`, the temperature and the copied-run limit are constants in `app/summary/limits.py` with BAC-17's starting points (6 000 tokens, 8 calls, 0.2, 12 words), patched by tests.
  5. The store step takes `topics.lock_user` first (BAC-57 R-21d), then checks that the topic still exists, is not stale and that its member set equals the one the job read. If not, it stores nothing and leaves `summary_requested_at` set (the regroup that changed it queues a new job). Otherwise it replaces the old summary (delete and insert in one transaction), writes `summary_sources`, and clears `summary_requested_at`.
  6. Outcomes: `DONE`; `RETRY` for endpoint `429`, `503` (cold start), connection errors and timeouts; `FAILED` for two invalid outputs (BAC-17 R-12) or a `4xx` other than `429`. A failed job clears `summary_requested_at` (R-5.8), so the user can request again, and keeps the old summary. To the queue a `FAILED` job reports `DONE` (Cloud Tasks `204`), since a retry can't fix it; the log line says `outcome=failed`.
  7. Time: Cloud Run ends a request after 300 s (`deploy/env` `REQUEST_TIMEOUT`), so the task is created with `dispatchDeadline` 300 s and the job has a budget of `JOB_BUDGET` (starting point 270 s). Before each model call it checks the time left; if less than the read timeout is left, it ends `FAILED` with `reason=budget`, stores nothing and clears `summary_requested_at` (R-5.8). A retry would hit the same limit, so it is not retried. Whether 8 segment calls fit is measured in R-24; if not, `MAX_CALLS` goes down.
  8. A clear of `summary_requested_at` after the job read it (R-5.6, R-5.7) is a compare-and-clear: it sets `NULL` only if the marker still holds the value the job read in R-5.2. The R-5.1 refusal clears it unconditionally, since nothing was read yet and the account can't be served anyway. `delete_for_topics` always writes a new value, so the change is visible. A delete or regroup that set it again while the job ran (R-11) keeps its rebuild.
- **R-6** At most one `summarize_topic` runs per process at a time, as BAC-57 R-20a does for regroups, so the endpoint never sees two of our calls at once from one instance. The local queue runs jobs one at a time anyway; for Cloud Tasks, a job that can't get the process lock answers `RETRY`. Two instances (`MAX_INSTANCES=2`) can still run a job for the same topic at once, for example a `POST`'s job and the regroup's rebuild. That costs a second model call but never a wrong summary: each store re-checks under the topic lock (R-5.5), and a job that starts after the other finished stops because the marker is `NULL` (R-5.2).

### Queueing and the endpoints

- **R-7** `POST /v1/topics/{topicId}/summary`: `404` if the user has no such topic. Then, in one statement, set `summary_requested_at = now()` only if it is `NULL` or older than `SUMMARY_REQUEST_TIMEOUT` (`app/summary/limits.py`, starting point 30 minutes, for a job lost with its task; not Cloud Run's `REQUEST_TIMEOUT` in R-5.7). If the statement set it, queue one job (payload `{userId, topicId}`) after the commit. Either way answer `202`. So a second `POST` while a job is pending queues nothing (contract: "doesn't queue a second one"). A failure to queue is logged and left to the sweep (R-12), as BAC-45 R-8 does.
- **R-8** Summaries are off unless `TOPICTRAIL_SUMMARIES_ENABLED=true`, and then only for Firebase UIDs listed in `TOPICTRAIL_SUMMARY_ALLOWLIST` (comma-separated; default empty) (BAC-17 R-18). For anyone else `POST` and `POST …/expand` answer `403` with code `SUMMARIES_DISABLED` before anything is read, queued or sent (BAC-17 open question 13). `GET` follows the same rule, so a user removed from the list can't read a summary built earlier either. The job checks again (R-5.1).
- **R-9** Rate limits, per user: `POST` at most 10 per hour, `expand` at most 60 per minute (starting points). Over the limit: `429` with code `RATE_LIMITED` and `Retry-After` in seconds. The limiter is in process memory (Decision 4); a `POST` that queues nothing (R-7) still counts. The limits are checked after authentication and the allow-list, before the database is read.
- **R-10** `GET` returns the stored summary mapped by BAC-17 R-13: the short tier, `sources[]` in `position` order with `title` and `sourceUrl` decrypted from the current items, `isStale`, `modelVersion`, `generatedAt`, and the new fields of §6. `POST …/expand` returns the same with each `body` replaced by `detail` (BAC-17 R-14) and no model call. Both answer `404` (`NOT_FOUND`) if the topic or its summary doesn't exist.

### Deletion and regrouping (BAC-17 R-14a)

- **R-11** In the delete transaction, `derived.mark_stale` deletes the summary of every topic that had a deleted item as a member (from `topics_of_items`, read before the delete), and sets `summary_requested_at` only on those topics whose summary it just deleted, if the topic still exists. A topic that had no summary gets no marker, so no model call is made that nobody asked for. With `ALL`, the topics' cascade deletes every summary. In the regroup's write transaction, a kept topic that lost a member has its summary deleted and, only if it had one, `summary_requested_at` set; a kept topic that only gained members has its summary marked `is_stale = true` and keeps it; a topic that is not kept loses its summary by cascade. After the regroup commits, it queues `summarize_topic` for each of the user's topics with `summary_requested_at` set, if the user is on the allow-list (R-8) and the account is not marked for deletion. So a rebuild never runs from a membership that is about to change, and no model call is made for a user who is not allowed.
- **R-12** The sweep also queues `summarize_topic` for topics whose `summary_requested_at` is older than `SUMMARY_REQUEST_TIMEOUT`, are not stale, and whose user is allowed and not marked for deletion, and resets the marker to `now()`, at most `LIMIT` per run.
- **R-13** `Topic.hasSummary` is `true` when a `summaries` row exists for the topic (stale or not). `GET /v1/topics` reads it with the topics, in the same query.
- **R-14** `openapi.yaml`'s *Deleting* text and `derived.py`'s docstring say a deleted item's summaries are **deleted** and rebuilt, not marked stale (BAC-17 open question 12). The report text on summaries says the same (follow-up, not in this PR).

### Export

- **R-15** The export lists the user's summaries as `Summary` objects (short tier, as `GET` returns) plus each section's `detail`, ordered by topic; `formatVersion` stays 1, since the field already exists and only gains content.

### The endpoint client

- **R-16** `endpoint.py` defines a `SummaryModel` protocol with one method, `complete(system, user, schema, temperature, max_tokens) -> str`, and two implementations: `HuggingFaceEndpoint` (production) and `FakeModel` (tests). There is no other implementation and no fallback (BAC-17 R-15).
- **R-17** `HuggingFaceEndpoint` posts to the OpenAI-compatible `/v1/chat/completions` route of `TOPICTRAIL_SUMMARY_ENDPOINT_URL` (TGI and vLLM both serve it) with `Authorization: Bearer` from `TOPICTRAIL_SUMMARY_TOKEN`, the model ID from `TOPICTRAIL_SUMMARY_MODEL`, and the BAC-17 JSON schema as `response_format` (BAC-17 R-11). It uses `requests` (already installed through `google-auth[requests]`); no new dependency. Connect timeout 10 s, read timeout 120 s (starting points). It does not retry itself; it raises `EndpointUnavailable` (`429`, `5xx`, timeout, connection error) or `EndpointRejected` (other `4xx`), and the job maps them to `RETRY` and `FAILED` (R-5.6).
- **R-17a** `TOPICTRAIL_SUMMARY_TOKEN` is a Hugging Face fine-grained token whose only permission is calling Inference Endpoints in the namespace that owns our endpoint: no repository read or write, no endpoint management, no other namespace (BAC-63 S-17). It is stored in Secret Manager in `europe-west1`, readable only by `topictrail-api`, and reaches the service as a `--set-secrets` reference, never a plain environment variable (BAC-54 R-20). It is revoked when the endpoint is deleted after the measured run (R-24).
- **R-18** The URL must be `https`, except `http://localhost`, `http://127.0.0.1` or the compose service name `mock-llm` when `TOPICTRAIL_SUMMARY_ALLOW_INSECURE=true` (Docker, CI). With the switch on and the URL or token missing, the server refuses to start (`ConfigError`), as BAC-47 does for KMS.
- **R-19** Nothing the client raises or logs contains the request body, the response body, the URL's path or query, or the token. Exceptions carry the HTTP status and elapsed time only, and are raised `from None` so the `requests` exception (which may hold the URL and body) is not chained. Log lines: `job=summarize_topic outcome=… status=… elapsed_ms=… calls=… omitted=…`.
- **R-20** The request body holds only `model`, `messages` (the BAC-17 system and user messages), `response_format`, `temperature` and `max_tokens`. No `user`, `metadata` or other field that could carry an ID.

### Mock endpoint

- **R-21** `server/scripts/mock_llm.py` serves `/v1/chat/completions` on `localhost` (standard library `http.server`, no new dependency). It reads the `S` labels from the user message and returns a deterministic output that passes BAC-17 R-12: one section per segment call citing every label, word counts within the limits from the system message, no copied runs; for the overview call, an overview only. With `MOCK_LLM_MODE=invalid|cold|error` it returns invalid JSON, `503` for the first N calls, or `500`, so the retry paths can be tried by hand. `compose.yaml` gains it as service `mock-llm` and points the server at it with the switch on for the dev account.
- **R-22** `FakeModel` in the tests uses the same output builder as the mock, records every request it gets, and can be scripted to fail or return a given text per call.

### Evaluation and measurement

- **R-23** The offline set and `scripts/eval_summaries.py` are built as BAC-17 `validation.md` §3–4 says. The script takes the endpoint URL, model and token from the same settings as the server and refuses to run against the mock unless `--mock` is passed (then it only checks the pipeline and reports no scores).
- **R-24** One measured run against a real protected endpoint in `eu-west-1`, synthetic data only: cold-start time, latency per summary (one-call and segmented topics), tokens in and out, and the session's cost, recorded in `validation.md` §5 and in BAC-46's findings. The endpoint is deleted after the run. RAGAS Faithfulness on at least 5 topics is the first data point the issue asks for; the full baseline is BAC-66.

## 6. Answers to BAC-17's contract questions (proposed, for review)

1. **Per-section sources and omitted items (BAC-17 Q1): yes.** `Summary.sections[]` gains `sourceIds: uuid[]` (min 1, each in `sources[].contentItemId`), and `Summary` gains `omittedItemCount: integer ≥ 0`. Both are already stored (BAC-17 R-13); returning them lets BAC-61 show which items back a section and that some weren't summarized. Additive, so existing clients are unaffected. The class diagram's `Summary` gains nothing new as a concept: `sections` and `sources` already exist, and the per-section link is a detail of them; `omittedItemCount` is added as an attribute.
2. **Telling the tiers apart (Q2): no new field.** The dashboard knows which call it made.
3. **Requirement IDs (Q3):** keep `openapi.yaml`'s FR-7/FR-8/FR-9 and add the FR-O/FR-P/FR-Q equivalents next to them in the Summaries descriptions, after checking the FR/NFR spreadsheet in plan step 1. If the spreadsheet maps them differently, the spreadsheet wins and this answer changes.
4. **Deletion wording (Q12): deleted, not stale** (R-14).
5. **Refusal when off (Q13): `403` with new code `SUMMARIES_DISABLED`** (R-8), added to the `code` enum and as a `403` response on all three operations.

## 7. Decisions (proposed, for review)

1. **A marker column on the topic instead of a jobs table or task names** (R-3, R-7). One nullable timestamp gives idempotent `POST`, survives a lost task (timeout), lets the regroup and the sweep find pending rebuilds, and works the same on both queues. Rejected: Cloud Tasks task names, which the local queue lacks and which block a name for about an hour after the task ran. Rejected: a `summary_jobs` table, more schema for the same information.
2. **The regroup queues rebuilds, the delete only marks them** (R-11). The rebuild then sees the new membership and the new topic name. Rejected: queuing from the delete, which builds from a membership the pending regroup is about to change, and whose store step (R-5.5) would then throw it away.
3. **A topic that only gained items keeps its summary, marked stale, and is not rebuilt automatically** (R-11). Every upload would otherwise cost GPU time for every topic it touches. The dashboard shows "new items since this summary" and the user can press rebuild (`POST`). Rejected: automatic rebuild, the `openapi.yaml` description's "rebuilt in the background", which this narrows; the contract text changes with R-14.
4. **In-process rate limits** (R-9). Our Cloud Run service runs with `MAX_INSTANCES=2` (`server/deploy/env`, BAC-54), so a user can reach at most twice the limit; with the allow-list holding only the team, that is enough for the prototype and needs no new storage. Rejected for now: limits counted in PostgreSQL (one more write per request) or Redis (a new service).
5. **`GET` also refused when summaries are off** (R-8). A summary built while a user was on the list would otherwise stay readable after they were removed. Rejected: `GET` always allowed.
6. **The OpenAI-compatible route of the serving stack, not a Hugging Face SDK** (R-17). Both TGI and vLLM serve it, so the model can change without client changes, and `requests` is already installed. Rejected: `huggingface_hub.InferenceClient`, a new dependency with its own retries and logging we would have to check for content.
7. **The job ends without a model call on a stale topic** (R-5.2). A regroup is pending and will queue it again; calling now would waste GPU time on a membership about to change.

## 8. Open questions

1. **Limits** (R-5.7, R-7, R-9, R-17): 270 s job budget, 30-minute request timeout, 10 requests per hour, 60 expands per minute, 120 s read timeout. Starting points; revisit after the measured run (R-24), when the cold-start time is known.
2. **Which model on the test endpoint** (R-24): `gpt-oss-20b` or a Qwen3 ≤ 14B (BAC-46 Q3). Proposed: start with the one whose serving stack supports `response_format` with a JSON schema on the endpoint's default container; record the choice in BAC-46's findings.
3. **Who pays for the measured run** (R-24): about $1–2 on a Hugging Face card (BAC-46 §3, `REVIEW.md` point 6). Needs both students' agreement before step 9.
4. **`MAX_INSTANCES`** (Decision 4): if it is raised above 2, the limits in R-9 are divided by it.
