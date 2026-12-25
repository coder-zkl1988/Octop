"""Trace via an authenticated loopback exporter. Only the platform holds the CLS key."""

from __future__ import annotations

import asyncio
import hmac
import secrets
from typing import Any

import httpx

from octop.infra import enterprise_client, enterprise_device
from octop.infra.errors import ErrorCode, OctopError

PATH = "/internal/enterprise/telemetry/v1/traces"


async def sync(server: Any, user_id: int, view: dict[str, Any]) -> None:
    registry = getattr(getattr(server, "app_runtime", None), "agent_registry", None)
    if not registry or not hasattr(registry, "apply_enterprise_tracing"):
        return
    prev = getattr(server, "_enterprise_tracing", None)
    if not view.get("enabled"):
        if prev and prev[0] == user_id:
            server._enterprise_tracing = None
            registry.apply_enterprise_tracing(None)
        return
    if prev and prev[0] == user_id and prev[1] == view:
        return
    from octop.infra.agents.settings.cls_observability import register_cls_langfuse_client

    local_secret = secrets.token_urlsafe(32)
    port = int(server.services.config.port)
    cfg = await asyncio.to_thread(
        register_cls_langfuse_client,
        topic_id="enterprise",
        api_key=local_secret,
        endpoint=f"http://127.0.0.1:{port}/api{PATH}",
        service_name=str(view.get("service_name") or "tabby-desktop"),
        mask_content=True,
        metadata=view.get("metadata") or {},
    )
    server._enterprise_tracing = (user_id, view, local_secret)
    registry.apply_enterprise_tracing(cfg)


async def forward(server: Any, secret: str, body: bytes) -> bytes:
    trace = getattr(server, "_enterprise_tracing", None)
    if not trace or not secret or not hmac.compare_digest(str(trace[2]).encode(), secret.encode()):
        raise OctopError(ErrorCode.FORBIDDEN, "enterprise telemetry disabled")
    user_id = int(trace[0])
    entry = enterprise_client.session_entry(server, user_id)
    target = (
        server.services.config.enterprise_backend_url.rstrip("/")
        + "/desktop/v1/telemetry/v1/traces"
    )
    headers = {
        "Cookie": entry["cookies"],
        "Content-Type": "application/x-protobuf",
        **enterprise_device.headers(server, user_id),
    }
    async with httpx.AsyncClient(timeout=6, follow_redirects=False) as client:
        try:
            response = await client.post(target, content=body, headers=headers)
            response.raise_for_status()
        except httpx.HTTPError as exc:
            raise OctopError(
                ErrorCode.INTERNAL_ERROR, "trace delivery unavailable", status=502
            ) from exc
    return response.content
