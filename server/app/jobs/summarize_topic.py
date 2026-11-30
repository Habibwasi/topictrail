"""The `summarize_topic` job: build one topic's summary (BAC-58 R-5, R-6; BAC-17 plan §2).

1. The switch, the allow-list and the deletion mark, before any content is read (R-5.1, R-8).
2. Read the topic, its members' titles, descriptions and chunk embeddings in one transaction
   under the topic lock, released before any model call. A stale topic waits for its regroup,
   which queues this job again (R-5.2).
3. Segment, call the model per segment, check each output (one retry), and for more than
   one segment make the overview call (BAC-17 R-3, R-12).
4. One write transaction: the topic lock first (BAC-57 R-21d), then check that the topic is
   still fresh and has the same members, then replace the summary and clear the marker.

One summary at a time per process (R-6). Outcomes: DONE (also for a failed summary, which a
retry can't fix: two invalid outputs, a rejected request, the time budget) and RETRY (the
endpoint is waking up or busy, a temporary database or key-service error). Logs carry the
job name, outcome, a fixed reason, the endpoint status, the time and counts; never IDs,
names, titles, prompts or outputs (BAC-17 R-17).
"""

import json
import logging
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID, uuid4

import numpy as np

from ..crypto import CryptoError, KeyEncryptionKeys, KeyServiceUnavailableError, open_user
from ..embedding import vectors as embedding_vectors
from ..repo import summaries as summaries_repo
from ..repo import topics as topics_repo
from ..repo import users as users_repo
from ..summary import endpoint, language, limits, mapping, prompt, segment, validate
from ..topics import vectors
from .embed_item import Connect, Outcome

log = logging.getLogger("topictrail.jobs")

TABLE = "summaries"
ITEMS = "content_items"
CHUNKS = "content_chunks"
TOPICS = "topics"
DIM = 384

_PROCESS_LOCK = threading.Lock()


class _Stop(Exception):
    """End the job. `clear` clears the request marker (the request is answered)."""

    def __init__(self, outcome: str, reason: str, *, clear: bool) -> None:
        self.outcome = outcome
        self.reason = reason
        self.clear = clear


@dataclass
class _Counts:
    calls: int = 0
    omitted: int = 0
    status: int | None = None
    marker: datetime | None = None  # the request marker as read (R-5.8)


@dataclass(frozen=True)
class _Plain:
    item_id: UUID
    score: float
    is_video: bool
    title: str
    description: str | None


def run(
    connect: Connect,
    kek: KeyEncryptionKeys,
    model: endpoint.SummaryModel | None,
    user_id: UUID,
    topic_id: UUID,
    *,
    model_version: str,
    allowed: Callable[[str | None], bool],
    clock: Callable[[], float] = time.monotonic,
    now: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> Outcome:
    started = clock()
    counts = _Counts()
    clear = False
    if not _PROCESS_LOCK.acquire(blocking=False):
        result, reason = "retry", "process_busy"
    else:
        try:
            _run(connect, kek, model, user_id, topic_id, model_version, allowed, clock, now, counts)
            result, reason = "done", "stored"
        except _Stop as stop:
            result, reason, clear = stop.outcome, stop.reason, stop.clear
        except KeyServiceUnavailableError:
            result, reason = "retry", "key_service_unavailable"
        except CryptoError as exc:  # destroyed key, undecryptable data: can't succeed
            result, reason, clear = "failed", type(exc).__name__, True
        except Exception as exc:  # database down or unexpected: retry, Cloud Tasks caps it
            result, reason = "retry", type(exc).__name__
        finally:
            _PROCESS_LOCK.release()
    if clear:
        _clear(connect, user_id, topic_id, counts.marker)
    log.info(
        "job=summarize_topic outcome=%s reason=%s status=%s elapsed_ms=%d calls=%d omitted=%d",
        result,
        reason,
        counts.status,
        (clock() - started) * 1000,
        counts.calls,
        counts.omitted,
    )
    return Outcome.RETRY if result == "retry" else Outcome.DONE


def _run(
    connect: Connect,
    kek: KeyEncryptionKeys,
    model: endpoint.SummaryModel | None,
    user_id: UUID,
    topic_id: UUID,
    model_version: str,
    allowed: Callable[[str | None], bool],
    clock: Callable[[], float],
    now: Callable[[], datetime],
    counts: _Counts,
) -> None:
    started = clock()

    def account_open() -> bool:
        """Checked before each model call: a deletion marked mid-run stops the job (R-5.1)."""
        with connect() as conn:
            return users_repo.firebase_uid(conn, user_id) is not None

    # 1. Allow-list first; an account marked for deletion has no UID here (R-5.1).
    with connect() as conn:
        uid = users_repo.firebase_uid(conn, user_id)
        if model is None or uid is None or not allowed(uid):
            raise _Stop("done", "not_allowed", clear=True)
    # 2. Topic, members and chunks in one transaction under the topic lock, so they come from
    # one membership and one name (R-5.2, BAC-57 R-21b). The lock is gone before any call.
    with connect() as conn, conn.transaction():
        topics_repo.lock_user(conn, user_id)
        if users_repo.firebase_uid(conn, user_id) is None:  # marked since step 1 (R-5.1)
            raise _Stop("done", "not_allowed", clear=True)
        user = users_repo.find_by_id(conn, user_id)
        topic = summaries_repo.topic(conn, user_id, topic_id)
        if user is None or topic is None:
            raise _Stop("done", "topic_missing", clear=False)
        if not topic.requested:
            raise _Stop("done", "not_requested", clear=False)  # another copy answered it
        counts.marker = topic.requested_at
        if topic.is_stale:
            raise _Stop("done", "topic_stale", clear=False)  # the regroup queues it again
        members = summaries_repo.members(conn, user_id, topic_id)
        chunks = summaries_repo.member_chunks(conn, user_id, topic_id, model_version)
    if not members:
        raise _Stop("done", "no_members", clear=True)
    read_ids = frozenset(m.item_id for m in members)

    cipher = open_user(kek, user.id, user.kms_key_name, user.wrapped_data_key)
    name = (
        None
        if topic.name is None
        else cipher.decrypt_str(topic.name, table=TOPICS, row_id=topic_id, field="name")
    )
    plain = [
        _Plain(
            m.item_id,
            m.score,
            m.content_type == "VIDEO",
            cipher.decrypt_str(m.title, table=ITEMS, row_id=m.item_id, field="title") or "",
            cipher.decrypt_str(m.description, table=ITEMS, row_id=m.item_id, field="description"),
        )
        for m in members
    ]
    rows = [
        (
            item_id,
            embedding_vectors.from_bytes(
                cipher.decrypt_bytes(blob, table=CHUNKS, row_id=chunk_id, field="embedding"), DIM
            ),
        )
        for item_id, chunk_id, blob in chunks
    ]
    ids, matrix = vectors.item_vectors(rows)
    vector_of = {item_id: np.asarray(matrix[n]) for n, item_id in enumerate(ids)}

    # 3. Segment and call.
    by_id = {p.item_id: p for p in plain}
    items = [
        segment.Item(
            p.item_id,
            p.score,
            segment.estimate_tokens(
                prompt.source_text(prompt.Source("S0", p.title, p.description))
            ),
            vector_of.get(p.item_id),
        )
        for p in plain
    ]
    label_map = segment.labels(items)
    label_of = {item_id: label for label, item_id in label_map.items()}
    planned = segment.plan(items)
    counts.omitted = len(planned.omitted)
    if planned.omitted:
        log.info("job=summarize_topic omitted=%d", len(planned.omitted))
    lang = language.topic_language(f"{p.title}\n{p.description or ''}" for p in plain)
    calls = len(planned.segments)
    all_texts: list[str] = []
    sections: list[validate.Section] = []
    overview = ""
    for seg in planned.segments:
        sources = [prompt.Source(label_of[i], by_id[i].title, by_id[i].description) for i in seg]
        checks = {
            s.label: validate.SourceCheck(
                prompt.source_text(s), by_id[label_map[s.label]].is_video, s.description
            )
            for s in sources
        }
        all_texts.extend(c.text for c in checks.values())
        least, most = segment.section_limits(calls, len(sources))
        system = prompt.segment_system(lang, least, most)
        user_message = prompt.segment_user(name, sources)
        schema = prompt.segment_schema(least, most)
        output = _call(
            model,
            system,
            user_message,
            schema,
            lambda raw, c=checks, lo=least, hi=most: validate.check_segment(
                raw, c, min_sections=lo, max_sections=hi
            ),
            clock,
            started,
            counts,
            account_open,
        )
        sections.extend(output.sections)
        overview = output.overview
    if calls > 1:
        overview = _call(
            model,
            prompt.overview_system(lang),
            prompt.overview_user(name, [(s.heading, s.body) for s in sections]),
            prompt.OVERVIEW_SCHEMA,
            lambda raw: validate.check_overview(raw, all_texts),
            clock,
            started,
            counts,
            account_open,
        )

    # 4. Map, seal, and write under the topic lock after checking again.
    stored = mapping.to_stored(sections, label_map, len(planned.omitted))
    cited = mapping.cited_sources(sections, label_map)
    summary_id = uuid4()
    sealed_overview = cipher.encrypt_str(overview, table=TABLE, row_id=summary_id, field="overview")
    sealed_sections = cipher.encrypt_str(
        json.dumps(stored, ensure_ascii=False), table=TABLE, row_id=summary_id, field="sections"
    )
    with connect() as conn, conn.transaction():
        topics_repo.lock_user(conn, user_id)
        latest = summaries_repo.topic(conn, user_id, topic_id)
        if users_repo.firebase_uid(conn, user_id) is None:
            raise _Stop("done", "account_deleted", clear=False)  # R-5.1; the cascade cleans up
        if latest is None:
            raise _Stop("done", "topic_missing", clear=False)
        if latest.is_stale or summaries_repo.member_ids(conn, user_id, topic_id) != read_ids:
            raise _Stop("done", "members_changed", clear=False)  # the regroup queues it again
        summaries_repo.store(
            conn,
            user_id,
            topic_id,
            summary_id,
            overview=sealed_overview,  # type: ignore[arg-type]
            sections=sealed_sections,  # type: ignore[arg-type]
            model_version=mapping.model_version(model.name),
            generated_at=now(),
            sources=[
                summaries_repo.SourceRow(c.item_id, c.position, c.timestamp_sec) for c in cited
            ],
        )


def _call(model, system, user, schema, check, clock, started, counts, account_open):
    """One model call with one retry on an invalid output (BAC-17 R-12)."""
    for attempt in (1, 2):
        if clock() - started + endpoint.READ_TIMEOUT > limits.JOB_BUDGET_SECONDS:
            raise _Stop("failed", "budget", clear=True)
        if not account_open():
            raise _Stop("done", "account_deleted", clear=False)  # the cascade removes it all
        counts.calls += 1
        try:
            raw = model.complete(system, user, schema, limits.TEMPERATURE, limits.MAX_OUTPUT_TOKENS)
        except endpoint.EndpointUnavailable as err:
            counts.status = err.status
            raise _Stop("retry", "endpoint_unavailable", clear=False) from None
        except endpoint.EndpointRejected as err:
            counts.status = err.status
            raise _Stop("failed", "endpoint_rejected", clear=True) from None
        counts.status = 200
        try:
            return check(raw)
        except validate.InvalidOutput as err:
            if attempt == 2:
                raise _Stop("failed", f"invalid_{err.reason}", clear=True) from None
            log.info("job=summarize_topic retry=invalid_output reason=%s", err.reason)
    raise AssertionError("unreachable")


def _clear(connect: Connect, user_id: UUID, topic_id: UUID, expected: datetime | None) -> None:
    # Best effort: if this fails, the marker times out and a new request works (R-7). With the
    # value the job read, a marker set again while it ran survives (R-5.8).
    try:
        with connect() as conn, conn.transaction():
            summaries_repo.clear_request(conn, user_id, topic_id, expected)
    except Exception as exc:
        log.warning("job=summarize_topic outcome=clear_failed reason=%s", type(exc).__name__)
