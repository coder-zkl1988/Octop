"""Recover a native read after a desktop process loss, without a second phone dispatch."""

from __future__ import annotations

import asyncio
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from octop.infra.plugin_apps.host import AppContext
from tests.support.companion import result_frame
from tests.support.companion_inventory import inventory
from tests.unit.mobile.test_companion_receipts import open_hub, pair
from tests.unit.test_xhs_account_reads import ReadingPhone, audit, base_doc, domain

pytestmark = pytest.mark.asyncio


class RecoveryContext(ReadingPhone):
    run_phone = AppContext.run_phone
    saved_phone_result = AppContext.saved_phone_result
    _require_phone_permission = AppContext._require_phone_permission
    _require_xhs_task_contract = AppContext._require_xhs_task_contract
    can_read = True
    simulate_exit = True

    def require_permission(self, permission: str) -> None:
        if permission != "mobile" or not self.can_read:
            raise domain.PluginAppError("permission_required", status=403)

    async def save_evidence(
        self, run_id: str, screenshot: bytes | None, *, parent_run_id: str | None = None
    ) -> str:
        if self.simulate_exit:
            raise OSError("desktop stopped before plugin commit")
        return await super().save_evidence(run_id, screenshot, parent_run_id=parent_run_id)


@pytest.mark.parametrize("kind", ["audit", "account_identity"])
async def test_original_read_recovers_after_database_reopen_with_no_connected_phone(
    tmp_path: Path, kind: str
) -> None:
    db, hub, _ = open_hub(tmp_path)
    phone, _, _ = await pair(hub, device="phone-1")
    ctx = RecoveryContext(base_doc())
    ctx.host.server.app_runtime = type("Runtime", (), {"companion_hub": hub})()
    ctx.host.server.services.config.enterprise_backend_url = ""
    ctx.execution_feature = "xhs.takeover"
    if kind == "audit":
        await domain.command(ctx, "run.start", audit("recovery-1"))
        message = "XHS_RESULT_JSON:" + json.dumps(inventory())
    else:
        await domain.command(ctx, "takeover.identity.read", {"account_id": "a1", "confirmed": True})
        message = 'IDENTITY_JSON:{"v":1,"status":"visible","accountId":"secret-account"}'
    worker = asyncio.create_task(ctx.drain())
    frame = await phone.next_method("agent.execute")
    task_id = frame["params"]["taskId"]
    await hub.handle_message("phone-1", phone, result_frame(task_id, message=message))
    assert (await phone.next())["method"] == "agent.result_ack"
    await worker
    original = ctx.doc["runs"][0]
    assert original["status"] in domain.UNCERTAIN
    await hub.shutdown()
    db.close()
    db, hub, _ = open_hub(tmp_path)
    ctx.host.server.app_runtime.companion_hub = hub
    ctx.simulate_exit = False

    async def recover() -> None:
        await domain.command(ctx, "run.recover_read", {"run_id": original["id"], "confirmed": True})

    ctx.can_read = False
    with pytest.raises(domain.PluginAppError, match="permission_required"):
        await recover()
    ctx.can_read = True
    ctx.key = "other-member"
    with pytest.raises(domain.PluginAppError, match="receipt_not_found"):
        await recover()
    ctx.key = "test"
    await recover()
    account = ctx.doc["accounts"][0]
    assert not account.get("baseline_audit_id") and not account.get("identity_confirmed_at")
    assert original["recovered_at"] and original["status"] == "success"
    assert len(ctx.doc["runs"]) == 1 and phone.sent.empty()
    if kind == "audit":
        assert ctx.doc["audits"][0]["status"] == "pending_confirmation"
    else:
        assert account["pending_identity"]["read_at"] == original["dispatched_at"]
    with pytest.raises(domain.PluginAppError, match="run_not_reconcilable"):
        await recover()
    assert len(ctx.doc["runs"]) == 1 and phone.sent.empty()
    await hub.shutdown()
    db.close()


@pytest.mark.parametrize(
    "kind",
    [
        "publish",
        "comment",
        "reply",
        "reply_delete",
        "daily",
        "profile",
        "account_profile_apply",
        "browse",
    ],
)
async def test_recovery_forbids_writes_and_other_kinds(kind: str) -> None:
    ctx = ReadingPhone(base_doc())
    ctx.doc["runs"] = [{"id": "a", "task_id": "xhs_a", "kind": kind, "status": "unknown"}]
    with pytest.raises(domain.PluginAppError, match="run_not_reconcilable"):
        await domain.command(ctx, "run.recover_read", {"run_id": "a", "confirmed": True})
    assert not ctx.phone_calls and ctx.doc["runs"][0]["status"] == "unknown"


@pytest.mark.parametrize("change", ["revoke", "account", "newer", "expired", "busy", "stopped"])
async def test_old_identity_never_becomes_fresh_by_recovery(change: str) -> None:
    ctx = ReadingPhone(base_doc())
    account = ctx.doc["accounts"][0]
    old = (datetime.now(UTC) - timedelta(hours=2)).isoformat()
    account.update(authorized_at=old, profile_identity={"run_id": "a"})
    run = {
        "id": "a",
        "task_id": "xhs_a",
        "kind": "account_identity",
        "status": "interrupted",
        "account_id": "a1",
        "device_id": "phone-1",
        "read_authorization": old,
        "account_snapshot": domain.account_identity(account),
        "dispatched_at": (datetime.now(UTC) - timedelta(hours=1)).isoformat(),
    }
    ctx.doc["runs"] = [run]
    if change == "account":
        account["version"] += 1
    if change == "revoke":
        account["authorized_at"] = None
    if change == "newer":
        ctx.doc["runs"].append({**run, "id": "b"})
    if change == "busy":
        run["status"] = "running"
    if change == "stopped":
        run["status"] = "stopped_unverified"

    async def saved(*_: Any) -> Any:
        assert change == "expired"
        from types import SimpleNamespace

        return SimpleNamespace(
            device_id="phone-1",
            task_id="xhs_a",
            success=True,
            error_code=None,
            final_screenshot=b"proof",
            message='IDENTITY_JSON:{"v":1,"status":"visible","accountId":"secret-account"}',
        )

    ctx.saved_phone_result = saved  # type: ignore[attr-defined]
    with pytest.raises(domain.PluginAppError):
        await domain.command(ctx, "run.recover_read", {"run_id": "a", "confirmed": True})
    assert not account.get("pending_identity") and not ctx.phone_calls
