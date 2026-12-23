"""Live registry and task coordinator for companion phones.

The hub is transport-agnostic: the WebSocket route hands it a
:class:`PhoneConnection` plus decoded JSON frames. Rules the phone does not
enforce itself live here:

- one running task per device (the app would happily run two loops);
- every terminal result is acknowledged with ``agent.result_ack`` — the app
  replays unacknowledged results on every reconnect;
- an idle timeout (reset by each progress frame) and a first-step timeout,
  after which the task is cancelled on the phone.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import secrets
import time
from collections import OrderedDict, deque
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field, replace
from typing import Any, Protocol

from octop.infra.control.mobile.companion import protocol
from octop.infra.control.mobile.companion.lan_pairing import PairRequestStore
from octop.infra.control.mobile.companion.pairing import PairedDevice, PairingStore
from octop.infra.control.mobile.companion.protocol import AuthHello, PhoneInfo, TaskResult
from octop.infra.control.mobile.companion.stats import TaskStats

logger = logging.getLogger(__name__)

DEFAULT_IDLE_TIMEOUT_S = 300.0
MAX_IDLE_TIMEOUT_S = 600.0
FIRST_STEP_TIMEOUT_S = 180.0
CANCEL_CONFIRM_S = 15.0
RECENT_RESULTS_PER_DEVICE = 8
# Result metadata is cheap; a full-resolution JPEG for each of eight runs on
# hundreds of devices is not. This bound affects only optional history previews.
RECENT_SCREENSHOT_BYTES = 64 * 1024 * 1024
RECENT_RESULT_TTL_S = 6 * 3600


class PhoneConnection(Protocol):
    async def send_json(self, payload: dict[str, Any]) -> None: ...

    async def send_bytes(self, data: bytes) -> None: ...

    async def close(self, code: int, reason: str) -> None: ...


class MirrorViewer(Protocol):
    """A dashboard live-mirror socket: gets the phone's frames, sends actions."""

    async def send_text(self, text: str) -> None: ...

    async def send_bytes(self, data: bytes) -> None: ...

    async def close(self, code: int, reason: str) -> None: ...


VlmPayloadBuilder = Callable[[str, str, int], dict[str, Any] | None]
"""``(public_base_url, device_key, owner_id) -> connected.vlm`` (``None`` = no model)."""
PhoneSkillBundleProvider = Callable[[int, str], Awaitable[dict[str, Any] | None]]


class CompanionError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True)
class NeedsInteraction:
    """The phone paused and asks the caller for guidance (it waits ~60 s)."""

    task_id: str
    device_id: str
    message: str
    step: int
    screenshot: bytes | None


@dataclass(frozen=True)
class DeviceView:
    device_id: str
    user_id: int
    pairing_id: str
    model: str
    online: bool
    name: str = ""
    manufacturer: str = ""
    android_sdk: int | None = None
    screen_width: int | None = None
    screen_height: int | None = None
    battery_level: int | None = None
    is_charging: bool | None = None
    current_app: str = ""
    paired_at: int | None = None
    last_seen: float | None = None
    has_snapshot: bool = False
    vlm_ready: bool = False
    running_task_id: str | None = None
    running_task: str | None = None
    running_step: int | None = None
    policy_mode: str | None = None
    skill_bundle_version: int | None = None
    skill_sync_status: str | None = None
    supported_actions: tuple[str, ...] = ()
    supported_apps: tuple[str, ...] = ()
    xhs_policy_version: int | None = None
    xhs_read_version: int | None = None
    background_restricted: bool | None = None
    battery_optimized: bool | None = None
    power_save: bool | None = None
    not_ready_reason: str | None = None
    """Why a task would be refused right now; ``None`` = ready (or app too old to say)."""

    def to_dict(self) -> dict[str, Any]:
        return {
            "device_id": self.device_id,
            "name": self.name,
            "model": self.model,
            "manufacturer": self.manufacturer,
            "online": self.online,
            "android_sdk": self.android_sdk,
            "screen_width": self.screen_width,
            "screen_height": self.screen_height,
            "battery_level": self.battery_level,
            "is_charging": self.is_charging,
            "current_app": self.current_app,
            "paired_at": self.paired_at,
            "last_seen": self.last_seen,
            "has_snapshot": self.has_snapshot,
            "vlm_ready": self.vlm_ready,
            "running_task_id": self.running_task_id,
            "running_task": self.running_task,
            "running_step": self.running_step,
            "policy_mode": self.policy_mode,
            "skill_bundle_version": self.skill_bundle_version,
            "skill_sync_status": self.skill_sync_status,
            "supported_actions": list(self.supported_actions),
            "supported_apps": list(self.supported_apps),
            "xhs_policy_version": self.xhs_policy_version,
            "xhs_read_version": self.xhs_read_version,
            "background_restricted": self.background_restricted,
            "battery_optimized": self.battery_optimized,
            "power_save": self.power_save,
            "not_ready_reason": self.not_ready_reason,
        }


@dataclass
class _LiveDevice:
    device_id: str
    user_id: int
    key: str
    public_base_url: str
    conn: PhoneConnection
    info: PhoneInfo
    last_seen: float
    vlm_ready: bool = False
    frame: bytes | None = None
    frame_at: float | None = None
    frame_msg: dict[str, Any] | None = None
    """Latest mirror JSON frame, replayed to a viewer that just joined."""
    keyframe: bytes | None = None
    """Latest binary H.264 keyframe, so a new viewer can start decoding at once."""
    expected_skill_bundle: tuple[int, int, str] | None = None


@dataclass
class _RunningTask:
    task_id: str
    device_id: str
    task: str
    started_at: float
    idle_timeout_s: float
    last_activity: float
    step: int = 0
    events: asyncio.Queue[TaskResult | NeedsInteraction] = field(default_factory=asyncio.Queue)
    done: asyncio.Event = field(default_factory=asyncio.Event)
    guidance_ids: set[str] = field(default_factory=set)
    watchdog: asyncio.Task[None] | None = None


def new_task_id() -> str:
    return f"t_{int(time.time() * 1000)}_{secrets.token_hex(3)}"


class CompanionHub:
    def __init__(
        self,
        pairing: PairingStore,
        vlm_payload: VlmPayloadBuilder,
        *,
        first_step_timeout_s: float = FIRST_STEP_TIMEOUT_S,
        cancel_confirm_s: float = CANCEL_CONFIRM_S,
        stats: TaskStats | None = None,
    ) -> None:
        self.pairing = pairing
        self.stats = stats
        self.pair_requests = PairRequestStore()
        """Pending LAN pairing requests (in memory; see ``lan_pairing``)."""
        self._vlm_payload = vlm_payload
        self._first_step_timeout_s = first_step_timeout_s
        self._cancel_confirm_s = cancel_confirm_s
        self._live: dict[str, _LiveDevice] = {}
        self._running: dict[str, _RunningTask] = {}
        self._recent: dict[str, deque[TaskResult]] = {}
        self._screenshots: OrderedDict[tuple[str, str], int] = OrderedDict()
        self._screenshot_bytes = 0
        self._background: set[asyncio.Task[None]] = set()
        # device_id -> {viewer: requested fps}; the phone streams at the max.
        self._viewers: dict[str, dict[MirrorViewer, int]] = {}
        self._media_waiters: dict[tuple[str, str], asyncio.Future[dict[str, Any]]] = {}
        self.skill_bundle_provider: PhoneSkillBundleProvider | None = None

    def set_skill_bundle_provider(self, provider: PhoneSkillBundleProvider | None) -> None:
        """Install the host callback that authorizes and returns phone skills."""
        self.skill_bundle_provider = provider

    # ----- connection lifecycle -----

    async def attach(
        self,
        key: str,
        hello: AuthHello,
        conn: PhoneConnection,
        *,
        public_base_url: str,
    ) -> PairedDevice:
        """Authenticate a phone, register it and send ``connected``.

        Raises :class:`~...pairing.PairingError` for a bad key.
        """
        record = await asyncio.to_thread(
            self.pairing.authenticate, key, hello.device_id, model=hello.info.model
        )
        previous = self._live.get(hello.device_id)
        live = self._live[hello.device_id] = _LiveDevice(
            device_id=hello.device_id,
            user_id=record.user_id,
            key=key,
            public_base_url=public_base_url,
            conn=conn,
            info=hello.info,
            last_seen=time.time(),
        )
        if previous is not None and previous.conn is not conn:
            with contextlib.suppress(Exception):
                await previous.conn.close(4000, "replaced by a newer connection")
        await self._send_connected(live)
        logger.info("companion phone connected: %s (user %s)", hello.device_id, record.user_id)
        return record

    def detach(self, device_id: str, conn: PhoneConnection) -> None:
        """Forget *conn*; a late close from a replaced socket is ignored.

        A running task survives: the phone keeps working and replays its
        result after reconnecting, and the idle watchdog bounds the wait.
        """
        live = self._live.get(device_id)
        if live is not None and live.conn is conn:
            del self._live[device_id]
            logger.info("companion phone disconnected: %s", device_id)
            if self._viewers.get(device_id):
                self._spawn(self._drop_viewers(device_id))

    async def _send_connected(self, live: _LiveDevice) -> None:
        live.vlm_ready = False
        payload = self._vlm_payload(live.public_base_url, live.key, live.user_id)
        await live.conn.send_json(protocol.connected_message(live.device_id, payload))
        live.vlm_ready = bool(payload)

    async def refresh_credentials(self) -> None:
        """Re-send ``connected`` so phones pick up a changed VLM model."""
        for live in list(self._live.values()):
            with contextlib.suppress(Exception):
                await self._send_connected(live)

    async def handle_message(
        self, device_id: str, conn: PhoneConnection, msg: dict[str, Any]
    ) -> None:
        live = self._live.get(device_id)
        if live is None or live.conn is not conn:
            return
        live.last_seen = time.time()

        task_id = protocol.result_task_id(msg)
        if task_id is not None:
            await self._on_result(live, msg, task_id)
            return
        media_id = protocol.media_result_id(msg)
        if media_id is not None:
            result = protocol.parse_media_result(msg)
            waiter = self._media_waiters.pop((device_id, media_id), None)
            if waiter is not None and result is not None and not waiter.done():
                waiter.set_result(result)
            return
        progress = protocol.parse_progress(msg)
        if progress is not None:
            self._on_progress(live, progress)
            return
        frame = protocol.parse_mirror_frame(msg)
        if frame is not None:
            live.frame, live.frame_at = frame.jpeg, live.last_seen
            live.frame_msg = msg
            if frame.current_app:
                live.info = replace(live.info, current_app=frame.current_app)
            await self._broadcast(device_id, text=json.dumps(msg, ensure_ascii=False))
            return
        if msg.get("channel") == "skill":
            await self._on_skill_status(live, msg)
            return
        if msg.get("channel") == "control" and msg.get("event") == "device_info":
            self._on_device_info(live, msg)

    async def _on_skill_status(self, live: _LiveDevice, msg: dict[str, Any]) -> None:
        method = str(msg.get("method") or msg.get("type") or "")
        params = msg.get("params")
        if not isinstance(params, dict):
            return
        version = params.get("bundleVersion", params.get("syncVersion"))
        parsed_version = protocol._int_or_none(version)
        if method == "skill.hello":
            provider = self.skill_bundle_provider
            bundle = await provider(live.user_id, live.device_id) if provider is not None else None
            if bundle is None:
                live.info = replace(
                    live.info,
                    skill_bundle_version=parsed_version,
                    skill_sync_status="unknown",
                )
                return
            expected = protocol.skill_bundle_identity(bundle)
            if expected is None:
                live.info = replace(live.info, skill_sync_status="error")
                return
            live.expected_skill_bundle = expected
            if protocol.skill_message_identity(params) == expected:
                live.info = replace(
                    live.info,
                    skill_bundle_version=expected[1],
                    skill_sync_status="current",
                )
                return
            await live.conn.send_json(protocol.skill_sync_message(bundle))
            status = "syncing"
        elif method in {"skill.ack", "skill.acknowledged"}:
            status = (
                "current"
                if protocol.skill_message_identity(params) == live.expected_skill_bundle
                else "error"
            )
        elif method in {"skill.nack", "skill.error"}:
            status = (
                "incompatible" if str(params.get("code", "")).upper() == "INCOMPATIBLE" else "error"
            )
        else:
            return
        live.info = replace(
            live.info,
            skill_bundle_version=parsed_version
            if parsed_version is not None
            else live.info.skill_bundle_version,
            skill_sync_status=status,
        )

    def _on_device_info(self, live: _LiveDevice, msg: dict[str, Any]) -> None:
        refreshed = protocol.parse_phone_info(
            {
                "currentApp": msg.get("currentApp"),
                "batteryLevel": msg.get("batteryLevel"),
                "isCharging": msg.get("isCharging"),
                "policyMode": msg.get("policyMode", msg.get("devicePolicyMode")),
                "skillBundleVersion": msg.get("skillBundleVersion", msg.get("bundleVersion")),
                "skillSyncStatus": msg.get("skillSyncStatus"),
                "supportedActions": msg.get("supportedActions"),
                "supportedApps": msg.get("supportedApps"),
                "backgroundRestricted": msg.get("backgroundRestricted"),
                "batteryOptimized": msg.get("batteryOptimized"),
                "powerSave": msg.get("powerSave"),
                "accessibilityEnabled": msg.get("accessibilityEnabled"),
                "screenOn": msg.get("screenOn"),
                "deviceLocked": msg.get("deviceLocked"),
            }
        )
        live.info = replace(
            live.info,
            current_app=refreshed.current_app or live.info.current_app,
            battery_level=refreshed.battery_level
            if refreshed.battery_level is not None
            else live.info.battery_level,
            is_charging=refreshed.is_charging
            if refreshed.is_charging is not None
            else live.info.is_charging,
            policy_mode=refreshed.policy_mode or live.info.policy_mode,
            skill_bundle_version=refreshed.skill_bundle_version
            if refreshed.skill_bundle_version is not None
            else live.info.skill_bundle_version,
            skill_sync_status=refreshed.skill_sync_status or live.info.skill_sync_status,
            supported_actions=refreshed.supported_actions or live.info.supported_actions,
            # An explicitly empty list withdraws the last available app. A heartbeat
            # without an app list (or a malformed update) must retain the previous one.
            supported_apps=refreshed.supported_apps
            if msg.get("supportedApps") == [] or refreshed.supported_apps
            else live.info.supported_apps,
            background_restricted=refreshed.background_restricted
            if refreshed.background_restricted is not None
            else live.info.background_restricted,
            battery_optimized=refreshed.battery_optimized
            if refreshed.battery_optimized is not None
            else live.info.battery_optimized,
            power_save=refreshed.power_save
            if refreshed.power_save is not None
            else live.info.power_save,
            accessibility_enabled=refreshed.accessibility_enabled
            if refreshed.accessibility_enabled is not None
            else live.info.accessibility_enabled,
            screen_on=refreshed.screen_on
            if refreshed.screen_on is not None
            else live.info.screen_on,
            device_locked=refreshed.device_locked
            if refreshed.device_locked is not None
            else live.info.device_locked,
        )

    async def _on_result(self, live: _LiveDevice, msg: dict[str, Any], task_id: str) -> None:
        result = protocol.parse_result(msg, device_id=live.device_id)
        # Ack everything, replays included, or the phone resends on every reconnect.
        with contextlib.suppress(Exception):
            await live.conn.send_json(protocol.result_ack_message(task_id))
        if result is None:
            return
        running = self._running.get(live.device_id)
        if running is not None and task_id in running.guidance_ids:
            return  # transport receipt for delivered guidance, not the task result
        if running is not None and running.task_id == task_id:
            self._finish(running, result)
        else:
            self._remember(result)

    def _on_progress(self, live: _LiveDevice, progress: protocol.TaskProgress) -> None:
        running = self._running.get(live.device_id)
        if running is None or running.task_id != progress.task_id:
            return
        running.last_activity = time.monotonic()
        running.step = max(running.step, progress.step)
        policy_mode = progress.metadata.get("policyMode")
        if isinstance(policy_mode, str) and policy_mode:
            live.info = replace(live.info, policy_mode=policy_mode)
        supported_apps = protocol._str_tuple(progress.metadata.get("supportedApps"))
        if supported_apps:
            live.info = replace(live.info, supported_apps=supported_apps)
        supported_actions = protocol._str_tuple(progress.metadata.get("supportedActions"))
        if supported_actions:
            live.info = replace(live.info, supported_actions=supported_actions)
        skill_bundle_version = protocol._int_or_none(progress.metadata.get("skillBundleVersion"))
        if skill_bundle_version is not None:
            live.info = replace(live.info, skill_bundle_version=skill_bundle_version)
        skill_sync_status = progress.metadata.get("skillSyncStatus")
        if isinstance(skill_sync_status, str) and skill_sync_status:
            live.info = replace(live.info, skill_sync_status=skill_sync_status)
        shot = progress.screenshot or progress.interaction_screenshot
        if shot:
            live.frame, live.frame_at = shot, live.last_seen
        if progress.interaction_message is not None:
            running.events.put_nowait(
                NeedsInteraction(
                    task_id=running.task_id,
                    device_id=running.device_id,
                    message=progress.interaction_message,
                    step=progress.step,
                    screenshot=progress.interaction_screenshot or progress.screenshot,
                )
            )

    # ----- tasks -----

    async def run_task(
        self,
        device_id: str,
        task: str,
        *,
        max_steps: int | None = None,
        idle_timeout_s: float = DEFAULT_IDLE_TIMEOUT_S,
        guidance: str | None = None,
        session_id: str | None = None,
        task_policy: dict[str, Any] | None = None,
        task_id: str | None = None,
    ) -> TaskResult | NeedsInteraction:
        """Run *task* on the phone and wait for its result or a guidance request.

        With ``session_id`` naming the running task, *guidance* is delivered to
        it and the wait resumes instead of starting a new task. A ``session_id``
        that names no running task raises ``SESSION_NOT_RUNNING``.
        """
        live = self._live.get(device_id)
        if live is None:
            raise CompanionError("DEVICE_OFFLINE", f"phone {device_id} is not connected")
        running = self._running.get(device_id)
        if running is not None and session_id and session_id == running.task_id:
            if not guidance:
                return await self._await(running)
            guidance_id = new_task_id()
            running.guidance_ids.add(guidance_id)
            running.last_activity = time.monotonic()
            await live.conn.send_json(
                protocol.execute_message(
                    guidance_id,
                    running.task,
                    guidance=guidance,
                    session_id=session_id,
                    task_policy=task_policy,
                )
            )
            return await self._await(running)
        if session_id:
            # Sent on, it would make the phone run the whole task again from
            # step 0: its app has nothing to resume once the task has ended.
            raise CompanionError(
                "SESSION_NOT_RUNNING",
                f"task {session_id} is no longer running on phone {device_id}; nothing was "
                "sent. Read its outcome with phone_get_task_result, and start the task "
                "again without session_id only if it still needs doing",
            )
        if running is not None:
            raise CompanionError(
                "TASK_ALREADY_RUNNING",
                f"phone {device_id} is already running task {running.task_id}",
            )
        not_ready = protocol.not_ready_reason(live.info)
        if not_ready is not None:
            # Sent anyway, the task would burn its steps on a screen it cannot act on.
            raise CompanionError(
                "DEVICE_NOT_READY",
                f"phone {device_id} cannot run a task right now ({not_ready}); nothing was "
                "sent. "
                + (
                    "Its accessibility service is off: it must be re-enabled on the phone"
                    if not_ready == "ACCESSIBILITY_OFF"
                    else "It is locked: it must be unlocked on the phone"
                ),
            )

        now = time.monotonic()
        running = _RunningTask(
            task_id=task_id or new_task_id(),
            device_id=device_id,
            task=task,
            started_at=now,
            idle_timeout_s=max(1.0, min(idle_timeout_s, MAX_IDLE_TIMEOUT_S)),
            last_activity=now,
        )
        self._running[device_id] = running
        try:
            await live.conn.send_json(
                protocol.execute_message(
                    running.task_id,
                    task,
                    max_steps=max_steps,
                    guidance=guidance,
                    session_id=session_id,
                    task_policy=task_policy,
                )
            )
        except Exception as exc:
            self._finish(running, self._failed(running, "SEND_FAILED", str(exc)))
            raise CompanionError("SEND_FAILED", f"could not reach phone {device_id}") from exc
        running.watchdog = asyncio.create_task(
            self._watch(running), name=f"companion-task-{running.task_id}"
        )
        return await self._await(running)

    async def push_media(
        self,
        device_id: str,
        media: list[dict[str, Any]],
        *,
        album: str = "Tabby",
        timeout_s: float = 35.0,
    ) -> list[dict[str, Any]]:
        """Push media one file at a time and return each phone receipt."""
        live = self._live.get(device_id)
        if live is None:
            raise CompanionError("DEVICE_OFFLINE", f"phone {device_id} is not connected")
        results: list[dict[str, Any]] = []
        for item in media:
            media_id = str(item.get("mediaId") or item.get("media_id") or secrets.token_hex(8))
            message = protocol.media_push_message(
                media_id,
                str(item.get("filename", "")),
                str(item.get("mimeType", item.get("mime_type", "application/octet-stream"))),
                str(item.get("dataBase64", item.get("data_base64", ""))),
                album=album,
            )
            waiter: asyncio.Future[dict[str, Any]] = asyncio.get_running_loop().create_future()
            self._media_waiters[(device_id, media_id)] = waiter
            try:
                await live.conn.send_json(message)
                result = await asyncio.wait_for(waiter, timeout=max(0.1, timeout_s))
            except TimeoutError:
                result = {"mediaId": media_id, "success": False, "error": "MEDIA_TIMEOUT"}
            except Exception as exc:
                result = {"mediaId": media_id, "success": False, "error": str(exc)}
            finally:
                self._media_waiters.pop((device_id, media_id), None)
            results.append(result)
        return results

    async def _await(self, running: _RunningTask) -> TaskResult | NeedsInteraction:
        try:
            return await running.events.get()
        except asyncio.CancelledError:
            # The caller (an agent turn) was stopped: stop the phone too.
            if not running.done.is_set():
                self._spawn(self._cancel_quietly(running))
            raise

    async def _cancel_quietly(self, running: _RunningTask) -> None:
        with contextlib.suppress(Exception):
            await self._cancel(running)

    async def _watch(self, running: _RunningTask) -> None:
        while not running.done.is_set():
            now = time.monotonic()
            first_deadline = (
                running.started_at + self._first_step_timeout_s if running.step < 1 else None
            )
            idle_deadline = running.last_activity + running.idle_timeout_s
            if first_deadline is not None and now >= first_deadline:
                reason = "NO_FIRST_STEP"
            elif now >= idle_deadline:
                reason = "TIMEOUT"
            else:
                wake = min(d for d in (first_deadline, idle_deadline) if d is not None)
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(running.done.wait(), timeout=wake - now)
                continue
            logger.info("companion task %s timed out: %s", running.task_id, reason)
            await self._cancel(running, reason=reason)
            return

    async def cancel_task(self, device_id: str, task_id: str | None = None) -> TaskResult:
        running = self._running.get(device_id)
        if running is None or (task_id not in (None, "", "current", running.task_id)):
            raise CompanionError("NO_RUNNING_TASK", f"no matching task is running on {device_id}")
        return await self._cancel(running)

    async def _cancel(self, running: _RunningTask, *, reason: str | None = None) -> TaskResult:
        live = self._live.get(running.device_id)
        if live is not None:
            with contextlib.suppress(Exception):
                await live.conn.send_json(protocol.cancel_message(running.task_id))
        with contextlib.suppress(TimeoutError):
            await asyncio.wait_for(running.done.wait(), timeout=self._cancel_confirm_s)
        if not running.done.is_set():
            code = reason or "CANCEL_NOT_CONFIRMED"
            message = {
                "NO_FIRST_STEP": "the phone made no progress after accepting the task",
                "TIMEOUT": "no progress from the phone within the idle timeout",
            }.get(code, "the phone did not confirm the cancellation")
            self._finish(running, self._failed(running, code, message))
        found = self.find_result(running.task_id)
        return found or self._failed(running, reason or "CANCELLED", "cancelled")

    def _failed(self, running: _RunningTask, code: str, message: str) -> TaskResult:
        return TaskResult(
            task_id=running.task_id,
            device_id=running.device_id,
            status="aborted" if code == "CANCEL_NOT_CONFIRMED" else "error",
            message=message,
            total_steps=running.step,
            duration_ms=int((time.monotonic() - running.started_at) * 1000),
            error_code=code,
        )

    def _finish(self, running: _RunningTask, result: TaskResult) -> None:
        if running.done.is_set():
            return
        running.done.set()
        if self._running.get(running.device_id) is running:
            del self._running[running.device_id]
        self._remember(result)
        running.events.put_nowait(result)

    def _remember(self, result: TaskResult) -> None:
        bucket = self._recent.setdefault(result.device_id, deque(maxlen=RECENT_RESULTS_PER_DEVICE))
        for idx, existing in enumerate(bucket):
            if existing.task_id == result.task_id:
                # A real phone result supersedes a locally synthesized timeout.
                if existing.error_code in {"TIMEOUT", "NO_FIRST_STEP", "CANCEL_NOT_CONFIRMED"}:
                    self._forget_screenshot(existing)
                    bucket[idx] = result
                    self._track_screenshot(result)
                return
        if len(bucket) == bucket.maxlen:
            self._forget_screenshot(bucket[0])
        bucket.append(result)
        self._track_screenshot(result)
        if self.stats is not None:
            # Counted once per task, here. A phone result that later replaces a
            # timeout the hub wrote itself stays counted as that timeout.
            self._spawn(asyncio.to_thread(self.stats.record, result))

    def _forget_screenshot(self, result: TaskResult) -> None:
        self._screenshot_bytes -= self._screenshots.pop((result.device_id, result.task_id), 0)

    def _track_screenshot(self, result: TaskResult) -> None:
        if not result.final_screenshot:
            return
        size = len(result.final_screenshot)
        self._screenshots[result.device_id, result.task_id] = size
        self._screenshot_bytes += size
        while self._screenshot_bytes > RECENT_SCREENSHOT_BYTES:
            (device_id, task_id), size = self._screenshots.popitem(last=False)
            self._screenshot_bytes -= size
            bucket = self._recent[device_id]
            for idx, saved in enumerate(bucket):
                if saved.task_id == task_id:
                    # Never mutate a live receipt awaited by a plugin or its evidence store.
                    bucket[idx] = replace(saved, final_screenshot=None)
                    break

    # ----- live mirror -----

    def _spawn(self, coro: Any) -> None:
        task = asyncio.create_task(coro)
        self._background.add(task)
        task.add_done_callback(self._background.discard)

    async def handle_binary(self, device_id: str, conn: PhoneConnection, data: bytes) -> None:
        """Fan H.264 (``0x01``) and clipboard (``0x00``) frames out to viewers."""
        live = self._live.get(device_id)
        if live is None or live.conn is not conn or not data:
            return
        live.last_seen = time.time()
        if data[0] == protocol.H264_FRAME_TYPE:
            if protocol.is_h264_keyframe(data):
                live.keyframe = data
        elif data[0] != protocol.CLIPBOARD_FRAME_TYPE:
            return
        await self._broadcast(device_id, data=data)

    async def add_viewer(
        self, device_id: str, viewer: MirrorViewer, *, fps: int = protocol.LIVE_MIRROR_FPS
    ) -> None:
        """Subscribe *viewer* (live view ~30 fps, card thumbnail ~1 fps).

        Every join re-sends ``start`` at the highest fps any viewer wants: it
        never downgrades a live view, and in H.264 mode it makes the phone emit
        a fresh keyframe so the new viewer can decode at once.
        """
        live = self._live.get(device_id)
        if live is None:
            raise CompanionError("DEVICE_OFFLINE", f"phone {device_id} is not connected")
        viewers = self._viewers.setdefault(device_id, {})
        viewers[viewer] = fps
        try:
            await live.conn.send_json(
                protocol.mirror_start_message(device_id, max(viewers.values()))
            )
            if live.frame_msg is not None:
                await viewer.send_text(json.dumps(live.frame_msg, ensure_ascii=False))
            if live.keyframe is not None:
                await viewer.send_bytes(live.keyframe)
        except (Exception, asyncio.CancelledError):
            # A card may scroll out of the viewport before its first frame arrives.
            await self.remove_viewer(device_id, viewer)
            raise

    async def remove_viewer(self, device_id: str, viewer: MirrorViewer) -> None:
        viewers = self._viewers.get(device_id)
        if viewers is None or viewers.pop(viewer, None) is None:
            return
        live = self._live.get(device_id)
        if not viewers:
            del self._viewers[device_id]
            # Nobody is watching: stop the stream. Once screen capture is granted
            # the phone would otherwise keep pushing H.264 indefinitely.
            message = protocol.mirror_stop_message(device_id)
        else:
            message = protocol.mirror_start_message(device_id, max(viewers.values()))
        if live is not None:
            with contextlib.suppress(Exception):
                await live.conn.send_json(message)

    async def mirror_action(self, device_id: str, action: dict[str, Any] | bytes) -> bool:
        """Forward a viewer action: JSON is wrapped, binary control frames pass as-is."""
        live = self._live.get(device_id)
        if live is None:
            return False
        if isinstance(action, bytes):
            await live.conn.send_bytes(action)
            return True
        message = protocol.mirror_action_message(device_id, action)
        if message is None:
            return False
        await live.conn.send_json(message)
        return True

    async def _broadcast(
        self, device_id: str, *, text: str | None = None, data: bytes | None = None
    ) -> None:
        for viewer in list(self._viewers.get(device_id, ())):
            try:
                if text is not None:
                    await viewer.send_text(text)
                if data is not None:
                    await viewer.send_bytes(data)
            except Exception:
                # Drop to thumbnail FPS or stop the phone's stream on a broken socket.
                await self.remove_viewer(device_id, viewer)

    async def _drop_viewers(self, device_id: str) -> None:
        notice = json.dumps({"channel": "mirror", "type": "device_disconnected"})
        for viewer in list(self._viewers.pop(device_id, ())):
            with contextlib.suppress(Exception):
                await viewer.send_text(notice)
                await viewer.close(1000, "phone disconnected")

    # ----- queries -----

    def find_result(self, task_id: str) -> TaskResult | None:
        for bucket in self._recent.values():
            for result in bucket:
                if result.task_id == task_id:
                    return result
        return None

    def recent_results(self, device_ids: set[str] | None = None) -> list[TaskResult]:
        """Newest first; ``device_ids`` limits the scan (``None`` = all devices)."""
        cutoff = time.time() - RECENT_RESULT_TTL_S
        out = [
            r
            for device_id, bucket in self._recent.items()
            if device_ids is None or device_id in device_ids
            for r in bucket
            if r.finished_at >= cutoff
        ]
        out.sort(key=lambda r: r.finished_at, reverse=True)
        return out

    def owner_of(self, device_id: str) -> int | None:
        live = self._live.get(device_id)
        if live is not None:
            return live.user_id
        record = self.pairing.get(device_id)
        return record.user_id if record is not None else None

    def list_devices(self, user_id: int | None = None) -> list[DeviceView]:
        """Paired devices (``user_id`` = only that owner's), online ones first."""
        views: list[DeviceView] = []
        for record in self.pairing.list_claimed(user_id):
            device_id = record.device_id or ""
            live = self._live.get(device_id)
            running = self._running.get(device_id)
            info = live.info if live is not None else PhoneInfo(model=record.model)
            views.append(
                DeviceView(
                    device_id=device_id,
                    user_id=record.user_id,
                    pairing_id=record.pairing_id,
                    name=record.name,
                    model=info.model or record.model,
                    online=live is not None,
                    vlm_ready=bool(live and live.vlm_ready),
                    manufacturer=info.manufacturer,
                    android_sdk=info.android_sdk,
                    screen_width=info.screen_width,
                    screen_height=info.screen_height,
                    battery_level=info.battery_level,
                    is_charging=info.is_charging,
                    current_app=info.current_app,
                    paired_at=record.claimed_at,
                    last_seen=live.last_seen if live is not None else None,
                    has_snapshot=bool(live is not None and live.frame),
                    running_task_id=running.task_id if running else None,
                    running_task=running.task if running else None,
                    running_step=running.step if running else None,
                    policy_mode=info.policy_mode,
                    skill_bundle_version=info.skill_bundle_version,
                    skill_sync_status=info.skill_sync_status,
                    supported_actions=info.supported_actions,
                    supported_apps=info.supported_apps,
                    xhs_policy_version=info.xhs_policy_version,
                    xhs_read_version=info.xhs_read_version,
                    background_restricted=info.background_restricted,
                    battery_optimized=info.battery_optimized,
                    power_save=info.power_save,
                    not_ready_reason=protocol.not_ready_reason(info),
                )
            )
        views.sort(key=lambda v: (not v.online, v.model, v.device_id))
        return views

    def snapshot(self, device_id: str) -> bytes | None:
        live = self._live.get(device_id)
        return live.frame if live is not None else None

    # ----- admin -----

    async def unpair(self, device_id: str) -> bool:
        removed = await asyncio.to_thread(self.pairing.remove, device_id)
        running = self._running.get(device_id)
        live = self._live.pop(device_id, None)
        if running is not None:
            if live is not None:
                with contextlib.suppress(Exception):
                    await live.conn.send_json(protocol.cancel_message(running.task_id))
            self._finish(running, self._failed(running, "UNPAIRED", "the phone was unpaired"))
        if live is not None:
            with contextlib.suppress(Exception):
                await live.conn.close(4003, "unpaired")
        await self._drop_viewers(device_id)
        return removed is not None

    async def rename(self, device_id: str, name: str) -> bool:
        record = await asyncio.to_thread(self.pairing.rename, device_id, name)
        return record is not None

    async def shutdown(self) -> None:
        for running in list(self._running.values()):
            if running.watchdog is not None:
                running.watchdog.cancel()
        for task in list(self._background):
            task.cancel()
        for device_id in list(self._viewers):
            await self._drop_viewers(device_id)
        for live in list(self._live.values()):
            with contextlib.suppress(Exception):
                await live.conn.close(1001, "server shutting down")
        self._live.clear()
        self._running.clear()
