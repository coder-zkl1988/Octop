"""Restrict the desktop sidecar's LAN traffic to the phone protocol."""

from __future__ import annotations

from ipaddress import ip_address

from starlette.responses import Response
from starlette.types import ASGIApp, Receive, Scope, Send
from starlette.websockets import WebSocketClose

_PHONE_WS = "/api/mobile/companion/ws"
_PHONE_VLM = "/api/mobile/companion/vlm/v1/chat/completions"
_PHONE_PAIR_REQUESTS = "/api/mobile/companion/pair/requests"


def _is_phone_request(scope: Scope) -> bool:
    path: str = scope["path"]
    if scope["type"] == "websocket":
        return path == _PHONE_WS
    method = scope["method"]
    if method == "POST":
        return path in {_PHONE_VLM, _PHONE_PAIR_REQUESTS}
    prefix, _, request_id = path.rpartition("/")
    return method in {"GET", "DELETE"} and prefix == _PHONE_PAIR_REQUESTS and bool(request_id)


class DesktopLanMiddleware:
    """Keep desktop APIs on loopback even though the socket accepts LAN connections."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] not in {"http", "websocket"}:
            await self.app(scope, receive, send)
            return

        # Proxy headers are disabled. Both ends of the socket must be on
        # loopback before serving desktop-only routes.
        client, server = scope.get("client"), scope.get("server")
        if client and server:
            peer = ip_address(client[0])
            if peer.is_loopback and ip_address(server[0]).is_loopback:
                await self.app(scope, receive, send)
                return
            if peer.is_private and _is_phone_request(scope):
                await self.app(scope, receive, send)
                return

        if scope["type"] == "websocket":
            await WebSocketClose(code=1008)(scope, receive, send)
        else:
            await Response(status_code=404)(scope, receive, send)
