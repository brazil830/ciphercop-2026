"""Background worker: runs pipelines and the drone simulation off the request thread.
WORKERS_INLINE=true (tests) runs them synchronously instead."""
import logging
import threading
from concurrent.futures import Future, ThreadPoolExecutor, wait
from typing import Callable

from app.core.config import get_settings

logger = logging.getLogger("app.workers")
_executor: ThreadPoolExecutor | None = None
_futures: set[Future] = set()
_lock = threading.Lock()


def _safe(fn: Callable, args: tuple) -> None:
    try:
        fn(*args)
    except Exception:
        logger.exception("background job failed", extra={"job": getattr(fn, "__name__", "job")})


def submit(fn: Callable, *args) -> None:
    global _executor
    if get_settings().workers_inline:
        _safe(fn, args)
        return
    with _lock:
        if _executor is None:
            _executor = ThreadPoolExecutor(max_workers=4, thread_name_prefix="ciphercop-worker")
        fut = _executor.submit(_safe, fn, args)
        _futures.add(fut)
        fut.add_done_callback(lambda f: _futures.discard(f))


def drain(timeout: float = 30.0) -> bool:
    """Wait for queued jobs (used by tests). Returns True when idle."""
    with _lock:
        pending = list(_futures)
    done, not_done = wait(pending, timeout=timeout)
    return not not_done
