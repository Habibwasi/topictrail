"""The `regroup_topics` job: group one user's items into topics (BAC-57 R-4 to R-20a).

1. Read the input (items with current chunks, at most `MAX_ITEMS`), holding no transaction.
2. Fingerprint it; if it matches the last successful run and no topic is stale, stop (R-15).
3. Cluster and name outside any transaction (UMAP and HDBSCAN take seconds).
4. One write transaction: the per-user lock first, then the check again (another copy may
   have written, or an item changed meanwhile and queued its own regroup), then the write.

One regroup at a time per process (R-20a): two of them beside the e5 model don't fit in
2 GiB. Logs carry the job name, outcome, a fixed reason, counts and the duration; never IDs,
names, titles or vectors (R-25).
"""

import logging
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime
from uuid import UUID, uuid4

import numpy as np

from ..crypto import (
    CryptoError,
    KeyEncryptionKeys,
    KeyServiceUnavailableError,
    UserCipher,
    open_user,
)
from ..embedding import vectors as embedding_vectors
from ..repo import summaries as summaries_repo
from ..repo import topics as topics_repo
from ..repo import users as users_repo
from ..topics import fingerprint, matching, naming, vectors
from ..topics.grouping import Grouping
from ..topics.version import MAX_ITEMS, MIN_ITEMS, TOPICS_VERSION
from .embed_item import Connect, Outcome

log = logging.getLogger("topictrail.jobs")

TABLE = "topics"
CHUNKS = "content_chunks"
ITEMS = "content_items"
DIM = 384

_PROCESS_LOCK = threading.Lock()


class _Done(Exception):
    def __init__(self, reason: str) -> None:
        self.reason = reason


class _Retry(Exception):
    def __init__(self, reason: str) -> None:
        self.reason = reason


class _Counts:
    def __init__(self) -> None:
        self.items = 0
        self.topics = 0
        self.outliers = 0


def run(
    connect: Connect,
    kek: KeyEncryptionKeys,
    user_id: UUID,
    *,
    model_version: str,
    algorithm: str,
    now: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> Outcome:
    started = time.monotonic()
    counts = _Counts()
    if not _PROCESS_LOCK.acquire(blocking=False):
        outcome, reason = Outcome.RETRY, "process_busy"
    else:
        try:
            reason = _run(connect, kek, user_id, model_version, algorithm, now, counts)
            outcome = Outcome.DONE
        except _Done as done:
            outcome, reason = Outcome.DONE, done.reason
        except _Retry as retry:
            outcome, reason = Outcome.RETRY, retry.reason
        except KeyServiceUnavailableError:
            outcome, reason = Outcome.RETRY, "key_service_unavailable"
        except CryptoError as exc:  # destroyed key, undecryptable data: can't succeed
            outcome, reason = Outcome.DONE, type(exc).__name__
            _mark_skipped(connect, user_id)
        except Exception as exc:  # database down or unexpected: retry, Cloud Tasks caps it
            outcome, reason = Outcome.RETRY, type(exc).__name__
        finally:
            _PROCESS_LOCK.release()
    log.info(
        "job=regroup_topics outcome=%s reason=%s items=%d topics=%d outliers=%d duration_ms=%d",
        outcome.value,
        reason,
        counts.items,
        counts.topics,
        counts.outliers,
        (time.monotonic() - started) * 1000,
    )
    return outcome


def _run(
    connect: Connect,
    kek: KeyEncryptionKeys,
    user_id: UUID,
    model_version: str,
    algorithm: str,
    now: Callable[[], datetime],
    counts: _Counts,
) -> str:
    # 1. Read, with no transaction held afterwards.
    with connect() as conn:
        user = users_repo.find_by_id(conn, user_id)
        if user is None:
            raise _Done("user_missing")
        eligible = topics_repo.eligible_count(conn, user_id, model_version)
        chunks = topics_repo.input_chunks(
            conn, user_id, model_version, MAX_ITEMS, with_embeddings=True
        )
        item_ids = sorted({c.item_id for c in chunks})
        texts = topics_repo.item_texts(conn, user_id, item_ids)
        before = topics_repo.state(conn, user_id)
    if eligible > MAX_ITEMS:
        log.info("job=regroup_topics cap_applied=true eligible=%d grouped=%d", eligible, MAX_ITEMS)
    counts.items = len(item_ids)

    # 2. Fingerprint; stop if nothing changed.
    cipher = open_user(kek, user.id, user.kms_key_name, user.wrapped_data_key)
    wanted = _fingerprint(cipher, chunks, algorithm, model_version)
    if wanted == before.built_version and not before.any_stale:
        return "unchanged"

    # 3. Cluster and name, outside any transaction.
    planned: list[topics_repo.NewTopic] = []
    if len(item_ids) >= MIN_ITEMS:
        grouping = _group(cipher, chunks, algorithm)
        counts.outliers = len(grouping.unassigned)
        if counts.outliers * 2 > len(item_ids):
            log.info(
                "job=regroup_topics many_outliers=true items=%d outliers=%d",
                len(item_ids),
                counts.outliers,
            )
        planned = _plan(cipher, grouping, texts, before.members)
    counts.topics = len(planned)

    # 4. Write under the per-user lock, after checking again.
    with connect() as conn, conn.transaction():
        topics_repo.lock_user(conn, user_id)
        latest = topics_repo.state(conn, user_id)
        if latest.built_version == wanted and not latest.any_stale:
            return "another_copy"
        current = topics_repo.input_chunks(
            conn, user_id, model_version, MAX_ITEMS, with_embeddings=False
        )
        if _fingerprint(cipher, current, algorithm, model_version) != wanted:
            return "input_changed"  # that change queued its own regroup (R-12)
        live = set(latest.members)
        planned = [t if not t.keep or t.id in live else _renew(cipher, t) for t in planned]
        _summaries_follow(conn, user_id, latest.members, planned)
        topics_repo.write(
            conn,
            user_id,
            planned,
            algorithm=algorithm,
            algorithm_version=TOPICS_VERSION,
            built_version=wanted,
            now=now(),
        )
    return "written" if planned else "no_topics"


def _summaries_follow(
    conn, user_id: UUID, old: dict[UUID, frozenset[UUID]], planned: list[topics_repo.NewTopic]
) -> None:
    """BAC-58 R-11 (BAC-17 R-14a): a kept topic that loses a member loses its summary and
    wants a rebuild; one that only gains members keeps it, marked stale. A topic that isn't
    kept loses its summary with the topic (cascade)."""
    lost, gained = [], []
    for topic in planned:
        if not topic.keep or topic.id not in old:
            continue
        before = old[topic.id]
        after = frozenset(item_id for item_id, _ in topic.members)
        if before - after:
            lost.append(topic.id)
        elif after - before:
            gained.append(topic.id)
    summaries_repo.delete_for_topics(conn, user_id, lost)
    summaries_repo.mark_stale(conn, user_id, gained)


def _fingerprint(
    cipher: UserCipher, chunks: list[topics_repo.InputChunk], algorithm: str, model_version: str
) -> str:
    per_item: dict[UUID, list[str]] = {}
    for chunk in chunks:
        per_item.setdefault(chunk.item_id, []).append(chunk.content_fingerprint)
    return fingerprint.compute(
        cipher.mac,
        per_item,
        algorithm=algorithm,
        topics_version=TOPICS_VERSION,
        model_version=model_version,
    )


def _group(cipher: UserCipher, chunks: list[topics_repo.InputChunk], algorithm: str) -> Grouping:
    rows = []
    for chunk in chunks:
        plain = cipher.decrypt_bytes(
            chunk.embedding, table=CHUNKS, row_id=chunk.chunk_id, field="embedding"
        )
        rows.append((chunk.item_id, embedding_vectors.from_bytes(plain, DIM)))  # type: ignore[arg-type]
    ids, matrix = vectors.item_vectors(rows)
    matrix = np.asarray(matrix)
    if algorithm == "kmeans":
        from ..topics import kmeans

        return kmeans.group(ids, matrix)
    from ..topics import bertopic

    return bertopic.group(ids, matrix)


def _plan(
    cipher: UserCipher,
    grouping: Grouping,
    texts: dict[UUID, tuple[bytes, bytes | None]],
    old: dict[UUID, frozenset[UUID]],
) -> list[topics_repo.NewTopic]:
    docs = [[_text(cipher, item_id, texts) for item_id, _ in c.members] for c in grouping.clusters]
    names = naming.name_all(docs)
    matched = matching.match(old, [c.item_ids for c in grouping.clusters])
    planned = []
    for cluster, name, old_id in zip(grouping.clusters, names, matched, strict=True):
        topic_id = old_id or uuid4()
        sealed = cipher.encrypt_str(name, table=TABLE, row_id=topic_id, field="name")
        planned.append(topics_repo.NewTopic(topic_id, sealed, cluster.members, old_id is not None))  # type: ignore[arg-type]
    return planned


def _renew(cipher: UserCipher, topic: topics_repo.NewTopic) -> topics_repo.NewTopic:
    """The matched topic was deleted meanwhile: write it as a new one (name sealed anew)."""
    name = cipher.decrypt_str(topic.name, table=TABLE, row_id=topic.id, field="name")
    topic_id = uuid4()
    sealed = cipher.encrypt_str(name, table=TABLE, row_id=topic_id, field="name")
    return topics_repo.NewTopic(topic_id, sealed, topic.members, False)  # type: ignore[arg-type]


def _text(cipher: UserCipher, item_id: UUID, texts: dict[UUID, tuple[bytes, bytes | None]]) -> str:
    """Title and description for naming; an item that fails to decrypt adds no terms (R-5)."""
    stored = texts.get(item_id)
    if stored is None:
        return ""
    try:
        title = cipher.decrypt_str(stored[0], table=ITEMS, row_id=item_id, field="title") or ""
        description = (
            cipher.decrypt_str(stored[1], table=ITEMS, row_id=item_id, field="description") or ""
        )
    except CryptoError:
        return ""
    return f"{title}\n{description}"


def _mark_skipped(connect: Connect, user_id: UUID) -> None:
    # Best effort: if this fails, the sweep queues the user again and the job ends the same way.
    try:
        with connect() as conn, conn.transaction():
            topics_repo.mark_skipped(conn, user_id, TOPICS_VERSION)
    except Exception as exc:
        log.warning("job=regroup_topics outcome=mark_failed reason=%s", type(exc).__name__)
