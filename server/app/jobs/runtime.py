"""Starts and stops this process's job queue, and hands it to the API (BAC-45 R-21, R-23).

- `local`: a `LocalJobQueue` worker thread runs the jobs; the sweep runs once at start-up.
- `cloudtasks`: jobs go to Cloud Tasks, which calls `/internal/jobs/*` (`routes.py`); the
  sweep runs when Cloud Scheduler calls its endpoint (BAC-54).
"""

import logging
from uuid import UUID

from .. import config, db
from ..embedding.version import MODEL_VERSION
from ..problems import ApiError
from . import embed_item, regroup_topics, summarize_topic, sweep
from .cloud_tasks import CloudTasksJobQueue, CloudTasksSettings
from .queue import JobQueue, LocalJobQueue, NoJobQueue

log = logging.getLogger("topictrail.jobs")

_queue: JobQueue = NoJobQueue()
_tasks_settings: CloudTasksSettings | None = None


def get_queue() -> JobQueue:
    """FastAPI dependency: the queue the upload route hands new items to."""
    return _queue


def tasks_settings() -> CloudTasksSettings:
    if _tasks_settings is None:
        raise ApiError(503, "UNAVAILABLE", "The job runner is not configured")
    return _tasks_settings


def _embedder():
    # Imported here so API-only processes never import ONNX Runtime or load the model (R-23).
    from ..embedding.model import get_embedder

    return get_embedder()


def _pool():
    pool = db.open_pool()
    if pool is None:
        raise ApiError(503, "UNAVAILABLE", "Database is not configured")
    return pool


def _regroup_after_embed(user_id: UUID) -> None:
    """BAC-57 R-12: the embed job stored chunks, so the user's topics may change."""
    _queue.enqueue_regroup(user_id)


def run_embed(user_id: UUID, item_id: UUID) -> embed_item.Outcome:
    return embed_item.run(
        _pool().connection,
        config.get_kek(),
        _embedder,
        user_id,
        item_id,
        on_stored=_regroup_after_embed,
    )


def run_regroup(user_id: UUID) -> embed_item.Outcome:
    outcome = regroup_topics.run(
        _pool().connection,
        config.get_kek(),
        user_id,
        model_version=MODEL_VERSION,
        algorithm=config.topic_algorithm(),
    )
    if outcome is embed_item.Outcome.DONE:
        queue_requested_summaries(user_id)
    return outcome


def queue_requested_summaries(user_id: UUID) -> int:
    """BAC-58 R-11: after a regroup commits, queue the user's fresh topics that want a
    summary, if the user is allowed. A queue error is left to the sweep (R-12)."""
    from ..repo import summaries as summaries_repo
    from ..repo import users as users_repo

    try:
        with _pool().connection() as conn:
            if not config.summaries_allowed(users_repo.firebase_uid(conn, user_id)):
                return 0
            topic_ids = summaries_repo.requested_topics(conn, user_id)
    except Exception as exc:  # never fail the regroup that already committed
        log.error("job=regroup_topics outcome=summary_lookup_failed reason=%s", type(exc).__name__)
        return 0
    queued = 0
    for topic_id in topic_ids:
        try:
            _queue.enqueue_summary(user_id, topic_id)
            queued += 1
        except Exception as exc:
            log.error(
                "job=regroup_topics outcome=summary_enqueue_failed reason=%s", type(exc).__name__
            )
            break
    return queued


def run_summary(user_id: UUID, topic_id: UUID) -> embed_item.Outcome:
    return summarize_topic.run(
        _pool().connection,
        config.get_kek(),
        config.summary_model(),
        user_id,
        topic_id,
        model_version=MODEL_VERSION,
        allowed=config.summaries_allowed,
    )


def run_sweep() -> int:
    return sweep.run(
        _pool().connection, _queue, MODEL_VERSION, summaries_allowed=config.summaries_allowed
    )


def start() -> None:
    global _queue, _tasks_settings
    config.summary_model()  # BAC-58 R-18: a broken summary setting stops start-up
    if config.job_queue_kind() == "cloudtasks":
        _tasks_settings = CloudTasksSettings.from_env()
        _queue = CloudTasksJobQueue(_tasks_settings, regroup_delay=config.regroup_delay())
        return
    if db.open_pool() is None:
        log.warning("job=runtime outcome=no_runner reason=no_database")
        return
    local = LocalJobQueue(
        run_embed,
        run_regroup=run_regroup,
        run_summary=run_summary,
        regroup_delay=config.regroup_delay(),
    )
    local.start()
    _queue = local
    local.call(run_sweep)


def stop() -> None:
    global _queue, _tasks_settings
    if isinstance(_queue, LocalJobQueue):
        _queue.stop()
    _queue = NoJobQueue()
    _tasks_settings = None
