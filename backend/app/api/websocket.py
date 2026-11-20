"""WebSocket /api/v1/ws. Auth via ?token=, same visibility policy as REST, no sensitive payloads.

Protocol (client -> server JSON):
  {"action": "subscribe", "incident_id": "<uuid>"} | {"action": "subscribe", "scope": "all"}
  {"action": "unsubscribe", "incident_id": "<uuid>"} | {"action": "unsubscribe", "scope": "all"} | {"action": "ping"}
Server -> client messages use the domain event envelope. Delivery is best effort: after a reconnect, clients
re-fetch current state over REST.
"""
import asyncio
import logging

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool

from app.core import events
from app.core.auth import authenticate_token, authenticate_ws_ticket
from app.core.errors import ApiError
from app.domain.access import can_view_incident, sees_all_incidents
from app.infrastructure.database.models import User
from app.infrastructure.database.session import new_session
from app.services.audit import write_audit

logger = logging.getLogger("app.ws")
router = APIRouter()


def _auth(token: str | None, ticket: str | None = None) -> User | None:
    if not ticket and not token:
        return None
    db = new_session()
    try:
        user: User | None = None
        if ticket:
            user = authenticate_ws_ticket(db, ticket)
        elif token:
            user, _ = authenticate_token(db, token)
        if user is None:
            return None
        db.expunge(user)
        return user
    except ApiError:
        return None
    finally:
        db.close()


def _check_visible(user: User, incident_id: str, audit_denied: bool = False) -> bool:
    db = new_session()
    try:
        ok = can_view_incident(db, user, incident_id)
        if not ok and audit_denied:
            write_audit(db, action="ws.subscribe", result="denied", actor=user.id, incident_id=None,
                        reason="incident not visible to role", metadata={"role": user.role})
            db.commit()
        return ok
    finally:
        db.close()


class Connection:
    def __init__(self, user: User):
        self.user = user
        self.all = False
        self.incidents: set[str] = set()

    def accepts(self, event: dict) -> bool:
        incident_id = event.get("incident_id")
        if incident_id is None:
            return self.all
        return incident_id in self.incidents or self.all


@router.websocket("/ws")
async def ws_endpoint(websocket: WebSocket):
    user = await run_in_threadpool(
        _auth,
        websocket.query_params.get("token"),
        websocket.query_params.get("ticket"),
    )
    if user is None:
        await websocket.close(code=4401)
        return
    await websocket.accept()
    conn = Connection(user)
    queue: asyncio.Queue = asyncio.Queue(maxsize=1000)
    sub_id = events.bus.subscribe(events.Subscriber(loop=asyncio.get_running_loop(), queue=queue, accepts=conn.accepts))

    async def sender():
        while True:
            event = await queue.get()
            iid = event.get("incident_id")
            if iid and not sees_all_incidents(conn.user):  # re-check scope: a share may have been revoked
                if not await run_in_threadpool(_check_visible, conn.user, iid):
                    continue
            await websocket.send_json(event)

    send_task = asyncio.create_task(sender())
    try:
        await websocket.send_json(events.make_event("system.connected", None, {"user_id": user.id, "role": user.role}))
        while True:
            msg = await websocket.receive_json()
            await _handle(websocket, conn, msg)
    except WebSocketDisconnect:
        pass
    except (ValueError, RuntimeError):
        pass
    finally:
        send_task.cancel()
        events.bus.unsubscribe(sub_id)


async def _handle(websocket: WebSocket, conn: Connection, msg) -> None:
    if not isinstance(msg, dict):
        await websocket.send_json(events.make_event("error", None, {"code": "VALIDATION_ERROR"}))
        return
    action = msg.get("action")
    if action == "ping":
        await websocket.send_json(events.make_event("pong", None))
        return
    if action not in ("subscribe", "unsubscribe"):
        await websocket.send_json(events.make_event("error", None, {"code": "VALIDATION_ERROR"}))
        return
    subscribing = action == "subscribe"
    if msg.get("scope") == "all":
        if subscribing and not sees_all_incidents(conn.user):
            await run_in_threadpool(_check_visible, conn.user, "-", True)
            await websocket.send_json(events.make_event("subscription.denied", None, {"scope": "all"}))
            return
        conn.all = subscribing
        await websocket.send_json(events.make_event("subscription.confirmed", None, {"scope": "all", "subscribed": subscribing}))
        return
    incident_id = msg.get("incident_id")
    if not isinstance(incident_id, str) or len(incident_id) > 36:
        await websocket.send_json(events.make_event("error", None, {"code": "VALIDATION_ERROR"}))
        return
    if subscribing:
        if not await run_in_threadpool(_check_visible, conn.user, incident_id, True):
            await websocket.send_json(events.make_event("subscription.denied", incident_id=None, payload={"incident_id": incident_id}))
            return
        conn.incidents.add(incident_id)
    else:
        conn.incidents.discard(incident_id)
    await websocket.send_json(events.make_event("subscription.confirmed", incident_id, {"subscribed": subscribing}))
