"""Per-user rate limits in process memory (BAC-81 R-1 to R-5; BAC-58 R-9 uses the same class).

A sliding window per (limit, user): at most `limit` hits in the last `window` seconds. With
`MAX_INSTANCES=2` a user can reach at most twice the limit across instances, which is enough
while sign-up is limited to the team (BAC-42 R-19). Keys are user IDs; nothing else is kept.
"""

import math
import threading
import time
from collections import deque
from collections.abc import Callable
from uuid import UUID

from .problems import ApiError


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
                cutoff = now - self.window
                for idle in [k for k, v in self._hits.items() if not v or v[-1] <= cutoff]:
                    del self._hits[idle]
            return None

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


def enforce(window: SlidingWindow, user_id: UUID) -> None:
    """`429 RATE_LIMITED` with `Retry-After` once the user is over the window's limit (R-4)."""
    wait = window.hit(user_id)
    if wait is not None:
        raise ApiError(429, "RATE_LIMITED", headers={"Retry-After": str(wait)})


UPLOADS = SlidingWindow(60, 60.0)  # POST /v1/sync/items: 60 per minute (R-1)
SEARCHES = SlidingWindow(30, 60.0)  # GET /v1/items with `q`: 30 per minute (R-2)
EXPORTS = SlidingWindow(10, 3600.0)  # GET /v1/export: 10 per hour (R-3)
SUMMARY_REQUESTS = SlidingWindow(10, 3600.0)  # POST …/summary: 10 per hour (BAC-58 R-9)
SUMMARY_EXPANDS = SlidingWindow(60, 60.0)  # POST …/summary/expand: 60 per minute (BAC-58 R-9)
ALL = (UPLOADS, SEARCHES, EXPORTS, SUMMARY_REQUESTS, SUMMARY_EXPANDS)
