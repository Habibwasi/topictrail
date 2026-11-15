"""Starts and stops this process's job queue, and hands it to the API (BAC-45 R-21, R-23)."""

import logging
from uuid import UUID

from .. import config, db
from ..embedding.version import MODEL_VERSION
from . import embed_item, sweep
from .queue import JobQueue, LocalJobQueue, NoJobQueue

log = logging.getLogger("topictrail.jobs")

_queue: JobQueue = NoJobQueue()


def get_queue() -> JobQueue:
    """FastAPI dependency: the queue the upload route hands new items to."""
    return _queue


def _embedder():
    # Imported here so API-only processes never import ONNX Runtime or load the model (R-23).
    from ..embedding.model import get_embedder

    return get_embedder()


def start() -> None:
    global _queue
    kind = config.job_queue_kind()
    if kind == "local":
        pool = db.open_pool()
        if pool is None:
            log.warning("job=runtime outcome=no_runner reason=no_database")
            return

        def run_embed(user_id: UUID, item_id: UUID) -> embed_item.Outcome:
            return embed_item.run(pool.connection, config.get_kek(), _embedder, user_id, item_id)

        local = LocalJobQueue(run_embed)
        local.start()
        local.call(lambda: sweep.run(pool.connection, local, MODEL_VERSION))
        _queue = local
    else:
        raise NotImplementedError("the Cloud Tasks queue comes in BAC-45 step 7")


def stop() -> None:
    global _queue
    if isinstance(_queue, LocalJobQueue):
        _queue.stop()
    _queue = NoJobQueue()
