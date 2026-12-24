"""Agent tools for companion phones: hand a whole task to the on-phone agent."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Annotated, Any

from langchain_core.tools import StructuredTool
from langgraph.config import get_config
from pydantic import Field

from octop.infra.control.mobile.companion.hub import (
    DEFAULT_IDLE_TIMEOUT_S,
    MAX_IDLE_TIMEOUT_S,
    CompanionError,
    CompanionHub,
    DeviceView,
    NeedsInteraction,
)
from octop.infra.control.mobile.companion.protocol import TaskResult
from octop.infra.users.permissions import stored_user_has_permission

PHONE_LIST_DEVICES = "phone_list_devices"
PHONE_RUN_TASK = "phone_run_task"
PHONE_RUN_TASK_BATCH = "phone_run_task_batch"
PHONE_CANCEL_TASK = "phone_cancel_task"
PHONE_GET_TASK_RESULT = "phone_get_task_result"
PHONE_TOOL_NAMES = frozenset(
    {
        PHONE_LIST_DEVICES,
        PHONE_RUN_TASK,
        PHONE_RUN_TASK_BATCH,
        PHONE_CANCEL_TASK,
        PHONE_GET_TASK_RESULT,
    }
)

_SCREENSHOT_DIR = "outbound/screenshots"

_RUN_TASK_DESCRIPTION = """\
Run a natural-language task on a paired Android phone (Octop companion app).
The phone runs its own agent loop (screenshot -> vision model -> tap/type/swipe/
open app -> repeat) and returns when the task is done.

Send the WHOLE task in one call; do not split it into steps yourself, e.g.
"打开设置，查看 Android 版本后回到桌面" or "open WeChat and send Zhang San: dinner tonight?".
A task usually takes 1-5 minutes (each phone step is ~10-20 s).

If the result status is "needs_interaction", the phone paused for a decision:
read the question (and the screenshot via read_file if useful), then call this
tool again within ~60 s with the same task, session_id from the result and your
decision as guidance. If that answers SESSION_NOT_RUNNING the task ended meanwhile
and nothing was re-run: read its outcome with phone_get_task_result first.
The final screen is saved to screenshot_path; a "blocked" result carries the
phone's reason in block_reason.

An unsuccessful result says what kind of failure it was in failure_class and
whether repeating the task makes sense in retry: "no" (same outcome), "safe"
(nothing was done on the phone) or "check_first" (the phone may have acted —
look before repeating anything that sends, posts or pays)."""

_RUN_TASK_BATCH_DESCRIPTION = """\
Run the SAME natural-language task on several paired phones at once and wait for
all of them. Use it instead of calling phone_run_task once per phone.

Without device_ids it runs on every phone that is online, idle and ready; phones
that are offline, busy or not ready are listed under skipped and get nothing.
Each entry of results has the same fields as a phone_run_task result. A phone
that pauses for a decision comes back as "needs_interaction": answer it with
phone_run_task (session_id + guidance) for that phone. counts sums the outcomes."""

_TARGET_PACKAGES = Field(
    description="Android package name(s) of the app(s) the task is about, e.g. "
    '["com.tencent.wework"]. Lets the phone load that app\'s skills from step 0 '
    "instead of guessing the app from the task text. Omit when unsure. Ignored "
    "when resuming with session_id."
)
_SUCCESS_CRITERIA = Field(
    description="What must be true for the task to count as done, in one or two "
    'sentences the phone can check on screen, e.g. "the message shows as sent in '
    'the chat". Without it the phone decides by itself when to stop.'
)
_EXPECTED_OUTPUT = Field(
    description="What the result message must contain, e.g. \"each product's name and "
    'price, one per line". Use it whenever you need data back, not just an action.'
)
_MAX_STEPS = Field(description="Usually omit (phone default 100). Only to stop earlier.", ge=1)
_TIMEOUT_S = Field(
    description="Seconds without any progress from the phone before giving up "
    "(not a total budget).",
    ge=30,
    le=MAX_IDLE_TIMEOUT_S,
)


def compose_task(task: str, success_criteria: str | None, expected_output: str | None) -> str:
    """The task text the phone gets: the request, then its contract.

    The phone app has no fields for these yet, so they travel in the text, in
    a fixed shape its model sees the same way every time.
    """
    parts = [task.strip()]
    if success_criteria and success_criteria.strip():
        parts.append(f"完成条件：{success_criteria.strip()}")
    if expected_output and expected_output.strip():
        parts.append(f"结果需包含：{expected_output.strip()}")
    return "\n\n".join(parts)


def _tool_ctx() -> dict[str, Any]:
    return get_config().get("configurable") or {}


def _caller(ctx: dict[str, Any], user_repo: Any) -> int | None:
    """Return the caller's user id (``None`` = admin, sees every phone)."""
    raw = ctx.get("user")
    if raw is None:
        raise ValueError("missing configurable.user")
    if ctx.get("user_is_admin"):
        return None
    row = user_repo.get(int(raw))
    if row is None or not stored_user_has_permission(row.role, row.permissions, "mobile"):
        raise ValueError("mobile permission required")
    return int(raw)


def _visible(hub: CompanionHub, owner: int | None) -> list[DeviceView]:
    return hub.list_devices(owner)


def _resolve_device(hub: CompanionHub, owner: int | None, device_id: str | None) -> str:
    devices = _visible(hub, owner)
    if not devices:
        raise ValueError(
            "No phone is paired. Ask the user to open Remote Phone -> Companion app in the "
            "Octop dashboard, install the app on the phone and scan the pairing QR code."
        )
    picked = (device_id or "").strip()
    if picked:
        if picked not in {d.device_id for d in devices}:
            raise ValueError(f"unknown phone {picked}; call {PHONE_LIST_DEVICES} first")
        return picked
    online = [d for d in devices if d.online]
    if len(online) == 1:
        return online[0].device_id
    if not online:
        raise ValueError("no paired phone is online; ask the user to open the app on the phone")
    ids = ", ".join(d.device_id for d in online)
    raise ValueError(f"several phones are online ({ids}); pass device_id")


def _seconds(ms: int) -> float:
    return round(ms / 1000, 1)


def build_phone_tools(
    hub: CompanionHub,
    *,
    user_repo: Any,
    workspace_for: Callable[[str], Any] | None = None,
) -> list[StructuredTool]:
    """Companion-phone tools; permission and ownership are checked per call."""

    async def _save_screenshot(ctx: dict[str, Any], data: bytes | None, name: str) -> str | None:
        agent_id = str(ctx.get("agent_id") or "").strip()
        workspace = workspace_for(agent_id) if data and agent_id and workspace_for else None
        if workspace is None or data is None:
            return None
        stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        rel = f"{_SCREENSHOT_DIR}/phone_{stamp}_{name}.jpg"
        await asyncio.to_thread(workspace.upload_bytes, rel, data)
        return rel

    async def _result_payload(
        ctx: dict[str, Any], result: TaskResult, *, with_screenshot: bool = True
    ) -> dict[str, Any]:
        shot = result.final_screenshot if with_screenshot else None
        return {
            "device_id": result.device_id,
            "task_id": result.task_id,
            "status": result.status,
            "success": result.success,
            "message": result.message,
            "error_code": result.error_code,
            "block_reason": result.block_reason,
            "failure_class": result.failure_class,
            "retry": result.retry,
            "steps": result.total_steps,
            "duration_s": _seconds(result.duration_ms),
            "screenshot_path": await _save_screenshot(ctx, shot, f"{result.task_id}_final"),
        }

    async def phone_list_devices() -> str:
        try:
            owner = _caller(_tool_ctx(), user_repo)
            devices = [d.to_dict() for d in _visible(hub, owner)]
            return json.dumps({"devices": devices}, ensure_ascii=False)
        except Exception as exc:
            return json.dumps({"error": str(exc)}, ensure_ascii=False)

    async def _run_one(
        ctx: dict[str, Any],
        serial: str,
        task: str,
        *,
        guidance: str | None = None,
        session_id: str | None = None,
        target_packages: list[str] | None = None,
        max_steps: int | None = None,
        timeout_s: float = DEFAULT_IDLE_TIMEOUT_S,
    ) -> dict[str, Any]:
        session = (session_id or "").strip() or None
        packages = [p.strip() for p in target_packages or [] if p.strip()]
        try:
            outcome = await hub.run_task(
                serial,
                task,
                max_steps=max_steps,
                idle_timeout_s=timeout_s,
                guidance=(guidance or "").strip() or None,
                session_id=session,
                # Only the app scope: the rest of taskPolicy can relax phone-side
                # gates (the comment allowlist) and is not the model's to set.
                task_policy={"targetPackages": packages} if packages and not session else None,
            )
        except CompanionError as exc:
            return {"device_id": serial, "error": str(exc), "error_code": exc.code}
        if isinstance(outcome, NeedsInteraction):
            return {
                "device_id": outcome.device_id,
                "status": "needs_interaction",
                "session_id": outcome.task_id,
                "question": outcome.message,
                "step": outcome.step,
                "screenshot_path": await _save_screenshot(
                    ctx, outcome.screenshot, f"{outcome.task_id}_step{outcome.step}"
                ),
            }
        return await _result_payload(ctx, outcome)

    async def phone_run_task(
        task: Annotated[str, Field(description="The complete natural-language task.")],
        device_id: Annotated[
            str | None,
            Field(description="Phone id from phone_list_devices; optional with one phone online."),
        ] = None,
        guidance: Annotated[
            str | None,
            Field(description="Your decision when resuming a needs_interaction pause."),
        ] = None,
        session_id: Annotated[
            str | None,
            Field(description="session_id from a needs_interaction result, to resume it."),
        ] = None,
        target_packages: Annotated[list[str] | None, _TARGET_PACKAGES] = None,
        success_criteria: Annotated[str | None, _SUCCESS_CRITERIA] = None,
        expected_output: Annotated[str | None, _EXPECTED_OUTPUT] = None,
        max_steps: Annotated[int | None, _MAX_STEPS] = None,
        timeout_s: Annotated[float, _TIMEOUT_S] = DEFAULT_IDLE_TIMEOUT_S,
    ) -> str:
        ctx = _tool_ctx()
        try:
            owner = _caller(ctx, user_repo)
            serial = _resolve_device(hub, owner, device_id)
            payload = await _run_one(
                ctx,
                serial,
                compose_task(task, success_criteria, expected_output),
                guidance=guidance,
                session_id=session_id,
                target_packages=target_packages,
                max_steps=max_steps,
                timeout_s=timeout_s,
            )
            return json.dumps(payload, ensure_ascii=False)
        except Exception as exc:
            return json.dumps({"error": str(exc)}, ensure_ascii=False)

    async def phone_run_task_batch(
        task: Annotated[
            str, Field(description="The complete natural-language task, the same for every phone.")
        ],
        device_ids: Annotated[
            list[str] | None,
            Field(
                description="Phone ids from phone_list_devices. Omit to use every phone "
                "that is online, idle and ready."
            ),
        ] = None,
        target_packages: Annotated[list[str] | None, _TARGET_PACKAGES] = None,
        success_criteria: Annotated[str | None, _SUCCESS_CRITERIA] = None,
        expected_output: Annotated[str | None, _EXPECTED_OUTPUT] = None,
        max_steps: Annotated[int | None, _MAX_STEPS] = None,
        timeout_s: Annotated[float, _TIMEOUT_S] = DEFAULT_IDLE_TIMEOUT_S,
    ) -> str:
        ctx = _tool_ctx()
        try:
            owner = _caller(ctx, user_repo)
            visible = {d.device_id: d for d in _visible(hub, owner)}
            wanted = list(dict.fromkeys(i.strip() for i in device_ids or [] if i.strip()))
            unknown = [i for i in wanted if i not in visible]
            if unknown:
                raise ValueError(
                    f"unknown phone(s) {', '.join(unknown)}; call {PHONE_LIST_DEVICES} first"
                )
            chosen: list[str] = []
            skipped: list[dict[str, str]] = []
            for view in (visible[i] for i in wanted) if wanted else visible.values():
                reason = (
                    "offline"
                    if not view.online
                    else "busy"
                    if view.running_task_id
                    else view.not_ready_reason
                )
                if reason:
                    skipped.append({"device_id": view.device_id, "reason": reason})
                else:
                    chosen.append(view.device_id)
            text = compose_task(task, success_criteria, expected_output)
            results = await asyncio.gather(
                *(
                    _run_one(
                        ctx,
                        serial,
                        text,
                        target_packages=target_packages,
                        max_steps=max_steps,
                        timeout_s=timeout_s,
                    )
                    for serial in chosen
                )
            )
            counts: dict[str, int] = {}
            for item in results:
                key = str(item.get("status") or item.get("error_code") or "error")
                counts[key] = counts.get(key, 0) + 1
            return json.dumps(
                {"results": results, "skipped": skipped, "counts": counts}, ensure_ascii=False
            )
        except Exception as exc:
            return json.dumps({"error": str(exc)}, ensure_ascii=False)

    async def phone_cancel_task(
        device_id: Annotated[
            str | None, Field(description="Phone id; optional with one phone online.")
        ] = None,
        task_id: Annotated[
            str | None, Field(description="Task to cancel; defaults to the running one.")
        ] = None,
    ) -> str:
        ctx = _tool_ctx()
        try:
            owner = _caller(ctx, user_repo)
            serial = _resolve_device(hub, owner, device_id)
            result = await hub.cancel_task(serial, task_id)
            return json.dumps(await _result_payload(ctx, result), ensure_ascii=False)
        except CompanionError as exc:
            return json.dumps({"error": str(exc), "error_code": exc.code}, ensure_ascii=False)
        except Exception as exc:
            return json.dumps({"error": str(exc)}, ensure_ascii=False)

    async def phone_get_task_result(
        task_id: Annotated[
            str | None, Field(description="Exact task id; omit to list recent results.")
        ] = None,
        device_id: Annotated[str | None, Field(description="Only this phone's results.")] = None,
        limit: Annotated[int, Field(description="Max results when listing.", ge=1, le=20)] = 5,
    ) -> str:
        ctx = _tool_ctx()
        try:
            owner = _caller(ctx, user_repo)
            visible = {d.device_id for d in _visible(hub, owner)}
            if device_id:
                visible &= {device_id.strip()}
            results = hub.recent_results(visible)
            if task_id:
                results = [r for r in results if r.task_id == task_id.strip()]
                if not results and hub.journal:
                    for serial in visible:
                        binding = hub.binding_for(serial, owner)
                        saved = await hub.saved_result(binding, task_id.strip())
                        if saved:
                            results.append(saved)
                            if len(results) >= limit:
                                break
                    if not results and len(visible) == 1:
                        status = await hub.task_status(
                            hub.binding_for(next(iter(visible)), owner), task_id.strip()
                        )
                        if status:
                            return json.dumps(
                                {"results": [], "task_status": status}, ensure_ascii=False
                            )
                if not results:
                    return json.dumps(
                        {"error": f"no finished result for task {task_id}"}, ensure_ascii=False
                    )
            payloads = [
                await _result_payload(ctx, r, with_screenshot=bool(task_id))
                for r in results[:limit]
            ]
            return json.dumps({"results": payloads}, ensure_ascii=False)
        except Exception as exc:
            return json.dumps({"error": str(exc)}, ensure_ascii=False)

    return [
        StructuredTool.from_function(
            coroutine=phone_list_devices,
            name=PHONE_LIST_DEVICES,
            description="List the user's paired Android phones (companion app): online state, "
            "model, Android version, battery, foreground app and any running task.",
        ),
        StructuredTool.from_function(
            coroutine=phone_run_task,
            name=PHONE_RUN_TASK,
            description=_RUN_TASK_DESCRIPTION,
        ),
        StructuredTool.from_function(
            coroutine=phone_run_task_batch,
            name=PHONE_RUN_TASK_BATCH,
            description=_RUN_TASK_BATCH_DESCRIPTION,
        ),
        StructuredTool.from_function(
            coroutine=phone_cancel_task,
            name=PHONE_CANCEL_TASK,
            description="Stop the task currently running on a paired phone.",
        ),
        StructuredTool.from_function(
            coroutine=phone_get_task_result,
            name=PHONE_GET_TASK_RESULT,
            description="Recover results of phone tasks that already finished (e.g. after a "
            "timeout or a lost connection). Check this before re-running a task.",
        ),
    ]
