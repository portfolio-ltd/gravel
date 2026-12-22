"""WebSocket fan-out: project_id → the windows watching that project."""
import json
import logging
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


async def broadcast(project_id: str, payload: Any) -> None:
    message = json.dumps(payload, default=str)
    for ws in list(_connections.get(project_id, ())):
        try:
            await ws.send_text(message)
        except Exception:
            await disconnect(project_id, ws)
