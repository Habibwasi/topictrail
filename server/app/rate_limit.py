"""Per-user rate limits in process memory (BAC-58 R-9, Decision 4).

A sliding window per (limit, user): at most `limit` hits in the last `window` seconds. With
`MAX_INSTANCES=2` a user can reach at most twice the limit across instances, which is enough
while only the team's accounts may use summaries. Keys are user IDs; nothing else is kept.
"""

import math
import threading
import time
from collections import deque
from collections.abc import Callable
from uuid import UUID


class SlidingWindow:
    def __init__(
        self, limit: int, window: float, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self.limit = limit
        self.window = window
        self._clock = clock
        self._hits: dict[UUID, deque[float]] = {}
        self._lock = threading.Lock()

    def hit(self, key: UUID) -> int | None:
        """Count one hit. Returns None if allowed, else the seconds until the next is allowed
        (for `Retry-After`, at least 1)."""
        now = self._clock()
        with self._lock:
            hits = self._hits.setdefault(key, deque())
            while hits and hits[0] <= now - self.window:
                hits.popleft()
            if len(hits) >= self.limit:
                return max(1, math.ceil(hits[0] + self.window - now))
            hits.append(now)
            if len(self._hits) > 10_000:  # forget idle users so the dict can't grow forever
                for idle in [k for k, v in self._hits.items() if not v]:
                    del self._hits[idle]
            return None

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


SUMMARY_REQUESTS = SlidingWindow(10, 3600.0)  # POST …/summary: 10 per hour
SUMMARY_EXPANDS = SlidingWindow(60, 60.0)  # POST …/summary/expand: 60 per minute
