"""The job queue (BAC-45 R-7 to R-10, R-21).

`JobQueue.enqueue_embed(user_id, item_id)` is all the API needs. Two implementations:
- `LocalJobQueue` (`TOPICTRAIL_JOB_QUEUE=local`, the default): one background thread in this
  process. For Docker and development. Jobs still queued when the process stops are lost;
  the sweep on start (R-9) queues them again.
- `CloudTasksJobQueue` (`cloudtasks`, production): see `cloud_tasks.py` (step 7).

Payloads are two IDs, never content (R-10).
"""

import logging
import queue as stdlib_queue
import threading
import time
from collections.abc import Callable
from typing import Protocol
from uuid import UUID

from .embed_item import Outcome

log = logging.getLogger("topictrail.jobs")

RunEmbed = Callable[[UUID, UUID], Outcome]


class JobQueue(Protocol):
    def enqueue_embed(self, user_id: UUID, item_id: UUID) -> None:
        """Queue one `embed_item` job. May raise; callers treat that as non-fatal (R-8)."""
        ...


class NoJobQueue:
    """Used when no runner is configured (no database at start-up). Drops the job; the sweep
    queues it once a runner exists."""

    def enqueue_embed(self, user_id: UUID, item_id: UUID) -> None:
        log.warning("job=embed_item outcome=dropped reason=no_job_runner")


class LocalJobQueue:
    """Runs jobs one at a time on a daemon thread. A RETRY outcome is retried up to
    `retries` times, waiting `backoff`, `2 * backoff`, … seconds in between."""

    def __init__(self, run_embed: RunEmbed, *, retries: int = 3, backoff: float = 2.0) -> None:
        self._run_embed = run_embed
        self._retries = retries
        self._backoff = backoff
        self._tasks: stdlib_queue.Queue[Callable[[], object] | None] = stdlib_queue.Queue()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread is None:
            self._thread = threading.Thread(target=self._work, name="topictrail-jobs", daemon=True)
            self._thread.start()

    def stop(self, timeout: float = 5.0) -> None:
        if self._thread is not None:
            self._tasks.put(None)
            self._thread.join(timeout)
            self._thread = None

    def enqueue_embed(self, user_id: UUID, item_id: UUID) -> None:
        self._tasks.put(lambda: self._with_retries(user_id, item_id))

    def call(self, task: Callable[[], object]) -> None:
        """Run any function on the worker thread, e.g. the sweep at start-up."""
        self._tasks.put(task)

    def drain(self) -> None:
        """Block until every queued job has finished (tests)."""
        self._tasks.join()

    def _with_retries(self, user_id: UUID, item_id: UUID) -> Outcome:
        outcome = self._run_embed(user_id, item_id)
        for attempt in range(1, self._retries + 1):
            if outcome is not Outcome.RETRY:
                break
            time.sleep(self._backoff * attempt)
            outcome = self._run_embed(user_id, item_id)
        return outcome

    def _work(self) -> None:
        while True:
            task = self._tasks.get()
            try:
                if task is None:
                    return
                task()
            except Exception as exc:  # never let one task stop the worker; no content logged
                log.error("job=worker outcome=error reason=%s", type(exc).__name__)
            finally:
                self._tasks.task_done()
