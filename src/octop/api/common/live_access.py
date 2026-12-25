"""Recheck enterprise access while WebSockets stay open, including passive viewers."""

from __future__ import annotations

import asyncio
import contextlib
from collections.abc import Callable
from typing import Any

from starlette.websockets import WebSocketDisconnect

from octop.infra.enterprise_access import access_for
from octop.infra.users.permissions import user_has_permission

RECHECK_SECONDS = 2.0


class LiveAccess:
    def __init__(
        self,
        server: Any,
        user_id: int,
        grant: str,
        authenticate: Callable[[], Any],
        *,
        agent_id: str | None = None,
    ) -> None:
        self.server = server
        self.uid = user_id
        self.grant = grant
        self.authenticate = authenticate
        self.agent_id = agent_id
        self.revoked = False
        self._managed = access_for(server, user_id) is not None
        self._enabled = bool(
            getattr(
                getattr(getattr(server, "services", None), "config", None),
                "enterprise_backend_url",
                None,
            )
        )

    def allowed(self) -> bool:
        if not self._enabled:
            return True
        try:
            user = self.authenticate()
            if user.id != self.uid:
                return False
            access = access_for(self.server, self.uid)
            if access is None:
                return not self._managed
            self._managed = True
            module = "mobile" if self.grant == "mobile_adb" else self.grant
            if (
                not user_has_permission(user, module)
                or not access.has(module)
                or not access.has(self.grant)
            ):
                return False
            if self.agent_id and not access.resource("expert", self.agent_id):
                return False
            if self.grant == "terminal":
                shell = access.caps.get("cap.shell")
                return access.tool_allowed("execute", {}) and not (
                    isinstance(shell, dict) and shell.get("deny_commands")
                )
            if self.grant == "browser":
                return access.tool_allowed("browser_use", {})
            return True
        except Exception:
            # A missing login, removed device or unreadable policy is not a grant.
            return False

    async def receive_text(self, ws: Any) -> str:
        if not self._enabled:
            return str(await ws.receive_text())
        while self.allowed():
            try:
                raw = await asyncio.wait_for(ws.receive_text(), RECHECK_SECONDS)
            except TimeoutError:
                continue
            # An input can arrive in the same tick as a role update.
            if self.allowed():
                return str(raw)
            break
        self.revoked = True
        with contextlib.suppress(RuntimeError, WebSocketDisconnect):
            await ws.close(code=4003, reason="permission revoked")
        raise WebSocketDisconnect(code=4003)
