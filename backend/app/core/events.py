"""In-process event bus and domain event envelope.

Events are delivered to WebSocket connections. Payloads must stay free of sensitive data;
clients re-fetch state via REST after a reconnect.
"""
import asyncio
import logging
import threading
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Callable

logger = logging.getLogger("app.events")

INCIDENT_CREATED = "incident.created"
INCIDENT_UPDATED = "incident.updated"
INCIDENT_LOCATION_RESOLVED = "incident.location_resolved"
DENSITY_UPDATED = "density.updated"
DISPATCH_REQUESTED = "dispatch.requested"
DISPATCH_STATUS_CHANGED = "dispatch.status_changed"
DRONE_TELEMETRY_UPDATED = "drone.telemetry_updated"
REPORT_CREATED = "report.created"
APPROVAL_REQUESTED = "approval.requested"
APPROVAL_DECIDED = "approval.decided"
INCIDENT_CLASSIFICATION_PROPOSED = "incident.classification_proposed"


def make_event(event_type: str, incident_id: str | None, payload: dict[str, Any] | None = None, correlation_id: str | None = None) -> dict:
    return {
        "event_id": str(uuid.uuid4()),
        "event_type": event_type,
        "occurred_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "correlation_id": correlation_id or str(uuid.uuid4()),
        "incident_id": incident_id,
        "payload": payload or {},
    }


@dataclass
class Subscriber:
    loop: asyncio.AbstractEventLoop
    queue: asyncio.Queue
    accepts: Callable[[dict], bool]
    id: str = field(default_factory=lambda: str(uuid.uuid4()))


class EventBus:
    def __init__(self) -> None:
        self._subs: dict[str, Subscriber] = {}
        self._lock = threading.Lock()

    def subscribe(self, sub: Subscriber) -> str:
        with self._lock:
            self._subs[sub.id] = sub
        return sub.id

    def unsubscribe(self, sub_id: str) -> None:
        with self._lock:
            self._subs.pop(sub_id, None)

    def publish(self, event: dict) -> None:
        with self._lock:
            subs = list(self._subs.values())
        for sub in subs:
            try:
                if sub.accepts(event):
                    sub.loop.call_soon_threadsafe(sub.queue.put_nowait, event)
            except RuntimeError:
                self.unsubscribe(sub.id)  # loop closed
            except Exception:  # never let delivery break a request
                logger.exception("event delivery failed")


bus = EventBus()


def publish_event(event_type: str, incident_id: str | None, payload: dict | None = None, correlation_id: str | None = None) -> dict:
    event = make_event(event_type, incident_id, payload, correlation_id)
    bus.publish(event)
    return event
