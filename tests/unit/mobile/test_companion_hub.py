"""CompanionHub: handshake, task lifecycle, acks, timeouts and reconnects."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from tests.support.companion import (
    JPEG_BYTES,
    FakePhone,
    FakeSettings,
    auth_frame,
    mirror_frame,
    progress_frame,
    result_frame,
)

from octop.infra.control.mobile.companion.hub import (
    CompanionError,
    CompanionHub,
    NeedsInteraction,
)
from octop.infra.control.mobile.companion.pairing import PairingError, PairingStore
from octop.infra.control.mobile.companion.protocol import TaskResult, parse_auth
from octop.infra.control.mobile.companion.stats import TaskStats

BASE = "http://octop.lan:8088"


def _vlm(base: str, key: str, _user_id: int) -> dict[str, Any]:
    return {"apiUrl": f"{base}/api/mobile/companion/vlm/v1", "apiKey": key, "model": "m"}


def _hub(**kwargs: Any) -> CompanionHub:
    kwargs.setdefault("cancel_confirm_s", 0.3)
    return CompanionHub(PairingStore(FakeSettings()), _vlm, **kwargs)


async def _pair(
    hub: CompanionHub, device_id: str = "Pixel-1", *, user_id: int = 1
) -> tuple[FakePhone, str]:
    key, _ = hub.pairing.create(user_id)
    phone = FakePhone()
    hello = parse_auth(auth_frame(device_id))
    assert hello is not None
    await hub.attach(key, hello, phone, public_base_url=BASE)
    return phone, key


async def _start(hub: CompanionHub, phone: FakePhone, **kwargs: Any) -> tuple[asyncio.Task, str]:
    task = asyncio.create_task(hub.run_task("Pixel-1", "open settings", **kwargs))
    execute = await phone.next_method("agent.execute")
    return task, execute["params"]["taskId"]


async def test_attach_sends_connected_with_proxy_credentials() -> None:
    hub = _hub()
    phone, key = await _pair(hub)
    connected = await phone.next()
    assert connected["type"] == "connected"
    assert connected["serverSessionId"] == "Pixel-1"
    assert connected["vlm"]["apiKey"] == key
    assert connected["vlm"]["apiUrl"] == f"{BASE}/api/mobile/companion/vlm/v1"
    [view] = hub.list_devices()
    assert view.online and view.model == "Pixel 9" and view.android_sdk == 35


async def test_source_style_handshake_exposes_declared_policy_capabilities() -> None:
    hub = _hub()
    key, _ = hub.pairing.create(1)
    raw = auth_frame("Pixel-1")
    raw["capabilities"].update(
        {
            "devicePolicyMode": "enforce",
            "skillBundleVersion": 66,
            "skillSyncStatus": "current",
            "supportedActions": [
                "AWAKE",
                "CLICK",
                "WAIT",
                "BACK",
                "HOME",
                "SCROLL",
                "LOAD_SKILL",
                "COMPLETE",
                "ABORT",
                "INFO",
                "TYPE",
                "SLIDE",
            ],
            "supportedApps": ["com.xingin.xhs"],
        }
    )
    hello = parse_auth(raw)
    assert hello is not None
    await hub.attach(key, hello, FakePhone(), public_base_url=BASE)
    view = hub.list_devices()[0]
    assert view.policy_mode == "enforce"
    assert view.skill_bundle_version == 66 and view.skill_sync_status == "current"
    assert view.supported_apps == ("com.xingin.xhs",)


async def test_device_info_refreshes_policy_skill_and_action_capabilities() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    await hub.handle_message(
        "Pixel-1",
        phone,
        {
            "channel": "control",
            "event": "device_info",
            "policyMode": "enforce",
            "skillBundleVersion": 66,
            "skillSyncStatus": "current",
            "supportedActions": ["CLICK", "TYPE"],
            "supportedApps": ["com.xingin.xhs"],
        },
    )
    view = hub.list_devices()[0]
    assert view.policy_mode == "enforce"
    assert view.skill_bundle_version == 66 and view.skill_sync_status == "current"
    assert view.supported_actions == ("CLICK", "TYPE")


async def test_skill_sync_requires_authorized_bundle_and_matching_ack() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    bundle = {
        "schemaVersion": 2,
        "syncVersion": 66,
        "bundleVersion": 66,
        "minAppVersion": "1.0.15",
        "digest": "a" * 64,
        "bundleBase64": "e30=",
        "skills": [{"id": "xhs-v1"}],
    }

    async def provider(user_id: int, device_id: str) -> dict[str, Any] | None:
        assert (user_id, device_id) == (1, "Pixel-1")
        return bundle

    hub.skill_bundle_provider = provider
    await hub.handle_message(
        "Pixel-1",
        phone,
        {
            "channel": "skill",
            "method": "skill.hello",
            "params": {"schemaVersion": 2, "bundleVersion": 0, "digest": ""},
        },
    )
    sync = await phone.next_method("skill.sync")
    assert sync["params"] == bundle
    assert hub.list_devices()[0].skill_sync_status == "syncing"
    await hub.handle_message(
        "Pixel-1",
        phone,
        {
            "channel": "skill",
            "method": "skill.ack",
            "params": {"schemaVersion": 2, "bundleVersion": 66, "digest": "wrong"},
        },
    )
    assert hub.list_devices()[0].skill_sync_status == "error"
    await hub.handle_message(
        "Pixel-1",
        phone,
        {
            "channel": "skill",
            "method": "skill.ack",
            "params": {"schemaVersion": 2, "bundleVersion": 66, "digest": "a" * 64},
        },
    )
    assert hub.list_devices()[0].skill_sync_status == "current"


async def test_skill_sync_without_authorized_provider_stays_unknown() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    await hub.handle_message(
        "Pixel-1",
        phone,
        {
            "channel": "skill",
            "method": "skill.hello",
            "params": {"schemaVersion": 2, "bundleVersion": 12, "digest": "old"},
        },
    )
    view = hub.list_devices()[0]
    assert view.skill_bundle_version == 12 and view.skill_sync_status == "unknown"


async def test_attach_rejects_foreign_key() -> None:
    hub = _hub()
    _phone, key = await _pair(hub)
    other = parse_auth(auth_frame("Other-2"))
    assert other is not None
    with pytest.raises(PairingError):
        await hub.attach(key, other, FakePhone(), public_base_url=BASE)


async def test_task_completes_and_result_is_acked() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone, max_steps=30)
    assert hub.list_devices()[0].running_task_id == task_id
    await hub.handle_message("Pixel-1", phone, progress_frame(task_id, 1))
    assert hub.list_devices()[0].running_step == 1
    await hub.handle_message("Pixel-1", phone, result_frame(task_id, message="Android 15"))
    result = await asyncio.wait_for(task, 5)
    assert isinstance(result, TaskResult)
    assert result.success and result.message == "Android 15"
    assert result.final_screenshot == JPEG_BYTES
    ack = await phone.next_method("agent.result_ack")
    assert ack["params"]["taskId"] == task_id
    assert hub.list_devices()[0].running_task_id is None
    assert hub.find_result(task_id) is not None


async def test_run_task_forwards_policy_and_explicit_task_id() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    task = asyncio.create_task(
        hub.run_task("Pixel-1", "publish", task_id="xhs-1", task_policy={"policyMode": "enforce"})
    )
    execute = await phone.next_method("agent.execute")
    assert execute["params"]["taskId"] == "xhs-1"
    assert execute["params"]["taskPolicy"] == {"policyMode": "enforce"}
    await hub.handle_message("Pixel-1", phone, result_frame("xhs-1"))
    assert (await asyncio.wait_for(task, 5)).success  # type: ignore[union-attr]


async def test_push_media_returns_receipts_and_timeout_per_file() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    sending = asyncio.create_task(
        hub.push_media(
            "Pixel-1",
            [
                {
                    "mediaId": "m1",
                    "filename": "a.png",
                    "mimeType": "image/png",
                    "dataBase64": "AQ==",
                },
                {
                    "mediaId": "m2",
                    "filename": "b.png",
                    "mimeType": "image/png",
                    "dataBase64": "Ag==",
                },
            ],
            timeout_s=0.05,
        )
    )
    first = await phone.next_method("media.push")
    assert first["params"]["mediaId"] == "m1"
    await hub.handle_message(
        "Pixel-1", phone, {"id": "resp_media_m1", "result": {"mediaId": "m1", "success": True}}
    )
    second = await phone.next_method("media.push")
    assert second["params"]["mediaId"] == "m2"
    results = await asyncio.wait_for(sending, 5)
    assert results == [
        {"mediaId": "m1", "success": True},
        {"mediaId": "m2", "success": False, "error": "MEDIA_TIMEOUT"},
    ]


async def test_replayed_result_is_acked_and_stored_once() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    await hub.handle_message("Pixel-1", phone, result_frame("t_old"))
    await hub.handle_message("Pixel-1", phone, result_frame("t_old"))
    assert (await phone.next_method("agent.result_ack"))["params"]["taskId"] == "t_old"
    assert (await phone.next_method("agent.result_ack"))["params"]["taskId"] == "t_old"
    assert [r.task_id for r in hub.recent_results()] == ["t_old"]


async def test_one_task_per_device() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone)
    with pytest.raises(CompanionError) as exc:
        await hub.run_task("Pixel-1", "another")
    assert exc.value.code == "TASK_ALREADY_RUNNING"
    await hub.handle_message("Pixel-1", phone, result_frame(task_id))
    await asyncio.wait_for(task, 5)


async def test_offline_device_is_rejected() -> None:
    hub = _hub()
    with pytest.raises(CompanionError) as exc:
        await hub.run_task("Ghost", "x")
    assert exc.value.code == "DEVICE_OFFLINE"


async def test_interaction_pause_and_guidance_resume() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone)
    await hub.handle_message("Pixel-1", phone, progress_frame(task_id, 4, interaction="Log in?"))
    paused = await asyncio.wait_for(task, 5)
    assert isinstance(paused, NeedsInteraction)
    assert paused.task_id == task_id and paused.message == "Log in?"
    assert paused.screenshot == JPEG_BYTES

    resume = asyncio.create_task(
        hub.run_task("Pixel-1", "open settings", guidance="skip login", session_id=task_id)
    )
    guidance = await phone.next_method("agent.execute")
    assert guidance["params"]["sessionId"] == task_id
    assert guidance["params"]["guidance"] == "skip login"
    receipt_id = guidance["params"]["taskId"]
    assert receipt_id != task_id
    # The transport receipt for the guidance must not end the wait.
    await hub.handle_message("Pixel-1", phone, result_frame(receipt_id, message="delivered"))
    await asyncio.sleep(0.05)
    assert not resume.done()
    await hub.handle_message("Pixel-1", phone, result_frame(task_id, message="finished"))
    result = await asyncio.wait_for(resume, 5)
    assert isinstance(result, TaskResult) and result.message == "finished"


async def test_guidance_for_a_finished_task_is_refused_not_rerun() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone)
    await hub.handle_message("Pixel-1", phone, result_frame(task_id))
    await asyncio.wait_for(task, 5)
    await phone.next_method("agent.result_ack")

    with pytest.raises(CompanionError) as exc:
        await hub.run_task("Pixel-1", "open settings", guidance="yes", session_id=task_id)
    assert exc.value.code == "SESSION_NOT_RUNNING"
    assert phone.sent.empty()
    assert hub.list_devices()[0].running_task_id is None


async def test_guidance_for_another_session_does_not_reach_the_running_task() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone)

    with pytest.raises(CompanionError) as exc:
        await hub.run_task("Pixel-1", "open settings", guidance="yes", session_id="t_old")
    assert exc.value.code == "SESSION_NOT_RUNNING"
    assert phone.sent.empty()
    await hub.handle_message("Pixel-1", phone, result_frame(task_id))
    await asyncio.wait_for(task, 5)


async def test_a_phone_that_says_it_is_not_ready_gets_no_task() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    await phone.next()  # connected
    await hub.handle_message(
        "Pixel-1",
        phone,
        {"channel": "control", "event": "device_info", "accessibilityEnabled": False},
    )
    assert hub.list_devices()[0].not_ready_reason == "ACCESSIBILITY_OFF"
    with pytest.raises(CompanionError) as exc:
        await hub.run_task("Pixel-1", "open settings")
    assert exc.value.code == "DEVICE_NOT_READY" and "ACCESSIBILITY_OFF" in str(exc.value)
    assert phone.sent.empty()
    assert hub.list_devices()[0].running_task_id is None

    # It says so again once fixed; a frame without the field changes nothing.
    await hub.handle_message(
        "Pixel-1",
        phone,
        {"channel": "control", "event": "device_info", "accessibilityEnabled": True},
    )
    await hub.handle_message(
        "Pixel-1", phone, {"channel": "control", "event": "device_info", "batteryLevel": 50}
    )
    assert hub.list_devices()[0].not_ready_reason is None
    task, task_id = await _start(hub, phone)
    await hub.handle_message("Pixel-1", phone, result_frame(task_id))
    await asyncio.wait_for(task, 5)


async def test_a_locked_phone_gets_no_task_but_a_dark_screen_does() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    await hub.handle_message(
        "Pixel-1",
        phone,
        {"channel": "control", "event": "device_info", "screenOn": False, "deviceLocked": True},
    )
    with pytest.raises(CompanionError) as exc:
        await hub.run_task("Pixel-1", "open settings")
    assert exc.value.code == "DEVICE_NOT_READY" and "DEVICE_LOCKED" in str(exc.value)

    await hub.handle_message(
        "Pixel-1", phone, {"channel": "control", "event": "device_info", "deviceLocked": False}
    )
    task, task_id = await _start(hub, phone)
    await hub.handle_message("Pixel-1", phone, result_frame(task_id))
    await asyncio.wait_for(task, 5)


async def test_each_finished_task_is_counted_once() -> None:
    settings = FakeSettings()
    stats = TaskStats(settings)
    hub = CompanionHub(PairingStore(settings), _vlm, cancel_confirm_s=0.3, stats=stats)
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone)
    await hub.handle_message("Pixel-1", phone, result_frame(task_id, status="stuck"))
    await asyncio.wait_for(task, 5)
    # The phone replays a result it did not see acknowledged.
    await hub.handle_message("Pixel-1", phone, result_frame(task_id, status="stuck"))
    await asyncio.gather(*hub._background)

    summary = stats.summary(1)
    assert summary["by_status"] == {"stuck": 1}
    assert summary["by_failure_class"] == {"stuck": 1}


async def test_cancel_waits_for_phone_confirmation() -> None:
    hub = _hub(cancel_confirm_s=5)
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone)
    cancel = asyncio.create_task(hub.cancel_task("Pixel-1"))
    msg = await phone.next_method("agent.cancel")
    assert msg["params"]["taskId"] == task_id
    await hub.handle_message("Pixel-1", phone, result_frame(task_id, status="aborted"))
    cancelled = await asyncio.wait_for(cancel, 5)
    assert cancelled.status == "aborted"
    assert (await asyncio.wait_for(task, 5)).status == "aborted"  # type: ignore[union-attr]


async def test_unconfirmed_cancel_is_synthesized() -> None:
    hub = _hub(cancel_confirm_s=0.05)
    phone, _ = await _pair(hub)
    task, _task_id = await _start(hub, phone)
    result = await hub.cancel_task("Pixel-1")
    assert result.status == "aborted" and result.error_code == "CANCEL_NOT_CONFIRMED"
    assert (await asyncio.wait_for(task, 5)).error_code == "CANCEL_NOT_CONFIRMED"  # type: ignore[union-attr]
    with pytest.raises(CompanionError):
        await hub.cancel_task("Pixel-1")


async def test_no_first_step_times_out_and_cancels() -> None:
    hub = _hub(first_step_timeout_s=0.05, cancel_confirm_s=0.05)
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone)
    assert (await phone.next_method("agent.cancel"))["params"]["taskId"] == task_id
    result = await asyncio.wait_for(task, 5)
    assert isinstance(result, TaskResult) and result.error_code == "NO_FIRST_STEP"


async def test_idle_timeout_and_late_result_supersedes() -> None:
    hub = _hub(cancel_confirm_s=0.05)
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone, idle_timeout_s=1.0)
    await hub.handle_message("Pixel-1", phone, progress_frame(task_id, 1))
    result = await asyncio.wait_for(task, 5)
    assert isinstance(result, TaskResult) and result.error_code == "TIMEOUT"
    await hub.handle_message("Pixel-1", phone, result_frame(task_id, message="late but done"))
    stored = hub.find_result(task_id)
    assert stored is not None and stored.message == "late but done"


async def test_caller_cancellation_stops_phone() -> None:
    hub = _hub(cancel_confirm_s=0.05)
    phone, _ = await _pair(hub)
    task, task_id = await _start(hub, phone)
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert (await phone.next_method("agent.cancel"))["params"]["taskId"] == task_id


async def test_reconnect_replaces_socket_and_task_survives() -> None:
    hub = _hub()
    phone, key = await _pair(hub)
    task, task_id = await _start(hub, phone)
    hub.detach("Pixel-1", phone)
    assert not hub.list_devices()[0].online
    newer = FakePhone()
    hello = parse_auth(auth_frame("Pixel-1"))
    assert hello is not None
    await hub.attach(key, hello, newer, public_base_url=BASE)
    # A late frame or close from the old socket is ignored.
    await hub.handle_message("Pixel-1", phone, result_frame(task_id, message="stale"))
    hub.detach("Pixel-1", phone)
    assert hub.list_devices()[0].online
    await hub.handle_message("Pixel-1", newer, result_frame(task_id, message="replayed"))
    result = await asyncio.wait_for(task, 5)
    assert isinstance(result, TaskResult) and result.message == "replayed"


async def test_second_connection_closes_the_first() -> None:
    hub = _hub()
    phone, key = await _pair(hub)
    hello = parse_auth(auth_frame("Pixel-1"))
    assert hello is not None
    await hub.attach(key, hello, FakePhone(), public_base_url=BASE)
    assert phone.closed is not None and phone.closed[0] == 4000


async def test_frames_update_snapshot_and_device_info() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    assert hub.snapshot("Pixel-1") is None
    await hub.handle_message("Pixel-1", phone, mirror_frame(current_app="com.android.settings"))
    await hub.handle_message(
        "Pixel-1",
        phone,
        {
            "channel": "control",
            "event": "device_info",
            "batteryLevel": 42,
            "isCharging": True,
            "supportedApps": ["com.xingin.xhs"],
        },
    )
    assert hub.snapshot("Pixel-1") == JPEG_BYTES
    [view] = hub.list_devices()
    assert view.current_app == "com.android.settings"
    assert view.battery_level == 42 and view.is_charging is True and view.has_snapshot
    assert view.supported_apps == ("com.xingin.xhs",)


async def test_unpair_closes_and_fails_running_task() -> None:
    hub = _hub()
    phone, key = await _pair(hub)
    task, _task_id = await _start(hub, phone)
    assert await hub.unpair("Pixel-1")
    assert phone.closed is not None and phone.closed[0] == 4003
    result = await asyncio.wait_for(task, 5)
    assert isinstance(result, TaskResult) and result.error_code == "UNPAIRED"
    assert hub.list_devices() == []
    hello = parse_auth(auth_frame("Pixel-1"))
    assert hello is not None
    with pytest.raises(PairingError):
        await hub.attach(key, hello, FakePhone(), public_base_url=BASE)


async def test_refresh_credentials_resends_connected() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    await phone.next()
    await hub.refresh_credentials()
    assert (await phone.next())["type"] == "connected"


async def test_listing_is_scoped_by_owner() -> None:
    hub = _hub()
    await _pair(hub, "A", user_id=1)
    await _pair(hub, "B", user_id=2)
    assert [v.device_id for v in hub.list_devices(1)] == ["A"]
    assert {v.device_id for v in hub.list_devices()} == {"A", "B"}
    assert hub.owner_of("B") == 2
    assert hub.owner_of("nope") is None


# ----- live mirror -----


async def test_only_device_thumbnail_gets_cached_frames() -> None:
    from tests.support.companion import FakeViewer, h264_frame

    hub = _hub()
    phone, _ = await _pair(hub)
    await phone.next()  # connected
    await hub.handle_message("Pixel-1", phone, mirror_frame())
    key = h264_frame(keyframe=True)
    await hub.handle_binary("Pixel-1", phone, key)
    await hub.handle_binary("Pixel-1", phone, h264_frame(keyframe=False))

    viewer = FakeViewer()
    await hub.add_viewer("Pixel-1", viewer, fps=1)
    start = await phone.next()
    assert start == {"channel": "mirror", "type": "start", "deviceId": "Pixel-1", "fps": 1}
    assert viewer.texts[0]["type"] == "realtime"
    assert viewer.binary == [key]  # latest keyframe only, not the delta


@pytest.mark.parametrize("fps", [5, 30])
async def test_legacy_screen_viewer_waits_for_a_new_frame(fps: int) -> None:
    from tests.support.companion import FakeViewer, h264_frame

    hub = _hub()
    phone, _ = await _pair(hub)
    await phone.next()
    await hub.handle_message("Pixel-1", phone, mirror_frame(current_app="old"))
    await hub.handle_binary("Pixel-1", phone, h264_frame(keyframe=True))
    viewer = FakeViewer()
    await hub.add_viewer("Pixel-1", viewer, fps=fps)
    assert (await phone.next())["fps"] == fps
    assert not viewer.texts and not viewer.binary
    if fps == 5:
        assert not await hub.mirror_action("Pixel-1", {"type": "click"}, viewer=viewer)
    await hub.handle_message("Pixel-1", phone, mirror_frame(current_app="fresh"))
    assert [msg["currentApp"] for msg in viewer.texts] == ["fresh"]
    await hub.shutdown()


async def test_frames_fan_out_and_unknown_binary_is_dropped() -> None:
    from tests.support.companion import FakeViewer, h264_frame

    hub = _hub()
    phone, _ = await _pair(hub)
    viewer = FakeViewer()
    await hub.add_viewer("Pixel-1", viewer)
    delta = h264_frame(keyframe=False)
    clipboard = bytes([0x00]) + b"\x00" * 13
    await hub.handle_binary("Pixel-1", phone, delta)
    await hub.handle_binary("Pixel-1", phone, clipboard)
    await hub.handle_binary("Pixel-1", phone, bytes([0x7F, 1, 2]))
    await hub.handle_message("Pixel-1", phone, mirror_frame(current_app="com.x"))
    assert viewer.binary == [delta, clipboard]
    assert viewer.texts[-1]["currentApp"] == "com.x"
    # A frame from a replaced socket is ignored.
    await hub.handle_binary("Pixel-1", FakePhone(), delta)
    assert len(viewer.binary) == 2


async def test_viewer_actions_are_wrapped_or_forwarded() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    await phone.next()
    assert await hub.mirror_action("Pixel-1", {"type": "click", "x": 10, "y": 20})
    assert await phone.next() == {
        "channel": "mirror",
        "type": "click",
        "deviceId": "Pixel-1",
        "params": {"type": "click", "x": 10, "y": 20},
    }
    assert not await hub.mirror_action("Pixel-1", {"type": "rm -rf"})
    touch = bytes([0x03]) + b"\x00" * 35
    assert await hub.mirror_action("Pixel-1", touch)
    assert phone.sent_bytes == [touch]
    assert not await hub.mirror_action("Ghost", {"type": "click"})


async def test_stream_runs_at_highest_fps_and_stops_when_unwatched() -> None:
    from tests.support.companion import FakeViewer

    hub = _hub()
    phone, _ = await _pair(hub)
    await phone.next()
    live, thumb = FakeViewer(), FakeViewer()
    await hub.add_viewer("Pixel-1", live, fps=30)
    assert (await phone.next())["fps"] == 30
    # A thumbnail joining later must not downgrade the live view.
    await hub.add_viewer("Pixel-1", thumb, fps=1)
    assert (await phone.next())["fps"] == 30
    await hub.remove_viewer("Pixel-1", live)
    assert (await phone.next()) == {
        "channel": "mirror",
        "type": "start",
        "deviceId": "Pixel-1",
        "fps": 1,
    }
    await hub.remove_viewer("Pixel-1", thumb)
    assert (await phone.next()) == {"channel": "mirror", "type": "stop", "deviceId": "Pixel-1"}
    await hub.remove_viewer("Pixel-1", thumb)  # idempotent
    assert phone.sent.empty()


async def test_viewers_are_told_when_the_phone_goes_away() -> None:
    from tests.support.companion import FakeViewer

    hub = _hub()
    phone, _ = await _pair(hub)
    viewer = FakeViewer()
    await hub.add_viewer("Pixel-1", viewer)
    hub.detach("Pixel-1", phone)
    await asyncio.sleep(0.05)
    assert viewer.texts[-1] == {"channel": "mirror", "type": "device_disconnected"}
    assert viewer.closed is not None
    with pytest.raises(CompanionError):
        await hub.add_viewer("Pixel-1", FakeViewer())


async def test_rename_shows_in_listing() -> None:
    hub = _hub()
    await _pair(hub)
    assert await hub.rename("Pixel-1", "  测试机 A ")
    assert hub.list_devices()[0].name == "测试机 A"
    assert not await hub.rename("Ghost", "x")


def test_fleet_screenshot_budget_preserves_live_receipts_and_recent_metadata(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from octop.infra.control.mobile.companion import hub as mobile_hub

    monkeypatch.setattr(mobile_hub, "RECENT_SCREENSHOT_BYTES", 8)
    hub = _hub()
    old = TaskResult("same-id", "a", "completed", "a", final_screenshot=b"first")
    newer = TaskResult("same-id", "b", "completed", "b", final_screenshot=b"newer")
    hub._remember(old)
    hub._remember(newer)
    hub._remember(newer)
    assert old.final_screenshot == b"first"
    assert hub.recent_results({"a"})[0].final_screenshot is None
    assert hub.recent_results({"b"})[0].final_screenshot == b"newer"
    assert hub._screenshot_bytes == 5
    for i in range(12):
        hub._remember(TaskResult(f"id_{i}", "b", "completed", "task", final_screenshot=b"z"))
    assert len(hub.recent_results({"b"})) == 8
    assert hub._screenshot_bytes == 8
    assert len(hub._screenshots) == 8


async def test_background_state_and_last_uninstalled_target_are_refreshed() -> None:
    hub = _hub()
    phone, _ = await _pair(hub)
    for apps in (["com.xingin.xhs"], None, []):
        data = {
            "channel": "control",
            "event": "device_info",
            "batteryOptimized": True,
            "backgroundRestricted": False,
            "powerSave": False,
        }
        if apps is not None:
            data["supportedApps"] = apps
        await hub.handle_message("Pixel-1", phone, data)
        record = hub.list_devices()[0].to_dict()
        assert record["supported_apps"] == (["com.xingin.xhs"] if apps is None else apps)
        assert record["battery_optimized"] is True and record["power_save"] is False
        assert record["background_restricted"] is False
    await hub.shutdown()


async def test_failed_card_does_not_leave_stream_running() -> None:
    from tests.support.companion import FakeViewer

    class BrokenViewer(FakeViewer):
        async def send_text(self, text: str) -> None:
            raise ConnectionError("test viewer closed")

    hub = _hub()
    phone, _ = await _pair(hub)
    await phone.next()
    await hub.add_viewer("Pixel-1", BrokenViewer(), fps=1)
    assert (await phone.next())["type"] == "start"
    await hub.handle_message("Pixel-1", phone, mirror_frame())
    assert (await phone.next())["type"] == "stop"
    assert not hub._viewers
    with pytest.raises(ConnectionError):
        await hub.add_viewer("Pixel-1", BrokenViewer(), fps=1)
    assert (await phone.next())["type"] == "start"
    assert (await phone.next())["type"] == "stop"
    assert not hub._viewers
    await hub.shutdown()


async def test_single_control_owner_is_bound_to_one_live_task_and_socket() -> None:
    from tests.support.companion import FakeViewer

    hub = _hub()
    phone = FakePhone()
    key, _ = hub.pairing.create(1)
    auth = auth_frame("Pixel-1")
    auth["capabilities"]["mirrorControlVersion"] = 2
    hello = parse_auth(auth)
    assert hello
    await hub.attach(key, hello, phone, public_base_url=BASE)
    await hub.handle_message("Pixel-1", phone, mirror_frame(current_app="previous-task"))
    viewer, other, card = FakeViewer(), FakeViewer(), FakeViewer()
    for v in (viewer, other, card):
        await hub.add_viewer("Pixel-1", v, fps=1 if v is card else 30)
    assert not viewer.texts and not other.texts
    assert card.texts[-1]["currentApp"] == "previous-task"
    task, tid = await _start(hub, phone)

    async def post(v: FakeViewer, kind: str, **extra: Any) -> bool:
        return await hub.mirror_action("Pixel-1", {"taskId": tid, "type": kind, **extra}, viewer=v)

    assert not await post(card, "takeover")
    assert not await post(viewer, "takeover", taskId="stale")
    assert await post(viewer, "takeover", lease="forged")
    msg = await phone.next()
    lease = msg["params"]["lease"]
    assert lease != "forged" and msg["type"] == "takeover"
    assert not await post(viewer, "click")
    assert not await post(other, "takeover") and other.texts[-1]["state"] == "occupied"
    assert not await hub.mirror_action("Pixel-1", bytes([3]) + bytes(35), viewer=other)

    async def reply(state: str, token: str = lease) -> None:
        await hub.handle_message(
            "Pixel-1",
            phone,
            {
                "channel": "mirror",
                "type": "control_state",
                "taskId": tid,
                "state": state,
                "lease": token,
                "readOnly": True,
            },
        )

    await reply("manual", "wrong")
    assert not await post(viewer, "gesture_begin")
    await reply("manual")
    assert viewer.texts[-1]["state"] == "manual" and lease not in str(viewer.texts + other.texts)
    assert not await post(other, "gesture_begin", lease=lease)
    assert not await post(other, "resume")
    assert not await post(viewer, "input_text", text="forbidden")
    assert not await post(viewer, "set_clipboard")
    assert await post(viewer, "gesture_begin", source="forged", gestureId=42)
    msg = await phone.next()
    assert msg["params"]["source"] != "forged" and msg["params"]["lease"] == lease
    assert await post(viewer, "resume")
    assert (await phone.next())["type"] == "resume"
    assert not await post(viewer, "scroll")
    await reply("verify_page")
    assert await post(viewer, "resume")
    assert (await phone.next())["type"] == "resume"
    await reply("automatic")
    assert not await post(viewer, "scroll")
    assert await post(other, "takeover")
    assert (await phone.next())["params"]["lease"] != lease
    await hub.remove_viewer("Pixel-1", other)
    assert (await phone.next())["type"] == "abandon"
    assert (await phone.next())["type"] == "start"
    assert not await post(other, "takeover")
    await hub.handle_message("Pixel-1", phone, result_frame(tid))
    assert (await task).success
    assert not await post(viewer, "click")  # stale task input must not reach the idle phone
    await hub.shutdown()


async def test_legacy_phone_cannot_be_borrowed_or_receive_timed_input() -> None:
    from tests.support.companion import FakeViewer

    hub = _hub()
    phone, _ = await _pair(hub)
    viewer = FakeViewer()
    await hub.add_viewer("Pixel-1", viewer)
    assert not await hub.mirror_action("Pixel-1", {"type": "gesture_begin"}, viewer=viewer)
    task, tid = await _start(hub, phone)
    assert not await hub.mirror_action(
        "Pixel-1", {"type": "takeover", "taskId": tid}, viewer=viewer
    )
    await hub.handle_message("Pixel-1", phone, result_frame(tid))
    assert (await task).success
    await hub.shutdown()
