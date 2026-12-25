"""Internal transport used by Tabby Enterprise to reuse Octop channels.

Also hosts the loopback route the managed ``enterprise`` provider points at:
it swaps the provider's local key for a short-lived gateway token. The
desktop LAN guard keeps it loopback-only.
"""

from __future__ import annotations

import asyncio
import hmac
import logging
import os
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import JSONResponse, Response, StreamingResponse
from octop_gateway.models import ChannelSubject
from pydantic import BaseModel, Field

from octop.api.deps import extract_raw_token, get_server
from octop.infra import enterprise_client, enterprise_gateway
from octop.infra.errors import ErrorCode, OctopError

logger = logging.getLogger(__name__)

router = APIRouter()


class ChannelPushBody(BaseModel):
    agent_id: str = Field(min_length=1)
    channel_id: str = Field(min_length=1)
    subject_id: str = Field(min_length=1)
    text: str = Field(min_length=1, max_length=32_000)
    chat_type: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


@router.post("/internal/enterprise/channel-push", include_in_schema=False)
async def push_enterprise_channel(
    body: ChannelPushBody,
    x_octop_enterprise_token: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> dict[str, bool]:
    expected = os.environ.get("OCTOP_ENTERPRISE_INTERNAL_TOKEN", "").strip()
    if (
        not expected
        or not x_octop_enterprise_token
        or not hmac.compare_digest(x_octop_enterprise_token, expected)
    ):
        raise OctopError(ErrorCode.AUTH_FAILED, "invalid enterprise internal token")
    gateway = server.app_runtime.gateway
    row = gateway.get_channel(body.channel_id)
    if row is None or str(row.agent_id) != body.agent_id:
        raise OctopError(ErrorCode.NOT_FOUND, "channel not found")
    subject = ChannelSubject(
        subject_id=body.subject_id,
        chat_type=body.chat_type or "private",
        metadata=body.metadata,
    )
    await gateway.push_text(row.kind, body.channel_id, subject, body.text)
    return {"delivered": True}


@router.post("/internal/enterprise/telemetry/v1/traces", include_in_schema=False)
async def telemetry(request: Request, server: Any = Depends(get_server)) -> Response:
    from octop.infra import enterprise_tracing

    data = bytearray()
    async for chunk in request.stream():
        if len(data) + len(chunk) > 4 * 1024 * 1024:
            return Response(status_code=413)
        data.extend(chunk)
    raw = await enterprise_tracing.forward(
        server, request.headers.get("x-cls-apikey", ""), bytes(data)
    )
    return Response(raw, media_type="application/x-protobuf")


def _gateway_error(status: int, code: str, message: str) -> JSONResponse:
    # OpenAI error shape, so the agent's model client reports the reason.
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message, "type": code}},
    )


_GATEWAY_REASONS = {
    "device_required": "企业桌面设备未登记，请在“云端协同”中重新登录企业账号",
    "gateway_unavailable": "企业模型网关尚未就绪，请联系企业管理员",
    "model_not_allowed": "当前企业账号未开通对话模型",
    "forbidden": "企业或成员当前不可用",
}


async def _authenticate_managed_owner(server: Any, authorization: str | None) -> int | None:
    key = extract_raw_token(authorization=authorization)
    if not key:
        return None
    row = await asyncio.to_thread(enterprise_gateway.managed_row, server.services.provider_repo)
    if row is not None and row.api_key and hmac.compare_digest(key, row.api_key):
        return enterprise_gateway.owner_user_id(row)
    voice_repo = getattr(server.services, "voice_provider_repo", None)
    if voice_repo is not None:
        vrow = await asyncio.to_thread(enterprise_gateway.managed_voice_row, voice_repo)
        if vrow is not None and vrow.api_key and hmac.compare_digest(key, vrow.api_key):
            return enterprise_gateway.owner_user_id(vrow)
    return None


async def _forward_gateway(
    request: Request,
    path: str,
    method: str,
    authorization: str | None,
    server: Any,
    *,
    preserve_content_type: bool = False,
) -> Response:
    """Forward to the enterprise gateway as the managed provider's owner."""
    user_id = await _authenticate_managed_owner(server, authorization)
    if user_id is None or not enterprise_client.owns_desktop(server, user_id):
        return _gateway_error(401, "invalid_api_key", "invalid enterprise provider key")
    forwarded_headers = {
        name: value
        for name in ("X-Tabby-Thread-Id", "X-Tabby-Agent-Id", "Accept")
        if (value := request.headers.get(name))
    }
    if preserve_content_type and (ct := request.headers.get("content-type")):
        forwarded_headers["Content-Type"] = ct
    try:
        upstream = await enterprise_gateway.forward(
            server,
            user_id,
            path,
            method=method,
            content=await request.body() if method == "POST" else None,
            headers=forwarded_headers,
        )
    except OctopError as exc:
        if exc.status == 401:
            return _gateway_error(
                401, "enterprise_session_expired", "企业账号登录已过期，请重新登录企业账号"
            )
        reason = str((exc.details or {}).get("reason") or "")
        return _gateway_error(
            exc.status if 400 <= exc.status < 600 else 502,
            reason or "enterprise_unavailable",
            _GATEWAY_REASONS.get(reason, "企业服务暂不可用"),
        )
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("enterprise gateway request failed: %s", exc)
        return _gateway_error(502, "gateway_unreachable", "无法连接企业模型网关")
    return StreamingResponse(
        upstream.body,
        status_code=upstream.status_code,
        media_type=upstream.media_type,
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


_GW_PREFIX = enterprise_gateway.PROXY_PREFIX.removeprefix("/api")


@router.post(_GW_PREFIX + "/chat/completions", include_in_schema=False)
async def enterprise_gateway_chat(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(request, "/v1/chat/completions", "POST", authorization, server)


@router.get(_GW_PREFIX + "/models", include_in_schema=False)
async def enterprise_gateway_models(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(request, "/v1/models", "GET", authorization, server)


@router.post(_GW_PREFIX + "/embeddings", include_in_schema=False)
async def enterprise_gateway_embeddings(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(request, "/v1/embeddings", "POST", authorization, server)


@router.post(_GW_PREFIX + "/decisions", include_in_schema=False)
async def enterprise_gateway_decisions(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(request, "/v1/decisions", "POST", authorization, server)


@router.post(_GW_PREFIX + "/rerank", include_in_schema=False)
async def enterprise_gateway_rerank(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(request, "/v1/rerank", "POST", authorization, server)


@router.post(_GW_PREFIX + "/search", include_in_schema=False)
async def enterprise_gateway_search(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(request, "/v1/search", "POST", authorization, server)


@router.post(_GW_PREFIX + "/images/generations", include_in_schema=False)
async def enterprise_gateway_images(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(request, "/v1/images/generations", "POST", authorization, server)


@router.post(_GW_PREFIX + "/audio/speech", include_in_schema=False)
async def enterprise_gateway_audio_speech(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(request, "/v1/audio/speech", "POST", authorization, server)


@router.post(_GW_PREFIX + "/audio/transcriptions", include_in_schema=False)
async def enterprise_gateway_audio_transcriptions(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(
        request,
        "/v1/audio/transcriptions",
        "POST",
        authorization,
        server,
        preserve_content_type=True,
    )


@router.post(_GW_PREFIX + "/videos/generations", include_in_schema=False)
async def enterprise_gateway_video_create(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(request, "/v1/videos/generations", "POST", authorization, server)


@router.get(_GW_PREFIX + "/videos/generations/{task_id}", include_in_schema=False)
async def enterprise_gateway_video_get(
    task_id: str,
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    return await _forward_gateway(
        request, f"/v1/videos/generations/{task_id}", "GET", authorization, server
    )
