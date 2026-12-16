"""Chat tools prepare work and hand back a card; they never confirm on the person's behalf."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
import yaml

from octop.infra.plugin_apps.contracts import current_context
from tests.unit.test_xhs_app_domain import domain
from tests.unit.test_xhs_workspace import FULL, ctx_with

_spec = importlib.util.spec_from_file_location(
    "xhs_ops_main", Path(domain.__file__).with_name("main.py")
)
assert _spec and _spec.loader
tools = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(tools)


def _ctx() -> Any:
    ctx = ctx_with(FULL)
    manifest = yaml.safe_load(
        Path(domain.__file__).with_name("plugin.yaml").read_text(encoding="utf-8")
    )
    ctx.host = SimpleNamespace(
        **vars(ctx.host), module=lambda _id: domain, definition=lambda *_args, **_kwargs: manifest
    )
    return ctx


async def _call(ctx: Any, fn: Any, *args: Any, **kwargs: Any) -> dict[str, Any]:
    token = current_context.set(ctx)
    try:
        return json.loads(await fn(*args, **kwargs))
    finally:
        current_context.reset(token)


@pytest.mark.asyncio
async def test_an_unclear_project_name_becomes_a_question_not_a_guess() -> None:
    ctx = _ctx()
    ctx.doc["projects"].append({"id": "p2", "version": 1, "name": "Q"})
    result = await _call(ctx, tools.xhs_generate_profile, "不存在")
    assert "octop_ui" not in result and "请向用户确认" in result["text"]


@pytest.mark.asyncio
async def test_a_refused_command_is_relayed_instead_of_retried() -> None:
    ctx = _ctx()
    # No client brief yet, so the workbench refuses to generate a profile.
    result = await _call(ctx, tools.xhs_generate_profile, "P")
    assert "octop_ui" not in result and "工作台拒绝了这次操作" in result["text"]
    assert not ctx.doc["projects"][0].get("profile")


@pytest.mark.asyncio
async def test_organizing_a_material_saves_it_unconfirmed_and_returns_a_card() -> None:
    ctx = _ctx()

    async def generate(*_args: Any, **_kwargs: Any) -> str:
        return json.dumps({"title": "周末去天坛", "formats": ["生活碎片型图文"]})

    ctx.generate_text = generate
    result = await _call(ctx, tools.xhs_organize_material, "周末去了天坛，银杏很好看")
    material = ctx.doc["materials"][0]
    assert result["octop_ui"]["renderer"] == "xhs_card"
    assert result["data"] == {
        "kind": "material",
        "url": "/apps/xhs-ops",
        "material_id": material["id"],
    }
    assert not material.get("confirmed") and "不要替用户确认" in result["text"]
    assert ctx.doc["content_tasks"] == [] and ctx.doc["drafts"][0]["id"] == "d1"


@pytest.mark.asyncio
async def test_diagnosis_needs_a_confirmed_baseline_first() -> None:
    ctx = _ctx()
    result = await _call(ctx, tools.xhs_diagnose_account, "A")
    # No baseline yet: the audit card comes back instead of a diagnosis.
    assert result["data"]["kind"] == "audit" and "审计基线" in result["text"]
    assert ctx.doc["diagnoses"] == []


@pytest.mark.asyncio
async def test_daily_plan_tool_prechecks_but_never_starts_the_phone() -> None:
    from tests.unit import test_xhs_daily as daily_fixture

    ctx = await daily_fixture.context()
    ctx.host = SimpleNamespace(**vars(ctx.host), module=lambda _id: domain)
    account = ctx.doc["accounts"][0]
    account["operation_settings"] = {
        "browse_defaults": {"daily_target_posts": 2, "daily_segments": 1},
        "interaction": domain.operations.InteractionConfig().model_dump(),
    }
    result = await _call(ctx, tools.xhs_daily_plan, account["name"])
    day = ctx.doc["operation_days"][-1]
    assert result["data"]["kind"] == "daily" and result["data"]["day_id"] == day["id"]
    assert day["status"] == "planned" and day["precheck"]["digest"]
    # Nothing is dispatched: starting stays a click on the card.
    assert ctx.doc["runs"] == [] and ctx.phone_calls == [] and ctx.spawned == []


@pytest.mark.asyncio
async def test_audit_tool_starts_one_read_only_inventory_and_leaves_the_baseline_to_the_person() -> (
    None
):
    ctx = _ctx()
    result = await _call(ctx, tools.xhs_audit_account, "A")
    assert result["data"] == {"kind": "audit", "url": "/apps/xhs-ops", "account_id": "a1"}
    audit_runs = [r for r in ctx.doc["runs"] if r["kind"] == "audit"]
    assert len(audit_runs) == 1 and audit_runs[0]["status"] == "queued"
    # Asking again while it runs does not queue a second inventory.
    await _call(ctx, tools.xhs_audit_account, "A")
    assert len([r for r in ctx.doc["runs"] if r["kind"] == "audit"]) == 1
    assert ctx.doc["audits"] == []


@pytest.mark.asyncio
async def test_audit_tool_needs_the_person_to_authorize_takeover_first() -> None:
    ctx = _ctx()
    ctx.doc["accounts"][0]["authorized_at"] = None
    result = await _call(ctx, tools.xhs_audit_account, "A")
    assert "octop_ui" not in result and "授权" in result["text"]
    assert ctx.doc["runs"] == []


@pytest.mark.asyncio
async def test_alerts_for_one_paused_account_open_the_identity_recheck_card() -> None:
    ctx = _ctx()
    ctx.doc["accounts"][0].update(paused=True, safety_pause={"code": "login_required"})
    result = await _call(ctx, tools.xhs_account_alerts)
    assert result["data"]["kind"] == "alerts" and result["data"]["account_id"] == "a1"
    # Nothing is resumed or retried by the tool itself.
    assert ctx.doc["accounts"][0]["paused"] is True and ctx.doc["runs"] == []
    ctx.doc["accounts"][0]["paused"] = False
    general = await _call(ctx, tools.xhs_account_alerts)
    assert "account_id" not in general["data"]


async def test_brief_is_scoped_read_only_and_does_not_mix_checkpoints() -> None:
    ctx = _ctx()
    ctx.doc["accounts"].append({"id": "a2", "project_id": "p2", "name": "A", "paused": True})
    ctx.doc["reply_items"] = [
        {"account_id": "a1", "status": "new", "kind": "negative", "text": "private"},
        {"account_id": "a2", "status": "new", "kind": "negative", "text": "another"},
    ]
    row = {
        "account_id": "a1",
        "publish_run_id": "pub",
        "checkpoint": "24h",
        "status": "read",
        "stats": {"views": 100, "likes": 4, "collects": 2, "comments": 2},
    }
    ctx.doc["post_stats"] = [
        row,
        row,
        {**row, "account_id": "a2", "publish_run_id": "other"},
        {**row, "checkpoint": "3d", "stats": {"views": 20}},
        {**row, "checkpoint": "7d", "status": "unavailable"},
    ]
    before = await ctx.read()
    ambiguous = await _call(ctx, tools.xhs_operations_brief, account="A")
    assert "唯一" in ambiguous["text"] and "data" not in ambiguous
    brief = await _call(ctx, tools.xhs_operations_brief, project="P", account="A")
    assert brief["data"]["kind"] == "brief"
    lines = {item["label"]: item["value"] for item in brief["data"]["lines"]}
    assert "暂停 0" in lines["账号"] and "负面 1" in lines["笔记维护"]
    assert "8.0%" in lines["24 小时"] and "1/1" in lines["24 小时"]
    assert "未知" in lines["3 天"] and "未知" in lines["7 天"]
    assert "private" not in str(brief) and "secret-account" not in str(brief)
    ctx.license.features = ["xhs.analytics"]
    limited = await _call(ctx, tools.xhs_operations_brief)
    assert {item["feature"] for item in limited["data"]["lines"]} == {"xhs.analytics"}
    assert "data" not in await _call(ctx, tools.xhs_operations_brief, account="A")
    assert before == ctx.doc and not ctx.phone_calls and not ctx.spawned


async def test_scoped_planning_rejects_other_accounts_in_prompt_and_result() -> None:
    ctx = _ctx()
    ctx.doc["projects"].append({"id": "p2", "name": "Other"})
    ctx.doc["accounts"].append({"id": "a2", "project_id": "p1", "name": "B"})
    ctx.doc["materials"] = [
        {
            "status": "active",
            "id": "wrong",
            "owner": "account",
            "account_ids": ["a2"],
            "text": "private",
        },
        {
            "status": "active",
            "id": "unrelated",
            "project_id": "p2",
            "owner": "public",
            "text": "private",
        },
    ]
    ctx.doc["post_stats"] = [
        {"account_id": "a2", "stats": {"likes": 3}},
        {"account_id": "a1", "stats": {"likes": 19}, "checkpoint": "3d"},
    ]
    no_scope = await _call(ctx, tools.xhs_prepare_content, "one note")
    assert "多个项目" in no_scope["text"] and not ctx.doc["content_tasks"]
    assert (
        "唯一"
        in (await _call(ctx, tools.xhs_prepare_content, project="Other", account="A"))["text"]
    )

    async def plan(_system: str, prompt: str, **_: Any) -> str:
        data = json.loads(prompt)
        assert [a["id"] for a in data["accounts"]] == ["a1"]
        assert "private" not in prompt
        assert [r["likes"] for r in data["recent_post_stats"]] == [19]
        return json.dumps(
            [
                {"account_id": "a1", "title": "Valid", "material_ids": ["wrong", "unrelated"]},
                {"account_id": "a2", "title": "Wrong account"},
            ]
        )

    ctx.generate_text = plan
    await domain.command(ctx, "plan.generate", {"project_id": "p1", "account_id": "a1", "count": 2})
    assert [(t["account_id"], t["material_ids"]) for t in ctx.doc["content_tasks"]] == [("a1", [])]
    with pytest.raises(domain.PluginAppError, match="account_project_mismatch"):
        await domain.command(ctx, "plan.generate", {"project_id": "p2", "account_id": "a1"})


async def test_comment_collection_respects_selected_account(monkeypatch: Any) -> None:
    ctx = _ctx()
    ctx.doc["accounts"].append(
        {"id": "a2", "project_id": "p1", "name": "B", "device_id": "device2"}
    )
    calls = []

    async def record(_ctx: Any, name: str, payload: Any) -> None:
        calls.append((name, payload))

    monkeypatch.setattr(domain, "command", record)
    assert "唯一" in (await _call(ctx, tools.xhs_check_comments, "missing"))["text"]
    await _call(ctx, tools.xhs_check_comments, "B")
    assert calls == [("inbox.collect", {"account_id": "a2"})]


async def test_chat_material_is_bound_to_requested_owner_before_organizing() -> None:
    ctx = _ctx()
    ctx.doc["accounts"].append({"id": "a2", "project_id": "p1", "name": "B"})

    async def organize(_system: str, prompt: str) -> str:
        assert [a["id"] for a in json.loads(prompt)["accounts"]] == ["a1"]
        return json.dumps({"suggested_account_ids": ["a2", "a1"]})

    ctx.generate_text = organize
    result = await _call(ctx, tools.xhs_organize_material, "周末行程", project="P", account="A")
    item = ctx.doc["materials"][0]
    assert result["data"]["material_id"] == item["id"]
    assert item["project_id"] == "p1" and item["account_ids"] == ["a1"]
    assert item["owner"] == "account" and not item["confirmed"]


async def test_chat_drafts_target_the_callers_batch_after_another_plan(monkeypatch: Any) -> None:
    ctx = _ctx()
    command = domain.command
    drafted = []

    async def plan(_system: str, _prompt: str, **_kwargs: Any) -> str:
        return json.dumps([{"account_id": "a1", "title": "first"}])

    async def concurrent(_ctx: Any, name: str, payload: Any) -> None:
        if name == "plan.generate":
            await command(ctx, name, payload)
            ctx.doc["last_plan"] = {"id": "another"}
            ctx.doc["content_tasks"].append(
                {"id": "other-task", "account_id": "a1", "project_id": "p1", "batch_id": "another"}
            )
        elif name == "task.generate":
            drafted.append(payload["id"])

    ctx.generate_text = plan
    monkeypatch.setattr(domain, "command", concurrent)
    result = await _call(ctx, tools.xhs_prepare_content, project="P", account="A", count=1)
    first = ctx.doc["content_tasks"][0]
    assert result["data"]["batch_id"] == first["batch_id"]
    assert drafted == [first["id"]]
