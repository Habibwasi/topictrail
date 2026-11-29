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
from . import embed_item, regroup_topics, sweep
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
    return regroup_topics.run(
        _pool().connection,
        config.get_kek(),
        user_id,
        model_version=MODEL_VERSION,
        algorithm=config.topic_algorithm(),
    )


def run_sweep() -> int:
    return sweep.run(_pool().connection, _queue, MODEL_VERSION)


def start() -> None:
    global _queue, _tasks_settings
    if config.job_queue_kind() == "cloudtasks":
        _tasks_settings = CloudTasksSettings.from_env()
        _queue = CloudTasksJobQueue(_tasks_settings, regroup_delay=config.regroup_delay())
        return
    if db.open_pool() is None:
        log.warning("job=runtime outcome=no_runner reason=no_database")
        return
    local = LocalJobQueue(run_embed, run_regroup=run_regroup, regroup_delay=config.regroup_delay())
    local.start()
    _queue = local
    local.call(run_sweep)


def stop() -> None:
    global _queue, _tasks_settings
    if isinstance(_queue, LocalJobQueue):
        _queue.stop()
    _queue = NoJobQueue()
    _tasks_settings = None
