"""Wire protocol spoken by the TabbyApp companion (``com.tabby.agent``).

The phone is the WebSocket client. It sends ``auth`` first, the PC answers
``connected`` (optionally carrying VLM credentials), then traffic is JSON
envelopes on the ``task`` / ``mirror`` / ``control`` / ``skill`` channels.
Inbound shapes vary per channel, so parsing here is deliberately lenient:
unknown messages are ignored rather than rejected.
"""

from __future__ import annotations

import base64
import binascii
import time
from dataclasses import dataclass, field
from typing import Any

RESULT_ID_PREFIX = "resp_"
MEDIA_RESULT_ID_PREFIX = "resp_media_"

TERMINAL_STATUSES = frozenset(
    {"completed", "aborted", "stuck", "needs_takeover", "blocked", "error"}
)

# Error codes the hub writes itself when it stops waiting for a phone.
_HUB_GAVE_UP_CODES = frozenset({"TIMEOUT", "NO_FIRST_STEP", "SEND_FAILED", "CANCEL_NOT_CONFIRMED"})


@dataclass(frozen=True)
class PhoneInfo:
    """Device facts reported in ``auth.capabilities`` and refreshed by frames."""

    model: str = ""
    manufacturer: str = ""
    android_sdk: int | None = None
    screen_width: int | None = None
    screen_height: int | None = None
    battery_level: int | None = None
    is_charging: bool | None = None
    current_app: str = ""
    policy_mode: str | None = None
    skill_bundle_version: int | None = None
    skill_sync_status: str | None = None
    supported_actions: tuple[str, ...] = ()
    supported_apps: tuple[str, ...] = ()
    xhs_policy_version: int | None = None
    xhs_read_version: int | None = None
    task_status_version: int | None = None
    mirror_control_version: int | None = None
    background_restricted: bool | None = None
    battery_optimized: bool | None = None
    power_save: bool | None = None
    accessibility_enabled: bool | None = None
    screen_on: bool | None = None
    device_locked: bool | None = None
    """``None`` on these three = the app is too old to say; treated as ready."""


def not_ready_reason(info: PhoneInfo) -> str | None:
    """Why a task sent now could not act on the screen (``None`` = ready).

    Only what the phone states outright counts. A dark screen is not a
    reason: the phone wakes it; a locked one it cannot open.
    """
    if info.accessibility_enabled is False:
        return "ACCESSIBILITY_OFF"
    if info.device_locked is True:
        return "DEVICE_LOCKED"
    return None


@dataclass(frozen=True)
class AuthHello:
    device_id: str
    info: PhoneInfo


@dataclass(frozen=True)
class TaskProgress:
    task_id: str
    step: int
    action: str
    thinking: str
    screenshot: bytes | None
    interaction_message: str | None = None
    interaction_screenshot: bytes | None = None
    metadata: dict[str, Any] = field(default_factory=dict)
    action_trace: list[dict[str, Any]] = field(default_factory=list)


@dataclass(frozen=True)
class TaskResult:
    task_id: str
    device_id: str
    status: str
    message: str
    total_steps: int = 0
    duration_ms: int = 0
    error_code: str | None = None
    block_reason: str | None = None
    final_screenshot: bytes | None = None
    finished_at: float = field(default_factory=time.time)
    runtime: dict[str, Any] = field(default_factory=dict)
    action_trace: list[dict[str, Any]] = field(default_factory=list)

    @property
    def success(self) -> bool:
        return self.status == "completed"

    @property
    def failure_class(self) -> str | None:
        """What kind of thing went wrong (``None`` for a completed task).

        ``policy``: a phone-side gate refused the task. ``gave_up``: the phone's
        model aborted or the task was cancelled. ``stuck``: no progress on
        screen. ``unresponsive``: the hub stopped waiting for the phone.
        ``device`` / ``model_service``: the phone named its accessibility
        service, screen or vision model as the cause. ``infrastructure``: an
        error the phone gave no code for.
        """
        if self.success:
            return None
        code = (self.error_code or "").upper()
        if self.status == "blocked" or code.startswith(("POLICY_", "WECOM_AUDIT_")):
            return "policy"
        if code in _HUB_GAVE_UP_CODES:
            return "unresponsive"
        if code == "UNPAIRED" or code.startswith("DEVICE_"):
            return "device"
        if code.startswith("VLM_"):
            return "model_service"
        if self.status == "stuck":
            return "stuck"
        if self.status in {"aborted", "needs_takeover"}:
            return "gave_up"
        return "infrastructure"

    @property
    def retry(self) -> str | None:
        """Whether sending the same task again makes sense.

        ``no``: the outcome would be the same. ``safe``: nothing was done on
        the phone. ``check_first``: the phone may have acted (or may still be
        acting) — look at the screen or the result before repeating anything
        that sends, posts or pays.
        """
        kind = self.failure_class
        if kind is None:
            return None
        if kind in {"policy", "gave_up"}:
            return "no"
        code = (self.error_code or "").upper()
        if code == "SEND_FAILED" or (kind != "unresponsive" and self.total_steps == 0):
            return "safe"
        return "check_first"


@dataclass(frozen=True)
class MirrorFrame:
    jpeg: bytes
    width: int | None
    height: int | None
    current_app: str
    device_status: str


def _int_or_none(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value)
    if isinstance(value, str) and value.strip().lstrip("-").isdigit():
        return int(value.strip())
    return None


def _str(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def _app(value: object) -> str:
    """Foreground package; the app reports ``unknown`` when it cannot tell."""
    name = _str(value)
    return "" if name.lower() == "unknown" else name


def _str_tuple(value: object) -> tuple[str, ...]:
    if not isinstance(value, list):
        return ()
    return tuple(item.strip() for item in value if isinstance(item, str) and item.strip())


def decode_image(value: object) -> bytes | None:
    """Decode a base64 screenshot field (``data:`` prefixes tolerated)."""
    if not isinstance(value, str) or not value:
        return None
    raw = value.split(",", 1)[1] if value.startswith("data:") else value
    try:
        data = base64.b64decode(raw, validate=False)
    except (binascii.Error, ValueError):
        return None
    return data or None


def _bool_or_none(value: object) -> bool | None:
    return value if isinstance(value, bool) else None


def parse_phone_info(raw: object) -> PhoneInfo:
    caps = raw if isinstance(raw, dict) else {}
    charging = caps.get("isCharging")
    return PhoneInfo(
        model=_str(caps.get("model")),
        manufacturer=_str(caps.get("manufacturer")),
        android_sdk=_int_or_none(caps.get("osVersion")),
        screen_width=_int_or_none(caps.get("screenWidth")),
        screen_height=_int_or_none(caps.get("screenHeight")),
        battery_level=_int_or_none(caps.get("batteryLevel")),
        is_charging=charging if isinstance(charging, bool) else None,
        current_app=_app(caps.get("currentApp")),
        policy_mode=_str(caps.get("policyMode", caps.get("devicePolicyMode"))) or None,
        skill_bundle_version=_int_or_none(
            caps.get("skillBundleVersion", caps.get("bundleVersion"))
        ),
        skill_sync_status=_str(caps.get("skillSyncStatus")) or None,
        supported_actions=_str_tuple(caps.get("supportedActions")),
        supported_apps=_str_tuple(caps.get("supportedApps")),
        xhs_policy_version=_int_or_none(caps.get("xhsPolicyVersion")),
        xhs_read_version=_int_or_none(caps.get("xhsReadVersion")),
        task_status_version=_int_or_none(caps.get("taskStatusVersion")),
        mirror_control_version=_int_or_none(caps.get("mirrorControlVersion")),
        background_restricted=_bool_or_none(caps.get("backgroundRestricted")),
        battery_optimized=_bool_or_none(caps.get("batteryOptimized")),
        power_save=_bool_or_none(caps.get("powerSave")),
        accessibility_enabled=_bool_or_none(caps.get("accessibilityEnabled")),
        screen_on=_bool_or_none(caps.get("screenOn")),
        device_locked=_bool_or_none(caps.get("deviceLocked")),
    )


def parse_auth(msg: dict[str, Any]) -> AuthHello | None:
    """Return the hello when *msg* is an ``auth`` frame with a device id."""
    if msg.get("type") != "auth":
        return None
    device_id = _str(msg.get("deviceId")) or _str(msg.get("device_id"))
    if not device_id:
        return None
    return AuthHello(device_id=device_id, info=parse_phone_info(msg.get("capabilities")))


# Only finite labels enter the unencrypted history. Unknown tools become "step" on
# the phone. Reject fields independently of task result parsing and authorization.
TRACE_ACTIONS = {
    "phone_launch_app",
    "phone_tap",
    "phone_back",
    "phone_scroll",
    "phone_observe",
    "phone_type_text",
    "phone_screenshot",
    "phone_wait",
    "phone_swipe",
    "phone_list_elements",
    "phone_press_key",
    "phone_long_press_drag",
    "phone_pinch_zoom",
    "phone_list_apps",
    "phone_query",
    "phone_extract",
    "phone_describe",
    "phone_find_visually",
    "skill_search",
    "skill_read",
    "knowledge_search",
    "knowledge_read",
    "end_not_done",
    "double_click",
    "long_press",
    "home",
    "enter",
    "waiting",
    "step",
    "takeover",
    "resume",
    "click",
    "scroll",
    "wait",
    "back",
    "type",
    "blocked",
}
TRACE_STATES = {
    "accepted",
    "running",
    "waiting_input",
    "waiting_confirmation",
    "waiting_takeover",
    "waiting_launch",
}
TRACE_OUTCOMES = {"started", "completed", "not_sent", "blocked", "unconfirmed"}


def parse_action_trace(raw: object, step: int) -> list[dict[str, Any]]:
    if not isinstance(raw, list) or len(raw) > 96:
        return []
    events: dict[int, dict[str, Any]] = {}
    for item in raw:
        if not isinstance(item, dict):
            continue
        seq, n, at = item.get("seq"), item.get("step"), item.get("atMs")
        if (
            type(seq) is not int
            or not 1 <= seq <= 10_000_000
            or type(n) is not int
            or not 0 <= n <= min(step, 1_000_000)
            or type(at) is not int
            or not 0 < at < 10**14
        ):
            continue
        action, state, outcome = (_str(item.get(k)) for k in ("action", "state", "outcome"))
        if (
            action not in TRACE_ACTIONS
            or state not in TRACE_STATES
            or outcome not in TRACE_OUTCOMES
        ):
            continue
        events.setdefault(
            seq,
            {
                "seq": seq,
                "step": n,
                "at_ms": at,
                "state": state,
                "action": action,
                "outcome": outcome,
            },
        )
    return [events[seq] for seq in sorted(events)]


def parse_progress(msg: dict[str, Any]) -> TaskProgress | None:
    if msg.get("channel") != "task" or msg.get("method") != "agent.progress":
        return None
    params = msg.get("params")
    if not isinstance(params, dict):
        return None
    task_id = _str(params.get("taskId"))
    if not task_id:
        return None
    interaction = params.get("interaction_request")
    message: str | None = None
    interaction_shot: bytes | None = None
    if isinstance(interaction, dict):
        message = _str(interaction.get("message")) or "The phone needs a decision."
        interaction_shot = decode_image(interaction.get("screenshot"))
    runtime = params.get("runtime")
    metadata: dict[str, Any] = dict(runtime) if isinstance(runtime, dict) else {}
    metadata.update({k: params[k] for k in ("progressPercent", "target") if k in params})
    return TaskProgress(
        task_id=task_id,
        step=_int_or_none(params.get("step")) or 0,
        action=_str(params.get("action")),
        thinking=_str(params.get("thinking")),
        screenshot=decode_image(params.get("screenshot")),
        interaction_message=message,
        interaction_screenshot=interaction_shot,
        metadata=metadata,
        action_trace=parse_action_trace(
            params.get("actionTrace"), _int_or_none(params.get("step")) or 0
        ),
    )


def result_task_id(msg: dict[str, Any]) -> str | None:
    """Task id of a terminal ``resp_<taskId>`` frame (``None`` for other frames)."""
    msg_id = msg.get("id")
    if not isinstance(msg_id, str) or not msg_id.startswith(RESULT_ID_PREFIX):
        return None
    if msg_id.startswith(MEDIA_RESULT_ID_PREFIX) or "result" not in msg:
        return None
    return msg_id[len(RESULT_ID_PREFIX) :] or None


def media_result_id(msg: dict[str, Any]) -> str | None:
    msg_id = msg.get("id")
    if not isinstance(msg_id, str) or not msg_id.startswith(MEDIA_RESULT_ID_PREFIX):
        return None
    return msg_id[len(MEDIA_RESULT_ID_PREFIX) :] or None


def parse_media_result(msg: dict[str, Any]) -> dict[str, Any] | None:
    media_id = media_result_id(msg)
    result = msg.get("result")
    if media_id is None or not isinstance(result, dict):
        return None
    return {
        "mediaId": _str(result.get("mediaId")) or media_id,
        "success": result.get("success") is True,
        **({"savedUri": _str(result["savedUri"])} if result.get("savedUri") else {}),
        **({"error": _str(result["error"])} if result.get("error") else {}),
    }


def runtime_summary(raw: object) -> dict[str, Any]:
    """A small, closed set of counters. Never forward free text, prompts or keys."""
    if not isinstance(raw, dict):
        return {}
    out: dict[str, Any] = {}
    if raw.get("coverage") in ("verified", "partial", "unknown", "conflict"):
        out["coverage"] = raw["coverage"]
    for field_name in ("skillBundleVersion", "mediaCount"):
        n = raw.get(field_name)
        if type(n) is int and 0 <= n <= 2**31 - 1:
            out[field_name] = n
    for group, keys in (
        ("actionCounts", ("com.xingin.xhs",)),
        ("interactions", ("like", "collect", "follow")),
    ):
        counts = raw.get(group)
        if isinstance(counts, dict):
            out[group] = {
                k: counts[k]
                for k in keys
                if type(counts.get(k)) is int and 0 <= counts[k] <= 1000000
            }
    return out


def task_status_message(task_id: str, query_id: str) -> dict[str, Any]:
    return {
        "channel": "task",
        "method": "task.status",
        "params": {"taskId": task_id, "queryId": query_id},
    }


def parse_result(msg: dict[str, Any], *, device_id: str) -> TaskResult | None:
    task_id = result_task_id(msg)
    result = msg.get("result")
    if (
        not task_id
        or len(task_id) > 256
        or not isinstance(result, dict)
        or ("taskId" in result and result["taskId"] != task_id)
    ):
        return None
    status = _str(result.get("status"))
    if status not in TERMINAL_STATUSES:
        if type(result.get("success")) is not bool:
            return None
        status = "completed" if result["success"] else "error"
    if status == "completed" and (
        ("success" in result and result["success"] is not True) or result.get("errorCode")
    ):
        status = "error"
    return TaskResult(
        task_id=task_id,
        device_id=device_id,
        status=status,
        message=_str(result.get("message")),
        total_steps=_int_or_none(result.get("totalSteps")) or 0,
        duration_ms=_int_or_none(result.get("duration")) or 0,
        error_code=_str(result.get("errorCode")) or None,
        block_reason=_str(result.get("blockReason")) or None,
        final_screenshot=decode_image(result.get("finalScreenshot")),
        runtime=runtime_summary(result.get("runtime")),
        action_trace=parse_action_trace(
            result.get("actionTrace"), _int_or_none(result.get("totalSteps")) or 0
        ),
    )


def parse_mirror_frame(msg: dict[str, Any]) -> MirrorFrame | None:
    if msg.get("channel") != "mirror" or msg.get("type") not in {"realtime", "snapshot"}:
        return None
    jpeg = decode_image(msg.get("screenshot"))
    if jpeg is None:
        return None
    return MirrorFrame(
        jpeg=jpeg,
        width=_int_or_none(msg.get("width")),
        height=_int_or_none(msg.get("height")),
        current_app=_app(msg.get("currentApp")),
        device_status=_str(msg.get("deviceStatus")),
    )


def connected_message(device_id: str, vlm: dict[str, Any] | None) -> dict[str, Any]:
    """Handshake reply; re-sent whenever the VLM credentials change."""
    payload: dict[str, Any] = {
        "type": "connected",
        "serverSessionId": device_id,
        "telemetryConsent": False,
    }
    if vlm:
        payload["vlm"] = vlm
    return payload


def auth_error_message(code: str, message: str) -> dict[str, Any]:
    return {"type": "error", "code": code, "message": message}


def execute_message(
    task_id: str,
    task: str,
    *,
    max_steps: int | None = None,
    guidance: str | None = None,
    session_id: str | None = None,
    task_policy: dict[str, Any] | None = None,
) -> dict[str, Any]:
    params: dict[str, Any] = {"taskId": task_id, "task": task, "mode": "autonomous"}
    if max_steps is not None:
        params["maxSteps"] = max_steps
    if guidance:
        params["guidance"] = guidance
    if session_id:
        params["sessionId"] = session_id
    if task_policy is not None:
        params["taskPolicy"] = task_policy
    return {"channel": "task", "id": task_id, "method": "agent.execute", "params": params}


def media_push_message(
    media_id: str, filename: str, mime_type: str, data_base64: str, *, album: str = "Tabby"
) -> dict[str, Any]:
    return {
        "channel": "task",
        "id": f"media_{media_id}",
        "method": "media.push",
        "params": {
            "mediaId": media_id,
            "filename": filename,
            "mimeType": mime_type,
            "dataBase64": data_base64,
            "album": album,
        },
    }


def cancel_message(task_id: str) -> dict[str, Any]:
    return {
        "channel": "task",
        "id": f"cancel_{task_id}",
        "method": "agent.cancel",
        "params": {"taskId": task_id},
    }


def result_ack_message(task_id: str) -> dict[str, Any]:
    return {"channel": "task", "method": "agent.result_ack", "params": {"taskId": task_id}}


def skill_bundle_identity(value: dict[str, Any]) -> tuple[int, int, str] | None:
    schema = _int_or_none(value.get("schemaVersion"))
    version = _int_or_none(value.get("bundleVersion", value.get("syncVersion")))
    digest = _str(value.get("digest"))
    if schema is None or version is None or not digest:
        return None
    return schema, version, digest


def skill_message_identity(params: dict[str, Any]) -> tuple[int, int, str] | None:
    return skill_bundle_identity(params)


def skill_sync_message(bundle: dict[str, Any]) -> dict[str, Any]:
    identity = skill_bundle_identity(bundle)
    if identity is None:
        raise ValueError("invalid phone skill bundle")
    return {
        "channel": "skill",
        "type": "skill.sync",
        "method": "skill.sync",
        "id": f"skill-sync-{identity[1]}-{int(time.time() * 1000)}",
        "params": bundle,
    }


# Live mirror. ``fps > 5`` asks the phone for an H.264 stream (it prompts for
# screen-capture consent); ``fps <= 5`` is the JPEG preview — unless capture
# was already granted, in which case the phone keeps streaming H.264.
LIVE_MIRROR_FPS = 30
H264_FRAME_TYPE = 0x01
CLIPBOARD_FRAME_TYPE = 0x00
H264_HEADER_BYTES = 14

# Viewer actions the phone understands as ``{"channel":"mirror","type":…,"params":…}``.
MIRROR_ACTIONS = frozenset(
    {
        "click",
        "swipe",
        "long_press",
        "scroll",
        "input_text",
        "press_key",
        "set_clipboard",
        "get_clipboard",
        "gesture_begin",
        "gesture_commit",
        "gesture_cancel",
        "takeover",
        "resume",
        "abandon",
    }
)


def mirror_start_message(device_id: str, fps: int) -> dict[str, Any]:
    return {"channel": "mirror", "type": "start", "deviceId": device_id, "fps": fps}


def mirror_stop_message(device_id: str) -> dict[str, Any]:
    return {"channel": "mirror", "type": "stop", "deviceId": device_id}


def mirror_action_message(device_id: str, action: dict[str, Any]) -> dict[str, Any] | None:
    """Wrap a viewer action for the phone; ``None`` for unknown action types."""
    kind = action.get("type")
    if not isinstance(kind, str) or kind not in MIRROR_ACTIONS:
        return None
    return {"channel": "mirror", "type": kind, "deviceId": device_id, "params": action}


def is_h264_keyframe(frame: bytes) -> bool:
    return len(frame) > H264_HEADER_BYTES and frame[0] == H264_FRAME_TYPE and frame[1] == 0x01
