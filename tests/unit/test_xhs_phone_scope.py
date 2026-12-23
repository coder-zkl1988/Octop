"""Device grants must bind the original phone task; no generic delete or stale target."""

from __future__ import annotations

import hashlib

import pytest

from octop.infra.control.mobile.companion import protocol
from tests.unit.test_xhs_app_domain import domain

DEVICE = {"xhs_policy_version": 1, "supported_actions": ["LONGPRESS"]}


@pytest.mark.parametrize(
    "kind", ["inbox", "reply", "reply_delete", "stats", "publish_check", "publish", "daily"]
)
def test_scope_binds_task_and_preserves_base(kind: str) -> None:
    base = domain.policy("audit")
    message = "只处理原任务\n{}"
    policy = domain.scoped_policy(DEVICE, kind, "run_a", message, base)
    assert policy["xhsScope"] == {
        "kind": kind,
        "version": 1,
        "taskId": "run_a",
        "taskDigest": hashlib.sha256(message.encode()).hexdigest(),
    }
    assert ("LONGPRESS" in policy["allowedActions"]) == (kind == "reply_delete")
    assert "LONGPRESS" not in base["allowedActions"]
    assert "xhsScope" not in base


def test_legacy_clients_keep_ordinary_tasks_but_never_get_a_delete() -> None:
    base = domain.policy("audit")
    assert domain.scoped_policy({}, "inbox", "id", "hello", base) == base
    for caps in ({}, {"xhs_policy_version": 1, "supported_actions": ["CLICK"]}):
        with pytest.raises(domain.PluginAppError, match="phone_actions_unsupported"):
            domain.scoped_policy(caps, "reply_delete", "id", "hello", base)


def test_delete_is_valid_only_for_the_original_reply() -> None:
    payload = {
        "reply_id": "one",
        "reply_version": 3,
        "note_title": "Note",
        "comment_author": "a",
        "comment_text": "q",
        "text": "r",
    }
    item = {
        "id": "one",
        "account_id": "my",
        "version": 3,
        "status": "sent",
        "note_title": "Note",
        "author": "a",
        "text": "q",
        "sent_text": "r",
    }
    run = {"account_id": "my", "payload": payload}
    domain.workspace.check_reply_delete(domain, {"reply_items": [item]}, run)
    for change in (
        {"version": 4},
        {"sent_text": "another"},
        {"account_id": "other"},
        {"author": "other"},
        {"status": "deleted"},
    ):
        with pytest.raises(domain.PluginAppError, match="reply_not_sent"):
            domain.workspace.check_reply_delete(domain, {"reply_items": [{**item, **change}]}, run)
    proof = {"reply_id": "one", "target_matches": True, "status": "deleted"}
    assert domain.workspace.receipt_ok("reply_delete", payload, proof)
    assert not domain.workspace.receipt_ok("reply_delete", payload, {**proof, "reply_id": "two"})


def test_device_reports_only_typed_restriction_states() -> None:
    info = protocol.parse_phone_info(
        {
            "xhsPolicyVersion": 1,
            "powerSave": True,
            "backgroundRestricted": False,
            "batteryOptimized": "unknown",
        }
    )
    assert info.xhs_policy_version == 1
    assert info.power_save is True and info.background_restricted is False
    assert info.battery_optimized is None
    assert protocol.not_ready_reason(info) is None
