"""WebSocket fan-out: project_id → the windows watching that project.

A window reloads its data when an event arrives, so an event must not go out
before the change it announces is saved. Inside `held()` (every request, and
each step of the in-app executor) events wait until the block ends.
"""
import json
import logging
from contextlib import asynccontextmanager
from contextvars import ContextVar
from typing import Any

from fastapi import WebSocket

logger = logging.getLogger(__name__)

_connections: dict[str, set[WebSocket]] = {}


async def connect(project_id: str, ws: WebSocket) -> None:
    _connections.setdefault(project_id, set()).add(ws)


async def disconnect(project_id: str, ws: WebSocket) -> None:
    sockets = _connections.get(project_id)
    if sockets:
        sockets.discard(ws)
        if not sockets:
            _connections.pop(project_id, None)


class _Held:
    def __init__(self) -> None:
        self.events: list[tuple[str, Any]] = []
        self.open = True


_held: ContextVar[_Held | None] = ContextVar("held_broadcasts", default=None)


@asynccontextmanager
async def held():
    """Collect events until the block ends; send them only if it ended without an error."""
    box = _Held()
    token = _held.set(box)
    try:
        yield
    except BaseException:
        box.open = False
        box.events.clear()
        raise
    finally:
        box.open = False
        try:
            _held.reset(token)
        except ValueError:  # left from another task's context
            pass
    for project_id, payload in box.events:
        await _send(project_id, payload)


async def broadcast(project_id: str, payload: Any) -> None:
    box = _held.get()
    # A task started inside a request inherits its box; once that request is over, send directly
    if box is not None and box.open:
        box.events.append((project_id, payload))
        return
    await _send(project_id, payload)


async def _send(project_id: str, payload: Any) -> None:
    message = json.dumps(payload, default=str)
    for ws in list(_connections.get(project_id, ())):
        try:
            await ws.send_text(message)
        except Exception:
            await disconnect(project_id, ws)
