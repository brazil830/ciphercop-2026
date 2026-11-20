"""Hook for the dispatch simulation adapter. FEAT-002 registers the real simulator via set_runner();
until then a dispatch stays 'queued' after being durably recorded."""
import logging
from typing import Callable

logger = logging.getLogger("app.drone")
_runner: Callable[[str], None] | None = None


def set_runner(runner: Callable[[str], None] | None) -> None:
    global _runner
    _runner = runner


def start_simulation(dispatch_id: str) -> None:
    if _runner is None:
        return
    try:
        _runner(dispatch_id)
    except Exception:
        logger.exception("simulation start failed", extra={"dispatch_id": dispatch_id})
