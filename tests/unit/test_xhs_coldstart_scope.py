"""X03–X05: project isolation, pause lifecycle and daily rule restoration."""

from copy import deepcopy
from datetime import timedelta

import pytest

from tests.unit.test_xhs_workspace import FULL, ctx_with, domain, workspace

pytestmark = pytest.mark.asyncio
TARGET = {"project_id": "p1", "account_id": "a1"}


async def test_project_stages_and_legacy_default_are_independent() -> None:
    ctx = ctx_with(FULL)
    ctx.doc["projects"].append({"id": "p2", "name": "Other"})
    first = ctx.doc["accounts"][0]
    first["entry_mode"] = "new"
    second = dict(first, id="a2", project_id="p2", device_id="phone-2")
    ctx.doc["accounts"].append(second)
    default = [{**workspace.DEFAULT_STAGES[0], "daily_target_posts": 45}]
    custom = [{**default[0], "daily_target_posts": 11}]
    ctx.doc["member_settings"] = {"cold_start": default}
    with pytest.raises(domain.PluginAppError, match="project_required"):
        await domain.command(ctx, "coldstart.save", {"stages": custom})
    first, second = ctx.doc["accounts"]
    await domain.command(ctx, "coldstart.save", {"project_id": "p1", "stages": custom})
    await domain.command(ctx, "settings.save", {"version": 0})
    await domain.command(ctx, "coldstart.apply", TARGET)
    assert first["operation_settings"]["browse_defaults"]["daily_target_posts"] == 11
    assert "cold_start_started_on" not in second
    await domain.command(ctx, "coldstart.apply", {"account_id": "a2"})
    assert second["operation_settings"]["browse_defaults"]["daily_target_posts"] == 45
    snap = await domain.snapshot(ctx)
    assert snap["member_settings"]["cold_start"] == default
    assert snap["cold_start_by_project"] == {"p1": custom, "p2": default}
    assert snap["cold_start_status"]["a1"]["daily_target_posts"] == 11
    assert snap["cold_start_status"]["a2"]["daily_target_posts"] == 45


@pytest.mark.parametrize("command", ["coldstart.apply", "coldstart.pause", "coldstart.observe"])
async def test_cross_project_target_rejected(command: str) -> None:
    ctx = ctx_with(FULL)
    ctx.doc["accounts"][0]["entry_mode"] = "new"
    before = deepcopy(ctx.doc)
    with pytest.raises(domain.PluginAppError, match="account_project_mismatch"):
        await domain.command(ctx, command, {**TARGET, "project_id": "p2", "drift": "same"})
    assert ctx.doc == before


@pytest.mark.parametrize("early", [True, False])
async def test_graduation_restores_daily_settings_and_only_clears_cold_pause(early: bool) -> None:
    ctx = ctx_with(FULL)
    account = ctx.doc["accounts"][0]
    daily = {
        "version": 5,
        "source": "account",
        "browse_defaults": {"daily_target_posts": 92},
        "interaction": {"follow": {"enabled": True, "daily_cap": 2, "ratio_percent": 5}},
    }
    account.update(entry_mode="new", paused=True, operation_settings=deepcopy(daily))
    plan = [{**workspace.DEFAULT_STAGES[0], "day_to": 21}]
    await domain.command(ctx, "coldstart.save", {"project_id": "p1", "stages": plan})
    await domain.command(ctx, "coldstart.apply", TARGET)
    assert account["operation_settings"]["browse_defaults"]["daily_target_posts"] == 30
    plan[0]["like"] = [True, 1, 5]
    await domain.command(ctx, "coldstart.save", {"project_id": "p1", "stages": plan})
    await domain.command(ctx, "coldstart.apply", TARGET)
    assert account["operation_settings"]["interaction"]["like"]["enabled"] is True
    await domain.command(ctx, "coldstart.apply", TARGET)
    assert account["operation_settings"]["version"] == 7
    await domain.command(ctx, "coldstart.pause", {**TARGET, "paused": True})
    assert account["cold_start_paused"] is True
    if early:
        await domain.command(ctx, "coldstart.apply", {**TARGET, "graduate": True})
    else:
        account["cold_start_started_on"] = (workspace._today(ctx) - timedelta(days=21)).isoformat()
        await workspace.tick(ctx, domain)
    assert workspace.cold_start_stage(ctx, ctx.doc, account)["graduated"]
    assert account["cold_start_paused"] is False
    assert account["paused"] is True
    restored = account["operation_settings"]
    assert restored == {**daily, "version": 8, "updated_at": restored["updated_at"]}
    plan[0]["day_to"] = 30
    await domain.command(ctx, "coldstart.save", {"project_id": "p1", "stages": plan})
    await workspace.tick(ctx, domain)
    assert account["operation_settings"] == restored
    assert workspace.cold_start_stage(ctx, ctx.doc, account)["graduated"]
    await domain.command(ctx, "coldstart.apply", TARGET)
    assert account["operation_settings"]["cold_start_stage"] == "起步"


async def test_legacy_graduation_uses_mirrored_daily_budget() -> None:
    ctx = ctx_with(FULL)
    account = ctx.doc["accounts"][0]
    account.update(
        entry_mode="new",
        cold_start_paused=True,
        browse_defaults={"daily_target_posts": 92},
        operation_settings={
            "cold_start_stage": "起步",
            "browse_defaults": {"daily_target_posts": 30},
        },
    )
    await domain.command(ctx, "coldstart.apply", {"account_id": "a1", "graduate": True})
    assert account["operation_settings"]["browse_defaults"]["daily_target_posts"] == 92
    assert account["cold_start_paused"] is False


async def test_updating_an_active_stage_does_not_restart_the_clock() -> None:
    ctx = ctx_with(FULL)
    account = ctx.doc["accounts"][0]
    yesterday = (workspace._today(ctx) - timedelta(days=1)).isoformat()
    account.update(entry_mode="new", cold_start_started_on=yesterday)
    await domain.command(ctx, "coldstart.apply", TARGET)
    assert workspace.cold_start_stage(ctx, ctx.doc, account)["day"] == 2
    await domain.command(ctx, "coldstart.apply", {**TARGET, "graduate": True})
    assert account["cold_start_started_on"] == yesterday
    assert workspace.cold_start_stage(ctx, ctx.doc, account)["graduated"]
