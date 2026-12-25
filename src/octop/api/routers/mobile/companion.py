"""Companion-app phones: phone WebSocket, VLM proxy and dashboard REST.

Mounted regardless of ``capabilities.mobile`` — a companion phone needs no
adb, binder or KVM on the host.
"""

from __future__ import annotations

import asyncio
import base64
import contextlib
import json
import logging
import secrets
from typing import Any

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, WebSocket
from fastapi.responses import JSONResponse, Response, StreamingResponse
from pydantic import BaseModel, Field
from starlette.websockets import WebSocketDisconnect, WebSocketState

from octop.api.deps import (
    extract_raw_token,
    get_server,
    require_permission,
    resolve_user_from_token,
)
from octop.i18n import tr
from octop.infra import enterprise_gateway
from octop.infra.control.mobile.companion import vlm
from octop.infra.control.mobile.companion.enterprise_presence import verify_same_account_ticket
from octop.infra.control.mobile.companion.hub import CompanionError, CompanionHub, DeviceView
from octop.infra.control.mobile.companion.lan_pairing import (
    POLL_INTERVAL_MS,
    REQUEST_TTL_S,
    PairOrigin,
    PairRateLimited,
    PairRequest,
    approve_request,
)
from octop.infra.control.mobile.companion.pairing import PAIRING_TTL_S, PairingError
from octop.infra.control.mobile.companion.protocol import (
    LIVE_MIRROR_FPS,
    TaskResult,
    auth_error_message,
    parse_auth,
)
from octop.infra.control.mobile.companion.urls import lan_ipv4, pairing_address, public_base_url
from octop.infra.enterprise_access import member_allows
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import User
from octop.infra.users.permissions import user_has_permission
from octop.infra.utils.locale import resolve_request_locale

logger = logging.getLogger(__name__)

router = APIRouter()

_AUTH_TIMEOUT_S = 15.0


def _hub_or_none(server: Any) -> CompanionHub | None:
    runtime = getattr(server, "app_runtime", None)
    return getattr(runtime, "companion_hub", None) if runtime is not None else None


def _hub(server: Any) -> CompanionHub:
    hub = _hub_or_none(server)
    if hub is None:
        raise OctopError(ErrorCode.SETUP_REQUIRED, "control-plane database not configured yet")
    return hub


def _loads(raw: str) -> dict[str, Any] | None:
    try:
        parsed = json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        return None
    return parsed if isinstance(parsed, dict) else None


class _WsPhone:
    """Phone connection or mirror viewer over a Starlette WebSocket (sends serialized)."""

    def __init__(self, ws: WebSocket) -> None:
        self._ws = ws
        self._lock = asyncio.Lock()

    async def send_json(self, payload: dict[str, Any]) -> None:
        await self.send_text(json.dumps(payload, ensure_ascii=False))

    async def send_text(self, text: str) -> None:
        async with self._lock:
            if self._ws.application_state == WebSocketState.CONNECTED:
                await self._ws.send_text(text)

    async def send_bytes(self, data: bytes) -> None:
        async with self._lock:
            if self._ws.application_state == WebSocketState.CONNECTED:
                await self._ws.send_bytes(data)

    async def close(self, code: int, reason: str) -> None:
        async with self._lock:
            if self._ws.application_state == WebSocketState.CONNECTED:
                await self._ws.close(code=code, reason=reason)


async def _reject(conn: _WsPhone, code: str, message: str, close_code: int) -> None:
    with contextlib.suppress(Exception):
        await conn.send_json(auth_error_message(code, message))
        await conn.close(close_code, code)


@router.websocket("/mobile/companion/ws")
async def companion_phone_ws(
    websocket: WebSocket,
    token: str = Query(default="", description="Device key from the pairing QR code."),
) -> None:
    """Phone endpoint. The pairing key in ``token`` is the credential (no JWT)."""
    hub = _hub_or_none(websocket.app.state.octop_server)
    await websocket.accept()
    conn = _WsPhone(websocket)
    if hub is None or not token:
        await _reject(conn, "AUTH_FAILED", "pairing key required", 4003)
        return
    try:
        first = await asyncio.wait_for(websocket.receive(), timeout=_AUTH_TIMEOUT_S)
    except TimeoutError:
        await _reject(conn, "AUTH_TIMEOUT", "no auth message", 4001)
        return
    text = first.get("text") if first.get("type") == "websocket.receive" else None
    hello = parse_auth(_loads(text) or {}) if text else None
    if hello is None:
        await _reject(conn, "AUTH_FAILED", "expected an auth message with deviceId", 4003)
        return
    url = websocket.url
    try:
        record = await hub.attach(
            token, hello, conn, public_base_url=public_base_url(url.scheme, url.netloc)
        )
    except PairingError as exc:
        await _reject(conn, exc.code, str(exc), 4003)
        return
    try:
        await enterprise_gateway.refresh_managed_owner(
            websocket.app.state.octop_server, record.user_id
        )
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break
            raw = message.get("text")
            try:
                if raw is None:
                    data = message.get("bytes")
                    if data:  # H.264 mirror / clipboard frames
                        await hub.handle_binary(hello.device_id, conn, data)
                    continue
                msg = _loads(raw)
                if msg is not None:
                    await hub.handle_message(hello.device_id, conn, msg)
            except Exception:
                logger.exception("companion message from %s failed", hello.device_id)
    except WebSocketDisconnect:
        pass
    finally:
        hub.detach(hello.device_id, conn)


@router.websocket("/mobile/companion/devices/{device_id}/mirror")
async def companion_mirror_ws(
    websocket: WebSocket,
    device_id: str,
    token: str = Query(default="", description="Dashboard access token."),
    fps: int = Query(default=LIVE_MIRROR_FPS, ge=1, le=60),
) -> None:
    """Live mirror for the dashboard.

    Server → client: the phone's JSON JPEG frames and binary H.264 / clipboard
    frames, verbatim. Client → server: JSON actions (``click``, ``swipe``,
    ``input_text``, ``press_key``, …) and binary scrcpy-style control frames.
    """
    server = websocket.app.state.octop_server
    hub = _hub_or_none(server)
    await websocket.accept()
    viewer = _WsPhone(websocket)
    try:
        user = resolve_user_from_token(server, token)
    except Exception:
        await viewer.close(4001, "auth failed")
        return
    owner = hub.owner_of(device_id) if hub is not None else None
    if (
        hub is None
        or not user_has_permission(user, "mobile")
        or not member_allows(server, user.id, "mobile_view")
        or owner is None
        or (not user.is_admin and owner != user.id)
    ):
        await viewer.close(4003, "forbidden")
        return
    try:
        await hub.add_viewer(device_id, viewer, fps=fps)
    except CompanionError:
        await viewer.send_text(json.dumps({"channel": "mirror", "type": "device_disconnected"}))
        await viewer.close(4404, "phone offline")
        return
    try:
        while True:
            try:
                message = await asyncio.wait_for(websocket.receive(), timeout=3.0)
            except TimeoutError:
                # Passive thumbnail and read-only viewers never send controls.
                # Bound the time they keep receiving frames after a policy change.
                try:
                    current = resolve_user_from_token(server, token)
                    if (
                        current.id == user.id
                        and user_has_permission(current, "mobile")
                        and member_allows(server, current.id, "mobile_view")
                        and hub.owner_of(device_id) == owner
                    ):
                        continue
                except Exception:
                    pass
                await viewer.close(4003, "forbidden")
                break
            if message["type"] == "websocket.disconnect":
                break
            # Session expiry, permission revocation and replacement bindings also apply to an
            # already open socket. Thumbnails are strictly read-only.
            try:
                current = resolve_user_from_token(server, token)
                authorized = (
                    fps > 5
                    and user_has_permission(current, "mobile")
                    and member_allows(server, current.id, "mobile_view")
                    and member_allows(server, current.id, "mobile_control")
                    and current.id == user.id
                    and hub.owner_of(device_id) == owner
                    and (current.is_admin or current.id == owner)
                )
            except Exception:
                authorized = False
            if not authorized:
                await viewer.close(4003, "forbidden")
                break
            if message.get("bytes"):
                await hub.mirror_action(device_id, message["bytes"], viewer=viewer)
            elif message.get("text"):
                action = _loads(message["text"])
                if action is not None:
                    await hub.mirror_action(device_id, action, viewer=viewer)
    except WebSocketDisconnect:
        pass
    finally:
        await hub.remove_viewer(device_id, viewer)


def _openai_error(status: int, message: str) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"message": message, "type": "invalid_request_error"}},
    )


@router.post(
    "/mobile/companion/vlm/v1/chat/completions",
    summary="OpenAI-compatible vision proxy for companion phones",
    description="Called by the phone app, authenticated with its device key as the bearer "
    "token. Forwards to the provider chosen in companion settings with the server-side key; "
    "the request's `model` is replaced by the configured one. Streams when `stream` is true.",
)
async def companion_vlm_proxy(
    request: Request,
    authorization: str | None = Header(default=None),
    server: Any = Depends(get_server),
) -> Response:
    hub = _hub(server)
    key = extract_raw_token(authorization=authorization)
    record = await asyncio.to_thread(hub.pairing.by_key, key) if key else None
    if record is None:
        return _openai_error(401, "invalid device key")
    services = server.services
    target = await asyncio.to_thread(
        vlm.resolve_target, services.settings_repo, services.provider_repo, user_id=record.user_id
    )
    if target is None:
        return _openai_error(503, "no phone model is configured in Octop")
    try:
        body = await request.json()
    except (json.JSONDecodeError, ValueError):
        return _openai_error(400, "request body must be JSON")
    if not isinstance(body, dict):
        return _openai_error(400, "request body must be a JSON object")
    try:
        upstream = await vlm.forward_chat_completion(target, body)
    except httpx.HTTPError as exc:
        logger.warning("companion vlm upstream failed: %s", exc)
        return _openai_error(502, "upstream model request failed")
    return StreamingResponse(
        upstream.body, status_code=upstream.status_code, media_type=upstream.media_type
    )


class CompanionDeviceItem(BaseModel):
    device_id: str = Field(description="Phone id reported by the app (MODEL-ANDROID_ID).")
    pairing_id: str = Field(description="Public identifier of the pairing claimed by this phone.")
    name: str = Field(description="User-chosen display name (empty = use the model).")
    model: str
    manufacturer: str
    online: bool
    android_sdk: int | None = None
    screen_width: int | None = None
    screen_height: int | None = None
    battery_level: int | None = None
    is_charging: bool | None = None
    current_app: str = Field(description="Foreground app package, when known.")
    paired_at: int | None = Field(default=None, description="Unix seconds.")
    last_seen: float | None = Field(default=None, description="Unix seconds of last frame.")
    has_snapshot: bool = Field(description="Whether a recent screen frame is available.")
    vlm_ready: bool = Field(description="A vision model was sent to this connected phone.")
    running_task_id: str | None = None
    running_task: str | None = None
    running_step: int | None = None
    running_state: str | None = None
    running_operation: str | None = None
    policy_mode: str | None = None
    skill_bundle_version: int | None = None
    skill_sync_status: str | None = None
    supported_actions: list[str] = Field(default_factory=list)
    supported_apps: list[str] = Field(default_factory=list)
    xhs_policy_version: int | None = Field(
        default=None, description="Supported version of task-scoped XHS grants."
    )
    xhs_read_version: int | None = Field(
        default=None, description="Version of native read-only XHS account verification and audit."
    )
    background_restricted: bool | None = Field(
        default=None, description="Background execution restricted by Android."
    )
    battery_optimized: bool | None = Field(
        default=None, description="Subject to Android battery optimizations."
    )
    power_save: bool | None = Field(default=None, description="Battery saver is currently enabled.")
    not_ready_reason: str | None = Field(
        default=None,
        description="Why a task would be refused right now: `ACCESSIBILITY_OFF` or "
        "`DEVICE_LOCKED`. Null when ready, offline, or the app is too old to report it.",
    )


class CompanionDevicesResponse(BaseModel):
    devices: list[CompanionDeviceItem]


class CompanionPairingResponse(BaseModel):
    pairing_id: str = Field(description="Matches the paired phone's pairing_id after it connects.")
    url: str = Field(description="WebSocket URL to encode in the pairing QR code.")
    expires_at: int = Field(description="Unix seconds after which an unscanned code expires.")
    reachable_from_lan: bool = Field(
        description="False when Octop only listens on loopback, so phones on Wi-Fi cannot "
        "reach the URL (USB `adb reverse` still can)."
    )


class CompanionRenameBody(BaseModel):
    name: str = Field(max_length=64, description="Display name; empty resets to the model.")


class CompanionSnapshotResponse(BaseModel):
    jpeg_base64: str = Field(description="Latest screen frame pushed by the phone.")


class CompanionTaskResultResponse(BaseModel):
    task_id: str
    status: str
    message: str
    error_code: str | None = None
    steps: int
    duration_ms: int


class CompanionTraceEvent(BaseModel):
    seq: int | None = None
    outcome: str | None = None
    backfilled: bool = False
    step: int
    state: str
    action: str
    at_ms: int


class CompanionTaskStatus(BaseModel):
    task_id: str
    device_id: str
    operation: str
    state: str
    started_ms: int
    updated_ms: int
    steps: int
    duration_ms: int
    error_code: str | None
    trace: list[CompanionTraceEvent]
    summary: dict[str, Any]
    terminal_ms: int | None
    ack_ms: int | None = Field(
        description="ACK sent by this desktop, not proof of business approval."
    )
    has_body: bool
    has_screenshot: bool
    had_screenshot: bool


class CompanionDeviceStats(BaseModel):
    device_id: str
    total: int
    completed: int
    success_rate: float | None = None


class CompanionTaskStatsResponse(BaseModel):
    days: int = Field(description="Window length in UTC days, today included.")
    total: int = Field(description="Tasks that reached a final status in the window.")
    completed: int
    success_rate: float | None = Field(
        default=None, description="completed / total; null when no task finished."
    )
    by_status: dict[str, int] = Field(
        description="Count per final status (completed, aborted, stuck, blocked, error)."
    )
    by_failure_class: dict[str, int] = Field(
        description="Count per failure class of the unsuccessful tasks (policy, gave_up, "
        "stuck, unresponsive, device, model_service, infrastructure)."
    )
    devices: list[CompanionDeviceStats] = Field(description="Per phone, lowest rate first.")


class CompanionVlmCandidate(BaseModel):
    provider: str
    model: str
    vision: bool = Field(description="Whether the model is known to accept images.")


class CompanionSettingsResponse(BaseModel):
    provider: str = Field(description="Provider name of the phone-side vision model.")
    model: str
    max_tokens: int | None = None
    ready: bool = Field(description="Whether phones currently receive a usable model.")
    automatic: bool = Field(
        description="The signed-in member’s enterprise policy supplies this model."
    )
    candidates: list[CompanionVlmCandidate]


class CompanionSettingsBody(BaseModel):
    provider: str = Field(min_length=1)
    model: str = Field(min_length=1)
    max_tokens: int | None = Field(default=None, ge=256, le=131072)


def _device_item(view: DeviceView) -> CompanionDeviceItem:
    return CompanionDeviceItem(pairing_id=view.pairing_id, **view.to_dict())


def _require_device(hub: CompanionHub, device_id: str, user: User) -> None:
    owner = hub.owner_of(device_id)
    if owner is None or (not user.is_admin and owner != user.id):
        raise OctopError(ErrorCode.NOT_FOUND, f"phone {device_id} not found")


def _result_item(result: TaskResult) -> CompanionTaskResultResponse:
    return CompanionTaskResultResponse(
        task_id=result.task_id,
        status=result.status,
        message=result.message,
        error_code=result.error_code,
        steps=result.total_steps,
        duration_ms=result.duration_ms,
    )


@router.get(
    "/mobile/companion/devices",
    summary="List paired companion phones",
    response_model=CompanionDevicesResponse,
)
async def list_companion_devices(
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionDevicesResponse:
    hub = _hub(server)
    views = hub.list_devices(None if user.is_admin else user.id)
    return CompanionDevicesResponse(devices=[_device_item(v) for v in views])


@router.get(
    "/mobile/companion/devices/{device_id}/tasks",
    summary="List recent phone task receipts for the current pairing",
)
async def companion_tasks(
    device_id: str,
    response: Response,
    limit: int = Query(default=30, ge=1, le=100),
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> list[CompanionTaskStatus]:
    response.headers["Cache-Control"] = "private, no-store"
    hub = _hub(server)
    try:
        owner = hub.binding_for(device_id, None if user.is_admin else user.id)
        rows = await hub.task_history(owner, limit=limit)
        if owner != hub.binding_for(device_id, None if user.is_admin else user.id):
            raise OctopError(ErrorCode.NOT_FOUND, "Phone binding changed")
    except CompanionError as exc:
        raise OctopError(ErrorCode.NOT_FOUND, "Phone task not found") from exc
    return [CompanionTaskStatus(**row) for row in rows]


@router.get(
    "/mobile/companion/devices/{device_id}/tasks/{task_id}",
    summary="Query one phone task without resending it",
)
async def companion_task_status(
    device_id: str,
    response: Response,
    task_id: str,
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionTaskStatus:
    response.headers["Cache-Control"] = "private, no-store"
    hub = _hub(server)
    try:
        owner = hub.binding_for(device_id, None if user.is_admin else user.id)
        row = await hub.task_status(owner, task_id)
        if owner != hub.binding_for(device_id, None if user.is_admin else user.id):
            raise OctopError(ErrorCode.NOT_FOUND, "Phone binding changed")
    except CompanionError as exc:
        raise OctopError(ErrorCode.NOT_FOUND, "Phone task not found") from exc
    if not row:
        raise OctopError(ErrorCode.NOT_FOUND, "Phone task not found")
    return CompanionTaskStatus(**row)


@router.get(
    "/mobile/companion/devices/{device_id}/tasks/{task_id}/snapshot",
    summary="Read the retained final frame, never the live phone screen",
)
async def companion_task_snapshot(
    device_id: str,
    response: Response,
    task_id: str,
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionSnapshotResponse:
    response.headers["Cache-Control"] = "private, no-store"
    hub = _hub(server)
    try:
        owner = hub.binding_for(device_id, None if user.is_admin else user.id)
        result = await hub.saved_result(owner, task_id)
        if owner != hub.binding_for(device_id, None if user.is_admin else user.id):
            raise OctopError(ErrorCode.NOT_FOUND, "Phone binding changed")
    except CompanionError as exc:
        raise OctopError(ErrorCode.NOT_FOUND, "Phone task not found") from exc
    if not result or not result.final_screenshot:
        raise OctopError(ErrorCode.NOT_FOUND, "Phone task not found")
    return CompanionSnapshotResponse(
        jpeg_base64=base64.b64encode(result.final_screenshot).decode("ascii")
    )


@router.get(
    "/mobile/companion/stats",
    summary="Success rate of companion-phone tasks",
    description="Outcome counts of the tasks dispatched to the caller's phones (all phones "
    "for an admin) over the last `days` UTC days. Counts are kept for 30 days.",
    response_model=CompanionTaskStatsResponse,
)
async def companion_task_stats(
    days: int = Query(default=7, ge=1, le=30),
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionTaskStatsResponse:
    hub = _hub(server)
    if hub.stats is None:
        return CompanionTaskStatsResponse(
            days=days, total=0, completed=0, by_status={}, by_failure_class={}, devices=[]
        )
    visible = None if user.is_admin else {v.device_id for v in hub.list_devices(user.id)}
    return CompanionTaskStatsResponse(**await asyncio.to_thread(hub.stats.summary, days, visible))


@router.post(
    "/mobile/companion/pairings",
    summary="Create a pairing QR code for a companion phone",
    description="Mints a one-time device key. The first phone that connects with it is "
    f"paired to the caller; an unscanned code expires after {PAIRING_TTL_S // 60} minutes.",
    response_model=CompanionPairingResponse,
)
async def create_companion_pairing(
    request: Request,
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionPairingResponse:
    hub = _hub(server)
    key, record = await asyncio.to_thread(hub.pairing.create, user.id)
    address = pairing_address(
        scheme=request.url.scheme,
        host=request.url.hostname or "127.0.0.1",
        port=request.url.port,
        bind_host=server.services.config.bind_host,
        key=key,
        lan_ip=lan_ipv4(),
    )
    return CompanionPairingResponse(
        pairing_id=record.pairing_id,
        url=address.ws_url,
        expires_at=record.created_at + PAIRING_TTL_S,
        reachable_from_lan=address.reachable_from_lan,
    )


@router.delete(
    "/mobile/companion/devices/{device_id}",
    summary="Unpair a companion phone",
    status_code=204,
)
async def unpair_companion_device(
    device_id: str,
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> Response:
    hub = _hub(server)
    _require_device(hub, device_id, user)
    await hub.unpair(device_id)
    return Response(status_code=204)


@router.patch(
    "/mobile/companion/devices/{device_id}",
    summary="Rename a companion phone",
    response_model=CompanionDeviceItem,
)
async def rename_companion_device(
    device_id: str,
    body: CompanionRenameBody,
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionDeviceItem:
    hub = _hub(server)
    _require_device(hub, device_id, user)
    await hub.rename(device_id, body.name)
    view = next(v for v in hub.list_devices() if v.device_id == device_id)
    return _device_item(view)


@router.post(
    "/mobile/companion/devices/{device_id}/cancel",
    summary="Stop the task running on a companion phone",
    response_model=CompanionTaskResultResponse,
)
async def cancel_companion_task(
    device_id: str,
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionTaskResultResponse:
    hub = _hub(server)
    _require_device(hub, device_id, user)
    try:
        result = await hub.cancel_task(device_id)
    except CompanionError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return _result_item(result)


@router.get(
    "/mobile/companion/devices/{device_id}/snapshot",
    summary="Latest screen frame of a companion phone",
    response_model=CompanionSnapshotResponse,
)
async def get_companion_snapshot(
    device_id: str,
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionSnapshotResponse:
    hub = _hub(server)
    _require_device(hub, device_id, user)
    frame = hub.snapshot(device_id)
    if frame is None:
        raise OctopError(ErrorCode.NOT_FOUND, f"no screen frame from {device_id} yet")
    return CompanionSnapshotResponse(jpeg_base64=base64.b64encode(frame).decode("ascii"))


def _settings_response(server: Any, user_id: int) -> CompanionSettingsResponse:
    services = server.services
    chosen, target = vlm.resolve_selection(
        services.settings_repo, services.provider_repo, user_id=user_id
    )
    from octop.infra.enterprise_access import access_for

    access = access_for(server, user_id)
    return CompanionSettingsResponse(
        provider=chosen.provider,
        model=chosen.model,
        max_tokens=chosen.max_tokens,
        ready=target is not None,
        automatic=chosen.automatic,
        candidates=[
            CompanionVlmCandidate(provider=c.provider, model=c.model, vision=c.vision)
            for c in vlm.list_candidates(services.provider_repo, user_id=user_id)
            if not access
            or (access.has("model_phone") and access.resource("model", f"{c.provider}/{c.model}"))
        ],
    )


@router.get(
    "/mobile/companion/settings",
    summary="Phone-side vision model settings",
    response_model=CompanionSettingsResponse,
)
async def get_companion_settings(
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionSettingsResponse:
    _hub(server)
    return await asyncio.to_thread(_settings_response, server, user.id)


@router.put(
    "/mobile/companion/settings",
    summary="Choose the phone-side vision model (admin)",
    description="Connected phones receive the new model immediately; a task already running "
    "keeps the model it started with.",
    response_model=CompanionSettingsResponse,
)
async def put_companion_settings(
    body: CompanionSettingsBody,
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> CompanionSettingsResponse:
    hub = _hub(server)
    if not user.is_admin:
        raise OctopError(ErrorCode.FORBIDDEN, "admin required")
    services = server.services
    candidates = await asyncio.to_thread(
        vlm.list_candidates, services.provider_repo, user_id=user.id
    )
    if not any(
        c.provider == body.provider and c.model == body.model and c.vision for c in candidates
    ):
        raise HTTPException(
            status_code=400,
            detail="model must belong to an enabled OpenAI-compatible provider with a key",
        )
    await asyncio.to_thread(
        vlm.save_settings,
        services.settings_repo,
        vlm.VlmSettings(provider=body.provider, model=body.model, max_tokens=body.max_tokens),
    )
    await hub.refresh_credentials()
    return await asyncio.to_thread(_settings_response, server, user.id)


# ----- iTabby LAN pairing (docs: TabbyApp lan-pairing-protocol.md) -----
#
# Phone-facing endpoints under ``/mobile/companion/pair/`` are unauthenticated
# (the phone has no Octop session) and JWT-exempt; they only open, poll and
# cancel a request. A key is minted solely when a signed-in user with the
# ``mobile`` permission approves through ``/mobile/companion/pair-requests``.


class PhonePairRequestBody(BaseModel):
    deviceId: str = Field(  # noqa: N815 - protocol field name
        min_length=1, max_length=128, description="Same id the phone sends in its WS auth."
    )
    model: str = Field(default="", max_length=64)
    manufacturer: str = Field(default="", max_length=64)
    enterpriseTicket: str | None = Field(  # noqa: N815 - protocol field name
        default=None,
        max_length=256,
        description="Optional one-time same-account ticket issued by tabby-enterprise.",
    )


class PhonePairCreatedResponse(BaseModel):
    requestId: str  # noqa: N815
    code: str = Field(description="6-digit code shown on both the phone and the dashboard.")
    expiresInSec: int  # noqa: N815
    pollIntervalMs: int  # noqa: N815
    status: str | None = Field(
        default=None,
        description="Omitted for pending manual requests; 'approved' when auto-approved via enterprise ticket.",
    )
    wsUrl: str | None = Field(  # noqa: N815
        default=None,
        description="Present when auto-approved: the WS URL with a freshly minted device key.",
    )


class PhonePairStatusResponse(BaseModel):
    status: str = Field(description="pending | approved | rejected | expired")
    wsUrl: str | None = Field(  # noqa: N815
        default=None, description="Only when approved: the URL a QR code would carry."
    )


class PairRequestItem(BaseModel):
    request_id: str
    code: str
    device_id: str
    model: str
    manufacturer: str
    expires_at: int = Field(description="Unix seconds.")


class PairRequestsResponse(BaseModel):
    requests: list[PairRequestItem]


def _phone_error(request: Request, status: int, key: str) -> JSONResponse:
    # The iTabby app is Chinese and sends no Accept-Language.
    has_lang = request.headers.get("accept-language")
    locale = resolve_request_locale(request) if has_lang else "zh"
    return JSONResponse(
        status_code=status, content={"message": tr(f"mobile.lan_pairing.{key}", locale)}
    )


def _request_origin(request: Request) -> PairOrigin:
    """Where the phone reached us: the local socket address, not its Host header.

    The local address is the interface the phone demonstrably reached; the
    ``Host`` header is whatever the client chose to send, and ``lan_ipv4()``
    may name a different interface on a multi-homed host.
    """
    local = request.scope.get("server")
    if local:
        return PairOrigin(scheme=request.url.scheme, host=str(local[0]), port=local[1])
    return PairOrigin(
        scheme=request.url.scheme,
        host=request.url.hostname or "127.0.0.1",
        port=request.url.port,
    )


@router.post(
    "/mobile/companion/pair/requests",
    summary="iTabby phone: ask to pair over the LAN",
    description="Unauthenticated, called by the phone after mDNS or control-plane discovery. "
    f"Opens a request that a signed-in user must approve within {REQUEST_TTL_S} s — or "
    "auto-approves immediately when `enterpriseTicket` is verified by tabby-enterprise as "
    "belonging to the same enterprise member as this desktop. 403 when LAN pairing is off or "
    "Octop only listens on loopback; 429 when rate-limited. Errors carry `{message}`.",
    status_code=201,
    response_model=PhonePairCreatedResponse,
    response_model_exclude_none=True,
    responses={403: {"description": "Not accepting requests"}, 429: {"description": "Too many"}},
)
async def phone_create_pair_request(
    body: PhonePairRequestBody,
    request: Request,
    server: Any = Depends(get_server),
) -> Any:
    hub = _hub_or_none(server)
    if hub is None:
        return _phone_error(request, 403, "not_ready")
    config = server.services.config
    if not config.enable_lan_pairing:
        return _phone_error(request, 403, "disabled")
    origin = _request_origin(request)
    current_lan_ip = lan_ipv4()
    reachable = pairing_address(
        scheme=origin.scheme,
        host=origin.host,
        port=origin.port,
        bind_host=config.bind_host,
        key="",
        lan_ip=current_lan_ip,
    ).reachable_from_lan
    if not reachable:
        return _phone_error(request, 403, "loopback_only")
    if body.enterpriseTicket:
        matched_user_id = await verify_same_account_ticket(
            server,
            ticket=body.enterpriseTicket,
            phone_device_id=body.deviceId,
        )
        if matched_user_id is not None:
            user_mgr = getattr(server, "user_manager", None)
            owner = user_mgr.get_by_id(matched_user_id) if user_mgr is not None else None
            if (
                owner is None
                or not user_has_permission(owner, "mobile")
                or not member_allows(server, owner.id, "mobile_pair")
            ):
                return _phone_error(request, 403, "permission_denied")
            key, _record = await asyncio.to_thread(
                hub.pairing.create, matched_user_id, device_id=body.deviceId
            )
            ws_url = pairing_address(
                scheme=origin.scheme,
                host=origin.host,
                port=origin.port,
                bind_host=config.bind_host,
                key=key,
                lan_ip=current_lan_ip,
            ).ws_url
            logger.info(
                "LAN pairing auto-approved via enterprise ticket for %s (user %s)",
                body.deviceId,
                matched_user_id,
            )
            return PhonePairCreatedResponse(
                requestId=f"pr_auto_{secrets.token_urlsafe(12)}",
                code="",
                expiresInSec=REQUEST_TTL_S,
                pollIntervalMs=POLL_INTERVAL_MS,
                status="approved",
                wsUrl=ws_url,
            )
    try:
        created = hub.pair_requests.create(
            device_id=body.deviceId,
            model=body.model,
            manufacturer=body.manufacturer,
            source_ip=request.client.host if request.client else "",
            origin=origin,
        )
    except PairRateLimited:
        return _phone_error(request, 429, "rate_limited")
    logger.info("LAN pairing request %s from %s", created.request_id, body.deviceId)
    return PhonePairCreatedResponse(
        requestId=created.request_id,
        code=created.code,
        expiresInSec=REQUEST_TTL_S,
        pollIntervalMs=POLL_INTERVAL_MS,
    )


@router.get(
    "/mobile/companion/pair/requests/{request_id}",
    summary="iTabby phone: poll a pairing request",
    description="Unauthenticated. `approved` carries `wsUrl`; 404 means the request is gone "
    "(the phone treats it as expired).",
    response_model=PhonePairStatusResponse,
    response_model_exclude_none=True,
)
async def phone_pair_request_status(
    request_id: str, request: Request, server: Any = Depends(get_server)
) -> Any:
    hub = _hub_or_none(server)
    found = hub.pair_requests.get(request_id) if hub is not None else None
    if found is None:
        return _phone_error(request, 404, "not_found")
    return PhonePairStatusResponse(status=found.status, wsUrl=found.ws_url)


@router.delete(
    "/mobile/companion/pair/requests/{request_id}",
    summary="iTabby phone: cancel a pairing request",
    description="Unauthenticated. Removes the request so dashboards close its prompt.",
    status_code=204,
)
async def phone_cancel_pair_request(request_id: str, server: Any = Depends(get_server)) -> Response:
    hub = _hub_or_none(server)
    if hub is not None:
        hub.pair_requests.cancel(request_id)
    return Response(status_code=204)


def _pair_item(req: PairRequest) -> PairRequestItem:
    return PairRequestItem(
        request_id=req.request_id,
        code=req.code,
        device_id=req.device_id,
        model=req.model,
        manufacturer=req.manufacturer,
        expires_at=int(req.expires_at),
    )


@router.get(
    "/mobile/companion/pair-requests",
    summary="Pending iTabby LAN pairing requests",
    description="Visible to every user with the `mobile` permission, like the QR pairing "
    "button; whoever approves owns the phone.",
    response_model=PairRequestsResponse,
)
async def list_pair_requests(
    server: Any = Depends(get_server),
    _user: User = Depends(require_permission("mobile")),
) -> PairRequestsResponse:
    hub = _hub(server)
    return PairRequestsResponse(requests=[_pair_item(r) for r in hub.pair_requests.pending()])


@router.post(
    "/mobile/companion/pair-requests/{request_id}/approve",
    summary="Approve an iTabby LAN pairing request",
    description="Mints a device key owned by the caller and bound to the requesting phone's "
    "deviceId; the phone receives its `wsUrl` on its next poll. 404 when the request "
    "expired, was cancelled or was already decided.",
    status_code=204,
)
async def approve_pair_request(
    request_id: str,
    server: Any = Depends(get_server),
    user: User = Depends(require_permission("mobile")),
) -> Response:
    hub = _hub(server)
    approved = await asyncio.to_thread(
        approve_request,
        hub.pair_requests,
        hub.pairing,
        request_id,
        user_id=user.id,
        bind_host=server.services.config.bind_host,
        lan_ip=lan_ipv4(),
    )
    if approved is None:
        raise OctopError(ErrorCode.NOT_FOUND, f"pairing request {request_id} not found")
    logger.info("LAN pairing request %s approved by user %s", request_id, user.id)
    return Response(status_code=204)


@router.post(
    "/mobile/companion/pair-requests/{request_id}/reject",
    summary="Reject an iTabby LAN pairing request",
    status_code=204,
)
async def reject_pair_request(
    request_id: str,
    server: Any = Depends(get_server),
    _user: User = Depends(require_permission("mobile")),
) -> Response:
    hub = _hub(server)
    if hub.pair_requests.reject(request_id) is None:
        raise OctopError(ErrorCode.NOT_FOUND, f"pairing request {request_id} not found")
    return Response(status_code=204)
