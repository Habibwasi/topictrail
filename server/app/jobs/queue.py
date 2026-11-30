"""The job queue (BAC-45 R-7 to R-10, R-21).

`JobQueue.enqueue_embed(user_id, item_id)` and `enqueue_regroup(user_id)` (BAC-57 R-12) are
all the API needs. Two implementations:
- `LocalJobQueue` (`TOPICTRAIL_JOB_QUEUE=local`, the default): one background thread in this
  process. For Docker and development. Jobs still queued when the process stops are lost;
  the sweep on start (R-9) queues them again.
- `CloudTasksJobQueue` (`cloudtasks`, production): see `cloud_tasks.py` (step 7).

Payloads are IDs, never content (R-10; BAC-57 R-13).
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
RunRegroup = Callable[[UUID], Outcome]
RunSummary = Callable[[UUID, UUID], Outcome]


class JobQueue(Protocol):
    def enqueue_embed(self, user_id: UUID, item_id: UUID) -> None:
        """Queue one `embed_item` job. May raise; callers treat that as non-fatal (R-8)."""
        ...

    def enqueue_regroup(self, user_id: UUID) -> None:
        """Queue a debounced `regroup_topics` job (BAC-57 R-13). May raise; non-fatal."""
        ...

    def enqueue_summary(self, user_id: UUID, topic_id: UUID) -> None:
        """Queue one `summarize_topic` job (BAC-58 R-7, R-11, R-12). May raise; non-fatal:
        the request marker stays set and the sweep queues it again."""
        ...


class NoJobQueue:
    """Used when no runner is configured (no database at start-up). Drops the job; the sweep
    queues it once a runner exists."""

    def enqueue_embed(self, user_id: UUID, item_id: UUID) -> None:
        log.warning("job=embed_item outcome=dropped reason=no_job_runner")

    def enqueue_regroup(self, user_id: UUID) -> None:
        log.warning("job=regroup_topics outcome=dropped reason=no_job_runner")

    def enqueue_summary(self, user_id: UUID, topic_id: UUID) -> None:
        log.warning("job=summarize_topic outcome=dropped reason=no_job_runner")


class LocalJobQueue:
    """Runs jobs one at a time on a daemon thread. A RETRY outcome is retried up to
    `retries` times, waiting `backoff`, `2 * backoff`, … seconds in between.

    A regroup waits `regroup_delay` seconds on a timer before it joins the queue, and a user
    has at most one pending timer, so a burst of triggers runs one regroup (BAC-57 R-13). The
    timer is cleared when the regroup starts, so a trigger during the run queues another.
    """

    def __init__(
        self,
        run_embed: RunEmbed,
        *,
        run_regroup: RunRegroup | None = None,
        run_summary: RunSummary | None = None,
        regroup_delay: float = 60.0,
        retries: int = 3,
        backoff: float = 2.0,
    ) -> None:
        self._run_embed = run_embed
        self._run_regroup = run_regroup
        self._run_summary = run_summary
        self._regroup_delay = regroup_delay
        self._retries = retries
        self._backoff = backoff
        self._tasks: stdlib_queue.Queue[Callable[[], object] | None] = stdlib_queue.Queue()
        self._thread: threading.Thread | None = None
        self._timers: dict[UUID, threading.Timer] = {}
        self._timers_lock = threading.Lock()

    def start(self) -> None:
        if self._thread is None:
            self._thread = threading.Thread(target=self._work, name="topictrail-jobs", daemon=True)
            self._thread.start()

    def stop(self, timeout: float = 5.0) -> None:
        with self._timers_lock:
            for timer in self._timers.values():
                timer.cancel()
            self._timers.clear()
        if self._thread is not None:
            self._tasks.put(None)
            self._thread.join(timeout)
            self._thread = None

    def enqueue_embed(self, user_id: UUID, item_id: UUID) -> None:
        self._tasks.put(lambda: self._with_retries(lambda: self._run_embed(user_id, item_id)))

    def enqueue_regroup(self, user_id: UUID) -> None:
        if self._run_regroup is None:
            return
        with self._timers_lock:
            if user_id in self._timers:
                return  # one pending regroup per user (R-13)
            timer = threading.Timer(self._regroup_delay, self._tasks.put, [self._regroup(user_id)])
            timer.daemon = True
            self._timers[user_id] = timer
        timer.start()

    def enqueue_summary(self, user_id: UUID, topic_id: UUID) -> None:
        run = self._run_summary
        if run is None:
            return
        self._tasks.put(lambda: self._with_retries(lambda: run(user_id, topic_id)))

    def pending_regroups(self) -> int:
        with self._timers_lock:
            return len(self._timers)

    def _regroup(self, user_id: UUID) -> Callable[[], object]:
        run = self._run_regroup
        assert run is not None

        def task() -> Outcome:
            with self._timers_lock:
                self._timers.pop(user_id, None)
            return self._with_retries(lambda: run(user_id))

        return task

    def call(self, task: Callable[[], object]) -> None:
        """Run any function on the worker thread, e.g. the sweep at start-up."""
        self._tasks.put(task)

    def drain(self) -> None:
        """Block until every queued job has finished (tests)."""
        self._tasks.join()

    def _with_retries(self, job: Callable[[], Outcome]) -> Outcome:
        outcome = job()
        for attempt in range(1, self._retries + 1):
            if outcome is not Outcome.RETRY:
                break
            time.sleep(self._backoff * attempt)
            outcome = job()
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
