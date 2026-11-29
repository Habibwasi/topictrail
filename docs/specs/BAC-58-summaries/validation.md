# BAC-58 – Summaries: validation

How each requirement in `requirement.md` is proven. The BAC-17 tests listed in BAC-17 `validation.md` §2 are part of this issue too: they are written in plan step 3 and are not repeated here. Everything in §2 and §3 runs in CI against `FakeModel` or a local test server; nothing needs a GPU or network (R-21, R-22).

## 1. Spec review

- [ ] Samuel has reviewed the spec pull request, the answers in `requirement.md` §6 and the decisions in §7.
- [ ] Open question 3 (cost of the measured run) agreed before step 9.

## 2. Tests (CI)

### Storage (`test_migrations.py`)

| Test | Requirement |
|---|---|
| Up/down round trip leaves the schema as before; `topics.summary_requested_at` exists after up, not after down | R-1 – R-3 |
| A second summary for the same topic is refused (`UNIQUE (user_id, topic_id)`) | R-1 |
| A summary for another user's topic, and a source row for another user's item, are refused by the same-owner FKs | R-1, R-2 |
| Deleting a topic deletes its summary and its sources; deleting an item deletes only its source row; a negative `source_timestamp_sec` is refused | R-1, R-2 |
| After the job stores a summary, `overview` and `sections` don't contain the fixture's heading or overview bytes in plaintext, and decrypt only with the owner's cipher and the right `(table, id, field)` binding | R-1, R-4 |

### Endpoint client (`test_summary_endpoint.py`)

| Test | Requirement |
|---|---|
| The request body has exactly the keys `model`, `messages`, `response_format`, `temperature`, `max_tokens`; `messages` is `[system, user]`; the header carries `Bearer <token>` | R-17, R-20 |
| `429`, `500`, `503`, a read timeout and a refused connection raise `EndpointUnavailable`; `400`, `401`, `422` raise `EndpointRejected` | R-17 |
| For every error: `str`, `repr`, `args` and `__cause__`/`__context__` contain no request body, response body, URL path or token; captured logs neither | R-19 |
| `http://` URL refused unless the insecure flag is set and the host is `localhost`, `127.0.0.1` or `mock-llm`; switch on with no URL or no token → `ConfigError` at start-up | R-18 |
| There is one `SummaryModel` implementation outside tests, and `runtime` builds it only from the `TOPICTRAIL_SUMMARY_*` settings | R-16 |

### The job (`test_summarize_pg.py`, real PostgreSQL, `FakeModel`)

| Test | Requirement |
|---|---|
| A 3-item topic: one call, a summary stored with `summary_sources` in `S` order, `summary_requested_at` cleared, `modelVersion` = model + `PROMPT_VERSION` | R-5, BAC-17 R-13 |
| **Payload test (BAC-30):** every request `FakeModel` got contains each fixture title and description, the topic name, and none of: any item URL, item or user UUID, `clientItemId`, email, engagement value, `capturedAt`, another topic's titles | R-20, BAC-17 R-1 |
| Users A and B with same-named topics and a marker in B's items: no request for A holds the marker; A's sources are all A's items | BAC-17 R-16 |
| Danish-majority topic → system message names Danish; English-majority and tied → English | R-5.3 |
| Stale topic → no model call, marker still set | R-5.2, Decision 7 |
| A request already answered (marker `NULL`) → no model call | R-5.2 |
| A member is deleted while the fake model "runs" (hook in the fake) → nothing stored, marker still set | R-5.5 |
| The job reads the topic, members and chunks under `topics.lock_user`: while another connection holds the lock, the job waits (`pg_locks` shows it) and reads or sends nothing; so a delete or regroup can't commit between reading the topic's name and its members | R-5.2, BAC-57 R-21b |
| Account marked for deletion with a marker set → `DONE`, no call, no content read, marker cleared | R-5.1 |
| Account marked during the first call (an invalid output that would be retried) → no second call, nothing stored | R-5.1 |
| A member deleted through the API during a failing job of a summarized topic whose marker was set → summary gone, marker still set (new value) | R-5.8, R-11 |
| A failing job (two invalid outputs) while a delete sets the marker again during the run → the new marker survives | R-5.8 |
| Topic deleted before the job → `DONE`, no call | R-5.2 |
| Two invalid outputs → `FAILED`, marker cleared, the earlier summary unchanged | R-5.6, BAC-17 R-12 |
| `503` from the fake → `RETRY`, nothing stored, marker set; then success on retry | R-5.6 |
| Clock past `JOB_BUDGET` before the second segment call → `FAILED reason=budget`, no second call | R-5.7 |
| A second job while one holds the process lock → `RETRY`, no call | R-6 |
| Switch off, or user not on the list, with the marker set → no call, marker cleared | R-5.1, R-8 |
| Captured logs of all the above contain no title, description, topic name, prompt, output or token; the log line has `outcome`, `status`, `elapsed_ms`, `calls`, `omitted` | R-19, BAC-17 R-17 |

### Endpoints (`test_summary_api.py`)

| Test | Requirement |
|---|---|
| Two `POST`s → two `202`s, one job queued; after `SUMMARY_REQUEST_TIMEOUT` a third `POST` queues again | R-7 |
| `POST` for an unknown topic, or another user's topic ID → `404`, nothing queued | R-7 |
| Queue raises → `202`, marker set, the sweep queues it later | R-7, R-12 |
| Unlisted user, and switch off: all three routes → `403 SUMMARIES_DISABLED`; a DB spy records no query on `summaries`, `topics` or `content_items` | R-8, Decision 5 |
| 11th `POST` in an hour and 61st expand in a minute → `429 RATE_LIMITED` with an integer `Retry-After`; another user is unaffected | R-9 |
| `GET` matches `Summary` in `openapi.yaml` (contract test), sources in stored order with current titles and URLs, `sections[].sourceIds` ⊆ `sources`, `omittedItemCount` present | R-10, §6.1 |
| `expand` returns `detail` as each `body`, same everything else; the stored row's bytes are unchanged; no model call | R-10, BAC-17 R-14 |
| `GET`/`expand` with no summary → `404 NOT_FOUND` | R-10 |
| `GET /v1/topics`: `hasSummary` true with a summary (stale or not), false without; one query for the list | R-13 |

### Deletion, regroup, sweep, export

| Test | Requirement |
|---|---|
| Delete a cited item: in the same transaction the summary is gone, `GET` → `404`, `hasSummary` false, marker set | R-11, BAC-17 R-14a |
| Delete a member item the summary doesn't cite: same | R-11 |
| Delete a member of a topic that has no summary, then regroup → no marker on any topic, nothing queued | R-11 |
| Account marked for deletion: neither the regroup nor the sweep queues a summary | R-5.1, R-11, R-12 |
| Delete with `all: true`: no summaries left | R-11 |
| No rebuild is queued by the delete; after the regroup commits, one `summarize_topic` per marked topic is queued, and none for an unlisted user | R-11, Decision 2 |
| Regroup removes a member from a kept topic → summary deleted, marker set; regroup only adds a member → summary kept, `isStale` true, no marker; topic not kept → summary gone by cascade | R-11, Decision 3 |
| Sweep queues a non-stale topic with a marker older than `SUMMARY_REQUEST_TIMEOUT` for an allowed user and resets the marker; skips a stale topic, an unlisted user and an account marked for deletion | R-12 |
| Export contains each summary as `GET` returns it plus `detail` per section, ordered by topic; `formatVersion` 1 | R-15 |

### Mock endpoint (`test_mock_llm.py`)

| Test | Requirement |
|---|---|
| Started on a free port: a segment request built by `prompt.py` gets an output that passes `validate.py`; an overview request gets an overview that passes | R-21 |
| `MOCK_LLM_MODE=invalid` fails validation, `cold` answers `503` for the first N calls, `error` answers `500` | R-21 |
| `eval_summaries.py --mock` runs the pipeline over the fixture set and reports no scores; without `--mock` against a `localhost` URL it refuses | R-23 |

## 3. Manual checks

| Check | Requirement |
|---|---|
| `docker compose up` with the mock: request a summary for a synthetic topic, see `202`, then `GET` returns it; expand works; delete one of its items and see `404` until the regroup and rebuild | R-21, R-11 |
| Code review: no path sends captured content anywhere but `HuggingFaceEndpoint`; no training or dataset export path | R-16, BAC-17 R-16 |
| Hugging Face → Access Tokens: the token used for the run is fine-grained with only "Make calls to Inference Endpoints" for the endpoint's namespace; `gcloud secrets get-iam-policy` on its secret lists only `topictrail-api`; the Cloud Run service YAML holds it as a secret reference; the token is revoked after the run | R-17a |
| The endpoint's settings page: protected access, `eu-west-1`, scale to zero, prefix caching off if the setting exists; screenshot in this folder | R-24, BAC-17 R-16 |

## 4. Definition of done

- [ ] §1 ticked; every row in §2 has a passing test named in this file's last commit.
- [ ] `ruff check`, `ruff format --check`, `pytest` green locally and in CI.
- [ ] `openapi.yaml`, schema diagram and class diagram updated (plan step 1); `test_api_contract.py` green.
- [ ] §3 checks done, with the screenshot.
- [ ] §5 filled in from the measured run, or the report states it was not done.
- [ ] `CHANGELOG.md` (top level and this folder), `OVERVIEW.md`, server README updated.

## 5. Measured run (R-24)

Synthetic data only; endpoint deleted afterwards.

| Date | Model @ revision | Serving stack | Cold start (s) | One-call topic (s) | Segmented topic (s, calls) | Tokens in / out per summary | Session cost | RAGAS Faithfulness (n) |
|---|---|---|---|---|---|---|---|---|
| | | | | | | | | |

## 6. Status (2026-11-29, code PR)

Done and tested in CI: plan steps 1 to 8 and step 10. Every row in §2 has a test in `test_migrations.py`, `test_summary_pure.py`, `test_summary_endpoint.py`, `test_summary_purity.py`, `test_summarize_pg.py`, `test_summary_api.py`, `test_summary_lifecycle_pg.py` or `test_mock_llm.py`, except the `eval_summaries.py --mock` row.

Not done yet:
- Step 9: the offline set (`tests/fixtures/summary_eval/`), `scripts/eval_summaries.py` and its `--mock` test, and the measured run (R-23, R-24, §5). The run needs the test endpoint (BAC-46 §3) and the agreed spend (open question 3).
- §3 manual checks: the `docker compose` run with the mock, and the endpoint settings screenshot.
