"""TabbyApp wire protocol: lenient parsing and outbound frames."""

from __future__ import annotations

from tests.support.companion import (
    JPEG_BYTES,
    auth_frame,
    mirror_frame,
    progress_frame,
    result_frame,
)

from octop.infra.control.mobile.companion import protocol


def test_parse_auth_reads_device_and_capabilities() -> None:
    hello = protocol.parse_auth(auth_frame("Pixel-abc"))
    assert hello is not None
    assert hello.device_id == "Pixel-abc"
    assert hello.info.model == "Pixel 9"
    assert hello.info.android_sdk == 35
    assert hello.info.screen_width == 1080
    assert hello.info.battery_level == 80
    assert hello.info.is_charging is False


def test_parse_auth_accepts_snake_case_id_and_rejects_missing() -> None:
    hello = protocol.parse_auth({"type": "auth", "device_id": "X-1"})
    assert hello is not None and hello.device_id == "X-1"
    assert protocol.parse_auth({"type": "auth", "deviceId": "  "}) is None
    assert protocol.parse_auth({"channel": "skill", "method": "skill.hello"}) is None


def test_parse_progress_with_interaction_request() -> None:
    plain = protocol.parse_progress(progress_frame("t_1", 2))
    assert plain is not None
    assert (plain.task_id, plain.step, plain.action) == ("t_1", 2, "CLICK")
    assert plain.screenshot == JPEG_BYTES
    assert plain.interaction_message is None

    asking = protocol.parse_progress(progress_frame("t_1", 3, interaction="Log in?"))
    assert asking is not None
    assert asking.interaction_message == "Log in?"
    assert asking.interaction_screenshot == JPEG_BYTES


def test_parse_result_and_ids() -> None:
    msg = result_frame("t_9", status="blocked", message="POLICY_X: nope")
    assert protocol.result_task_id(msg) == "t_9"
    result = protocol.parse_result(msg, device_id="d")
    assert result is not None
    assert result.status == "blocked" and not result.success
    assert result.total_steps == 3 and result.duration_ms == 4200
    assert result.final_screenshot == JPEG_BYTES


def test_parse_result_keeps_the_block_code_and_reason() -> None:
    msg = result_frame(
        "t_9",
        status="blocked",
        extra={"errorCode": "POLICY_COMMENT_FORBIDDEN", "blockReason": "评论未放行"},
    )
    result = protocol.parse_result(msg, device_id="d")
    assert result is not None
    assert result.error_code == "POLICY_COMMENT_FORBIDDEN"
    assert result.block_reason == "评论未放行"
    plain = protocol.parse_result(result_frame("t_9"), device_id="d")
    assert plain is not None and plain.block_reason is None


def _result(status: str, *, code: str | None = None, steps: int = 3) -> protocol.TaskResult:
    return protocol.TaskResult("t", "d", status, "", total_steps=steps, error_code=code)


def test_failure_class_names_what_went_wrong() -> None:
    assert _result("completed").failure_class is None
    assert _result("blocked", code="POLICY_COMMENT_FORBIDDEN").failure_class == "policy"
    assert _result("error", code="WECOM_AUDIT_PLAN_REQUIRED").failure_class == "policy"
    assert _result("error", code="TIMEOUT").failure_class == "unresponsive"
    assert _result("aborted", code="CANCEL_NOT_CONFIRMED").failure_class == "unresponsive"
    assert _result("error", code="DEVICE_ACCESSIBILITY_LOST").failure_class == "device"
    assert _result("error", code="UNPAIRED").failure_class == "device"
    assert _result("error", code="VLM_UNAVAILABLE").failure_class == "model_service"
    assert _result("stuck").failure_class == "stuck"
    assert _result("aborted").failure_class == "gave_up"
    assert _result("error").failure_class == "infrastructure"


def test_retry_advice_never_calls_a_task_that_may_have_acted_safe() -> None:
    assert _result("completed").retry is None
    # Same outcome next time.
    assert _result("blocked", code="POLICY_X", steps=0).retry == "no"
    assert _result("aborted").retry == "no"
    # Nothing happened on the phone.
    assert _result("error", code="SEND_FAILED", steps=0).retry == "safe"
    assert _result("error", code="VLM_UNAVAILABLE", steps=0).retry == "safe"
    assert _result("error", steps=0).retry == "safe"
    # Steps ran, or the phone may still be running: look first.
    assert _result("error", code="VLM_UNAVAILABLE", steps=7).retry == "check_first"
    assert _result("stuck", steps=12).retry == "check_first"
    assert _result("error", code="TIMEOUT", steps=0).retry == "check_first"
    assert _result("error", code="NO_FIRST_STEP", steps=0).retry == "check_first"


def test_readiness_counts_only_what_the_phone_states() -> None:
    old_app = protocol.parse_phone_info({"model": "Pixel 9"})
    assert old_app.accessibility_enabled is None and old_app.device_locked is None
    assert protocol.not_ready_reason(old_app) is None

    ready = protocol.parse_phone_info(
        {"accessibilityEnabled": True, "screenOn": False, "deviceLocked": False}
    )
    assert protocol.not_ready_reason(ready) is None  # a dark screen can be woken

    assert (
        protocol.not_ready_reason(protocol.parse_phone_info({"accessibilityEnabled": False}))
        == "ACCESSIBILITY_OFF"
    )
    assert (
        protocol.not_ready_reason(protocol.parse_phone_info({"deviceLocked": True}))
        == "DEVICE_LOCKED"
    )
    # Not a boolean = not a statement.
    assert protocol.not_ready_reason(protocol.parse_phone_info({"deviceLocked": "yes"})) is None


def test_unknown_status_falls_back_on_success_flag() -> None:
    msg = {"channel": "task", "id": "resp_t", "result": {"success": True, "status": "weird"}}
    result = protocol.parse_result(msg, device_id="d")
    assert result is not None and result.status == "completed"


def test_media_and_non_result_frames_are_not_results() -> None:
    assert protocol.result_task_id({"id": "resp_media_1", "result": {}}) is None
    assert protocol.result_task_id({"id": "resp_t1"}) is None
    assert protocol.result_task_id(progress_frame("t", 1)) is None


def test_mirror_frame_decodes_jpeg() -> None:
    frame = protocol.parse_mirror_frame(mirror_frame(current_app="com.x"))
    assert frame is not None
    assert frame.jpeg == JPEG_BYTES and frame.current_app == "com.x"
    assert protocol.parse_mirror_frame({"channel": "mirror", "type": "start"}) is None


def test_decode_image_tolerates_data_urls_and_garbage() -> None:
    assert protocol.decode_image("data:image/jpeg;base64,aGk=") == b"hi"
    assert protocol.decode_image("") is None
    assert protocol.decode_image(123) is None


def test_outbound_frames() -> None:
    execute = protocol.execute_message("t_1", "open settings", max_steps=20)
    assert execute["id"] == "t_1" and execute["method"] == "agent.execute"
    assert execute["params"] == {
        "taskId": "t_1",
        "task": "open settings",
        "mode": "autonomous",
        "maxSteps": 20,
    }
    resume = protocol.execute_message("t_2", "x", guidance="yes", session_id="t_1")
    assert resume["params"]["guidance"] == "yes"
    assert resume["params"]["sessionId"] == "t_1"
    assert protocol.cancel_message("t_1")["params"] == {"taskId": "t_1"}
    assert protocol.result_ack_message("t_1")["method"] == "agent.result_ack"
    connected = protocol.connected_message("d", None)
    assert connected["type"] == "connected" and "vlm" not in connected
    assert protocol.connected_message("d", {"model": "m"})["vlm"] == {"model": "m"}


def test_policy_capabilities_progress_metadata_and_media_wire() -> None:
    info = protocol.parse_phone_info(
        {
            "devicePolicyMode": "enforce",
            "bundleVersion": 66,
            "skillSyncStatus": "current",
            "supportedActions": ["CLICK", "TYPE"],
            "supportedApps": ["com.xingin.xhs"],
        }
    )
    assert info.policy_mode == "enforce"
    assert info.skill_bundle_version == 66
    assert info.skill_sync_status == "current"
    assert info.supported_actions == ("CLICK", "TYPE")
    assert info.supported_apps == ("com.xingin.xhs",)
    execute = protocol.execute_message("t", "x", task_policy={"operationClass": "x"})
    assert execute["params"]["taskPolicy"] == {"operationClass": "x"}
    progress = protocol.parse_progress(
        {
            "channel": "task",
            "method": "agent.progress",
            "params": {
                "taskId": "t",
                "step": 1,
                "runtime": {"policyMode": "enforce"},
                "progressPercent": 50,
            },
        }
    )
    assert progress is not None and progress.metadata["policyMode"] == "enforce"
    media = protocol.media_push_message("m1", "a.png", "image/png", "AQ==")
    assert media["method"] == "media.push" and media["params"]["mediaId"] == "m1"
    receipt = protocol.parse_media_result(
        {
            "channel": "task",
            "id": "resp_media_m1",
            "result": {"mediaId": "m1", "success": True, "savedUri": "content://x"},
        }
    )
    assert receipt == {"mediaId": "m1", "success": True, "savedUri": "content://x"}


def test_unknown_foreground_app_is_treated_as_empty() -> None:
    frame = protocol.parse_mirror_frame(mirror_frame(current_app="unknown"))
    assert frame is not None and frame.current_app == ""
    assert protocol.parse_phone_info({"currentApp": "Unknown"}).current_app == ""


def test_unbound_or_contradictory_result_does_not_look_successful() -> None:
    wrong = result_frame("a", extra={"taskId": "b"})
    assert protocol.parse_result(wrong, device_id="d") is None
    assert protocol.parse_result({"id": "resp_empty", "result": {}}, device_id="d") is None
    for extra in ({"success": False}, {"errorCode": "TASK_INTERRUPTED"}):
        result = protocol.parse_result(result_frame("a", extra=extra), device_id="d")
        assert result and not result.success
