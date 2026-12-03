# BAC-58 – Summaries: plan

Requirements: `requirement.md` (R-1 … R-24) and BAC-17 `requirement.md` (applied unchanged). Proof: `validation.md`.
Estimate: 10 points (about 16 h). Each step ends with `ruff check`, `ruff format --check` and `pytest` green.
Branches: this spec on `habib/bac-58-summaries-spec`; the code on `habib/bac-58-summaries-code`, stacked on it.

## 1. Target layout

```
server/
  migrations/008_summaries.up.sql / .down.sql   R-1, R-2, R-3
  app/summary/                     pure, no DB/network/job imports (BAC-17 R-23)
    __init__.py
    limits.py        budget, MAX_CALLS, temperature, copied-run limit, JOB_BUDGET   R-5.4, R-5.7
    language.py      en/da by stop words (reuses app/topics/naming stop lists)    R-5.3
    prompt.py        PROMPT_VERSION, system message, <topic>/<source>, escaping    BAC-17 R-5, R-6
    segment.py       token estimate, k-means, split, cap, section limits           BAC-17 R-3, R-4, R-8
    validate.py      schema, citations, timestamps, words, links, copied runs      BAC-17 R-10, R-12
    mapping.py       output → stored JSON → Summary / expanded Summary / export    BAC-17 R-13, R-14; R-10, R-15
    endpoint.py      SummaryModel, HuggingFaceEndpoint, FakeModel, errors          R-16 – R-20, R-22
    mock_output.py   the deterministic valid output (shared by FakeModel and mock_llm)   R-21, R-22
  app/repo/summaries.py            SQL: store, read, delete for topics, markers, hasSummary   R-1 – R-3, R-7, R-11 – R-13
  app/jobs/summarize_topic.py      the job, the process lock                               R-5, R-6
  app/jobs/queue.py, cloud_tasks.py   enqueue_summary (no debounce; dispatchDeadline 300 s)  R-5.7, R-7
  app/jobs/routes.py               POST /internal/jobs/summarize-topic                      R-5
  app/jobs/runtime.py              run_summary; wires the model from config                 R-16, R-18
  app/jobs/sweep.py                summary part of the sweep                                R-12
  app/jobs/regroup_topics.py, app/repo/topics.py   summary handling in write(); queue after commit   R-11
  app/services/derived.py          delete summaries of topics that lost members             R-11, R-14
  app/services/summary_service.py  switch, allow-list, request, get, expand                 R-7 – R-10
  app/api/summary_routes.py        the three routes                                         R-7 – R-10
  app/rate_limit.py                in-process sliding window per user and route            R-9
  app/config.py                    TOPICTRAIL_SUMMARIES_ENABLED, _SUMMARY_ALLOWLIST, _SUMMARY_ENDPOINT_URL,
                                   _SUMMARY_TOKEN, _SUMMARY_MODEL, _SUMMARY_ALLOW_INSECURE   R-8, R-17, R-18
  app/api/browse_routes.py / json_shapes.py   hasSummary                                   R-13
  app/api/export_json.py           summaries                                                R-15
  app/problems.py                  SUMMARIES_DISABLED                                       R-8
  scripts/mock_llm.py              mock endpoint for Docker                                 R-21
  scripts/eval_summaries.py        track 1 metrics                                          R-23
  tests/fixtures/summary_eval/     offline set (BAC-17 validation §3)                       R-23
  tests/test_summary_*.py, test_summarize_pg.py, test_summary_api.py
compose.yaml                       mock-llm service; server env for it                       R-21
docs/design/api/openapi.yaml       sourceIds, omittedItemCount, 403 SUMMARIES_DISABLED, Deleting text,
                                   hasSummary text, isStale on gain, FR IDs                  §6, R-14
docs/design/diagrams/TopicTrail_Data_Schema_WebApp.drawio   summaries columns, position, summary_requested_at
docs/design/diagrams/TopicTrail_ClassDiagram_Simplified_WebApp_v3.drawio   Summary.omittedItemCount
server/README.md                   "Summaries (BAC-58)" section
```

## 2. Steps

### Step 1 – Contract and diagrams (1.5 h)
§6 answers: check the FR/NFR spreadsheet for FR-7/8/9 vs. FR-O/P/Q first (§6.3). Then `openapi.yaml`: `sections[].sourceIds`, `omittedItemCount`, `403 SUMMARIES_DISABLED` on the three operations and in the `code` enum, the *Deleting* text (R-14), `Topic.hasSummary` and `isStale` texts (Decision 3), the Summaries tag no longer "planned". Schema diagram: `summaries` columns as R-1, `summary_sources.position`, `topics.summaryRequestedAt` (storage-only). Class diagram: `Summary.omittedItemCount`. `test_api_contract.py` stays green.

### Step 2 – Migration 008, test first (1 h)
R-1 – R-3. `test_migrations.py`: round trip; one summary per topic; same-owner FKs refuse another user's topic or item; deleting a topic deletes its summary and sources; deleting an item deletes its `summary_sources` row; `source_timestamp_sec` check.

### Step 3 – Pure modules, test first (4 h)
BAC-17 R-1 – R-13 and R-5.3. In this order, each with its tests from `validation.md` §2: `limits`, `language`, `prompt`, `segment`, `validate`, `mock_output`, `mapping`. Pure tests run without a database. A purity test (like `test_search_purity.py`) checks `app/summary/` imports no `psycopg`, `requests` (except `endpoint.py`), or `app.jobs`.

### Step 4 – Endpoint client and fake (1.5 h)
R-16 – R-20, R-22. `HuggingFaceEndpoint` tested against a local `http.server` in the test (no network): request body fields exactly as R-20; `Authorization` header present; status mapping to the two errors; timeouts; an exception's `str`, `repr` and `__cause__` contain no body, path or token; captured logs neither.

### Step 5 – The job (3 h)
R-5, R-6. `test_summarize_pg.py` with `FakeModel`: the full path stores an encrypted summary with sources; payload captured by the fake holds no URL, ID or engagement value (the BAC-30 test); stale topic → no call; membership changed during the call → nothing stored; two invalid outputs → `FAILED`, old summary kept; `503` → `RETRY`; budget; the process lock; allow-list in the job.

### Step 6 – Endpoints, queueing, rate limits (2 h)
R-7 – R-10, R-13. `summary_service`, `summary_routes`, `rate_limit`, `enqueue_summary` on both queues, internal route, `hasSummary`. `test_summary_api.py`: `202` and one queued job for two `POST`s; timeout re-queues; `403` before any read for an unlisted user (a DB spy shows no query); `429` with `Retry-After`; `GET`/`expand` shapes against the contract; `404`s; another user's topic ID → `404`.

### Step 7 – Deletion, regroup, sweep, export (2 h)
R-11, R-12, R-14, R-15. Tests: delete a cited item, an uncited member, `ALL`; regroup that removes a member vs. only adds one; rebuild queued after the regroup commit and only for allowed users; sweep picks up an old marker; export lists summaries with `detail`.

### Step 8 – Mock endpoint and Docker (0.5 h)
R-21. `scripts/mock_llm.py`, `compose.yaml` service `mock-llm`, README. Run `docker compose up`, request a summary for a synthetic topic from the dashboard dev build or `curl`, see it stored.

### Step 9 – Offline set, eval script, measured run (needs BAC-46 §3 and open question 3) (2 h + run)
R-23, R-24. Build `summary_eval/` and `eval_summaries.py` (BAC-17 validation §3–4), `--mock` path tested in CI. Then: create the protected endpoint in `eu-west-1`, run the set, record latency, tokens, cost and RAGAS Faithfulness on ≥ 5 topics, delete the endpoint. Record results here and in `BAC-46-findings.md` §3.

### Step 10 – Docs (0.5 h)
Server README section, `OVERVIEW.md` to-dos (BAC-66 run, report wording R-14), both changelogs.

## 3. Risks

| Risk | What we do |
|---|---|
| The endpoint's container doesn't support `response_format` with a JSON schema | BAC-17 R-11 allows sending without it; the validator (R-12) still checks, and the retry costs one more call. Record which stack and version was used. |
| Cold start longer than Cloud Tasks' retries (5 attempts, back-off up to 300 s) | The marker stays set (R-5.6 clears it only on `FAILED`); the sweep re-queues after 30 min (R-12). Measured in step 9. |
| 8 segment calls don't fit in 270 s | Lower `MAX_CALLS` after step 9 (R-5.7). |
| BAC-46's endpoint run slips past the 2026-12-10 hand-in | Steps 1–8 don't depend on it; the report then states the measurement as not done. |
