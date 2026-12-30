import threading
import time
from collections import defaultdict, deque

from app.core.errors import AppError


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window limiter for MVP/single-node dev.
    Replace with Redis-backed limiter in multi-instance production."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, max_requests: int, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            q = self._hits[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= max_requests:
                raise AppError(
                    status_code=429,
                    code="RATE_LIMITED",
                    message="Too many requests. Please wait a moment and try again.",
                    details={"retry_after_seconds": window_seconds},
                )
            q.append(now)

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()


rate_limiter = SlidingWindowRateLimiter()
