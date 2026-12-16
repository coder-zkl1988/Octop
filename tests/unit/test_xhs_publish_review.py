"""A post ID proves a submission, not its availability to other accounts."""

from __future__ import annotations

from copy import deepcopy
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock

import pytest

from tests.unit.test_xhs_app_domain import FakeContext, domain
from tests.unit.test_xhs_workspace import FULL, ctx_with

_intent = {"kind": "publish", "account_id": "a1", "draft_id": "d1", "confirmed": True}


def configured() -> FakeContext:
    ctx = ctx_with({**FULL, "rules": {**FULL["rules"], "publish_window": "00:00-23:59"}})
    ctx.doc["member_settings"] = {
        "automation_level": "full",
        "publish_window": "00:00-23:59",
        "task_gap_minutes": 0,
        "ai_proactive": "off",
    }
    ctx.doc["drafts"][0].update(nature="life", review_status="approved", images=[])
    return ctx


def readback(**values: Any) -> dict[str, Any]:
    return {
        "verified": True,
        "account_matches": True,
        "target_matches": True,
        "post_id": "example-post",
        "status": "completed",
        **values,
    }


async def submit(ctx: FakeContext, proof: dict[str, Any]) -> dict[str, Any]:
    ctx.receipts.append(proof)
    await domain.command(ctx, "run.precheck", _intent)
    await domain.command(
        ctx,
        "run.start",
        {
            **_intent,
            "confirm_digest": ctx.doc["prechecks"][-1]["digest"],
            "idempotency_key": "post-intent-a",
        },
    )
    await ctx.drain()
    return ctx.doc["runs"][0]


async def save_revision(ctx: FakeContext) -> None:
    original = deepcopy(ctx.doc["drafts"][0])
    await domain.command(
        ctx,
        "draft.save",
        {
            "id": original["id"],
            "version": original["version"],
            "project_id": "p1",
            "account_id": "a1",
            "title": "未发布的修订稿",
            "content": "重写内容",
        },
    )
    assert ctx.doc["drafts"][0] == original
    revision = ctx.doc["drafts"][-1]
    assert revision["id"] != original["id"] == revision["revision_of"]
    assert revision["version"] == 1 and revision["nature"] == "life"
    assert revision["review_status"] == "pending_review"
    assert not {
        "published_run_id",
        "submitted_run_id",
        "post_id",
        "review_log",
        "checks",
        "scheduled_at",
    }.intersection(revision)


@pytest.mark.asyncio
async def test_inflight_and_published_edits_fork_without_retargeting_the_claim(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = configured()
    dispatch = ctx.run_phone

    async def edit_before_receipt(*args: Any, **kwargs: Any) -> Any:
        result = await dispatch(*args, **kwargs)
        assert ctx.doc["runs"][0]["status"] == "running"
        await save_revision(ctx)
        return result

    monkeypatch.setattr(ctx, "run_phone", edit_before_receipt)
    run = await submit(ctx, readback(platform_status="approved"))
    original, revision = ctx.doc["drafts"]
    assert original["title"] == run["draft_snapshot"]["title"]
    assert original["published_run_id"] == run["id"]
    assert revision["review_status"] == "pending_review"
    await save_revision(ctx)
    assert len({d["id"] for d in ctx.doc["drafts"]}) == 3


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "change", [{"title": "旧版本被改写"}, {"version": 99}, {"submitted_run_id": "other"}]
)
async def test_stale_claim_cannot_change_review_or_publish_edited_draft(
    change: dict[str, Any],
) -> None:
    ctx = configured()
    run = await submit(ctx, readback(platform_status="reviewing"))
    ctx.doc["drafts"][0].update(change)
    edited = deepcopy(ctx.doc["drafts"][0])
    ctx.receipts.append(readback(platform_status="approved"))
    await domain.command(ctx, "publish.recheck", {"run_id": run["id"], "confirmed": True})
    await ctx.drain()
    assert ctx.doc["runs"][0]["status"] == "operator_verified"
    assert ctx.doc["drafts"][0] == edited


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "proof,expected",
    [
        (readback(), "awaiting_verification"),
        (readback(status="approved"), "awaiting_verification"),
        (readback(platform_status="unknown"), "awaiting_verification"),
        (readback(platform_status="公开可见"), "awaiting_verification"),
        (readback(platform_status="笔记审核中"), "platform_reviewing"),
        (readback(status="reviewing"), "platform_reviewing"),
        (readback(platform_status="审核未通过"), "platform_rejected"),
        (readback(platform_status="approved", status="reviewing"), "awaiting_verification"),
        (readback(platform_status="approved", review_status="reviewing"), "awaiting_verification"),
        (readback(platform_status="approved", review_status="rejected"), "awaiting_verification"),
        (readback(platform_status="approved", review_status="unknown"), "awaiting_verification"),
        (readback(platform_status="approved", review_status="正常?"), "awaiting_verification"),
        (readback(platform_status="approved", review_status="normal"), "operator_verified"),
        (readback(platform_status="approved", status="failure"), "unknown"),
        (readback(platform_status="approved", status="unexpected"), "unknown"),
        (readback(platform_status="approved", post_id="0"), "unknown"),
        (readback(platform_status="approved", post_id="000"), "unknown"),
        (
            readback(platform_status="approved", post_url="https://xiaohongshu.com/explore/other"),
            "unknown",
        ),
        (readback(platform_status="approved", account_matches=False), "unknown"),
        (readback(platform_status="approved", post_id=" "), "unknown"),
        (readback(platform_status="approved", post_id="..."), "unknown"),
        (readback(platform_status="approved", post_id="unknown", post_url="…"), "unknown"),
        (readback(platform_status="approved", target_matches=False), "unknown"),
        (readback(platform_status="approved", status="aborted"), "unknown"),
        (readback(platform_status="笔记状态正常"), "operator_verified"),
    ],
)
async def test_submission_only_counts_confirmed_notes(proof: dict[str, Any], expected: str) -> None:
    ctx = configured()
    run = await submit(ctx, proof)
    assert run["status"] == expected
    assert "平台审核状态" in ctx.phone_calls[0]["task"]
    published = expected == "operator_verified"
    assert (ctx.doc["drafts"][0]["review_status"] == "published") == published
    assert bool(domain.performance.published(ctx.doc)) == published
    assert domain.workspace.health(ctx, ctx.doc)[0]["publish_ok"] == int(published)
    if published:
        assert run["auto_verified"] and not run.get("operator_user_id")
    if expected.startswith("platform_"):
        with pytest.raises(domain.PluginAppError, match="verification_required"):
            await domain.command(
                ctx,
                "run.verify",
                {
                    "run_id": run["id"],
                    "evidence_url": run["evidence_url"],
                    "reference": "作者主页可见",
                    "confirmed": True,
                },
            )
        with pytest.raises(domain.PluginAppError):
            await domain.command(ctx, "run.precheck", _intent)


@pytest.mark.asyncio
async def test_completed_phone_task_with_only_placeholder_is_uncertain(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = configured()
    dispatch = ctx.run_phone

    async def placeholder(*args: Any, **kwargs: Any) -> Any:
        result = await dispatch(*args, **kwargs)
        result.message = "..."
        result.status = "completed"
        return result

    monkeypatch.setattr(ctx, "run_phone", placeholder)
    run = await submit(ctx, readback())
    assert run["status"] == "unknown"
    assert not domain.performance.published(ctx.doc)
    assert ctx.doc["drafts"][0]["review_status"] != "published"
    assert len(ctx.phone_calls) == 1
    assert ",...}" not in ctx.phone_calls[0]["task"]
    with pytest.raises(domain.PluginAppError, match="duplicate_operation"):
        await domain.command(
            ctx,
            "run.start",
            {
                **_intent,
                "idempotency_key": "a-new-key",
                "confirm_digest": ctx.doc["prechecks"][-1]["digest"],
            },
        )
    assert len(ctx.phone_calls) == 1


@pytest.mark.asyncio
async def test_real_link_is_used_when_id_is_a_placeholder() -> None:
    ctx = configured()
    link = "https://xhslink.com/a/real-link"
    parent = await submit(ctx, readback(post_id="...", post_url=link, platform_status="reviewing"))
    assert not parent["evidence"].get("post_id")
    assert parent["status"] == "platform_reviewing"
    ctx.receipts.append(readback(post_id="", post_url=link, platform_status="approved"))
    await domain.command(ctx, "publish.recheck", {"run_id": parent["id"], "confirmed": True})
    await ctx.drain()
    assert ctx.doc["drafts"][0]["review_status"] == "published"
    assert ctx.doc["drafts"][0]["post_url"] == link
    assert not ctx.doc["drafts"][0]["post_id"]


@pytest.mark.asyncio
async def test_moderation_is_rechecked_read_only_and_cannot_publish_twice() -> None:
    ctx = configured()
    parent = await submit(ctx, readback(platform_status="reviewing"))
    assert parent["next_review_at"] > parent["created_at"]
    assert len(ctx.media_calls) == 0
    with pytest.raises(domain.PluginAppError, match="draft_submitted"):
        await domain.command(ctx, "plan.update", {"ids": ["d1"], "action": "approve"})
    await save_revision(ctx)
    await domain.tick(ctx)
    assert len(ctx.doc["runs"]) == 1
    ctx.doc["runs"][0]["next_review_at"] = (datetime.now(UTC) - timedelta(minutes=1)).isoformat()
    ctx.receipts.append(readback(platform_status="reviewing"))
    await domain.tick(ctx)
    await domain.tick(ctx)
    await ctx.drain()
    assert len(ctx.doc["runs"]) == 2 and ctx.doc["runs"][0]["status"] == "platform_reviewing"
    assert ctx.doc["runs"][0]["review_checks"] == 1
    ctx.receipts.append(readback(platform_status="approved"))
    cmd = {"run_id": parent["id"], "confirmed": True}
    await domain.command(ctx, "publish.recheck", cmd)
    await ctx.drain()
    with pytest.raises(domain.PluginAppError, match="publish_check_stale"):
        await domain.command(ctx, "publish.recheck", cmd)
    assert ctx.doc["drafts"][0]["review_status"] == "published"
    assert ctx.doc["drafts"][0]["published_run_id"] == parent["id"]
    assert ctx.doc["drafts"][1]["review_status"] == "pending_review"
    assert len(domain.performance.published(ctx.doc)) == 1
    assert ctx.doc["runs"][0]["evidence"]["platform_status"] == "reviewing"
    assert ctx.doc["runs"][0]["platform_status"] == "approved"
    assert ctx.doc["runs"][-1]["evidence"]["platform_status"] == "approved"
    assert len(ctx.phone_calls) == 3
    for call in ctx.phone_calls[1:]:
        assert "example-post" in call["task"]
        assert call["policy"]["confirmationPolicy"]["publish"] == "forbidden"
        assert call["policy"]["confirmationPolicy"]["comment"] == "forbidden"
    assert ctx.doc["runs"][0]["review_evidence_url"] == ctx.doc["runs"][-1]["evidence_url"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "change",
    [
        {"target_matches": False},
        {"post_id": "wrong"},
        {"account_matches": False},
        {"platform_status": "unknown"},
        {"review_status": "rejected"},
        {"status": "failure"},
    ],
)
async def test_unmatched_review_never_promotes_original(change: dict[str, Any]) -> None:
    ctx = configured()
    original = await submit(ctx, readback(platform_status="reviewing"))
    ctx.receipts.append(readback(**{"platform_status": "approved", **change}))
    await domain.command(ctx, "publish.recheck", {"run_id": original["id"], "confirmed": True})
    await ctx.drain()
    assert ctx.doc["runs"][0]["status"] == "platform_reviewing"
    assert ctx.doc["runs"][-1]["error"] == "publish_check_inconclusive"
    assert ctx.doc["runs"][0]["next_review_at"] > ctx.doc["runs"][0]["updated_at"]
    assert not domain.performance.published(ctx.doc)
    ctx.doc["accounts"][0]["platform_account_id"] = "changed-account"
    with pytest.raises(domain.PluginAppError, match="publish_check_stale"):
        await domain.command(ctx, "publish.recheck", {"run_id": original["id"], "confirmed": True})


@pytest.mark.asyncio
async def test_no_model_stops_precheck_and_last_dispatch(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = configured()
    device = {**ctx.device("phone-1"), "vlm_ready": False}
    monkeypatch.setattr(ctx, "device", lambda _: device)
    with pytest.raises(domain.PluginAppError, match="phone_model_not_ready"):
        await domain.command(ctx, "run.precheck", _intent)
    assert not ctx.doc["runs"] and not ctx.doc["prechecks"]
    device["vlm_ready"] = True
    monkeypatch.setattr(
        ctx,
        "run_phone",
        AsyncMock(side_effect=domain.PluginAppError("phone_model_not_ready", status=409)),
    )
    run = await submit(ctx, readback())
    assert run["status"] == "error" and run["error"] == "phone_model_not_ready"
    assert ctx.doc["drafts"][0]["review_status"] == "approved"


@pytest.mark.asyncio
async def test_read_only_check_budget_and_member_pause(monkeypatch: pytest.MonkeyPatch) -> None:
    ctx = configured()
    monkeypatch.setattr(domain.workspace, "device_rest_reason", lambda *args, **kw: "")
    await submit(ctx, readback(platform_status="reviewing"))
    overdue = (datetime.now(UTC) - timedelta(minutes=1)).isoformat()
    ctx.doc["runs"][0]["next_review_at"] = overdue
    ctx.doc["member_settings"].update(paused=True, paused_scope=["publish"])
    await domain.publishing.tick(ctx, domain)
    assert not ctx.spawned
    ctx.doc["member_settings"]["paused"] = False
    for _ in domain.publishing.CHECK_DELAYS:
        ctx.receipts.append(readback(platform_status="reviewing"))
        ctx.doc["runs"][0]["next_review_at"] = overdue
        await domain.publishing.tick(ctx, domain)
        await ctx.drain()
    assert "next_review_at" not in ctx.doc["runs"][0]
    assert ctx.doc["runs"][0]["review_manual_required"] is True
    await domain.publishing.tick(ctx, domain)
    assert not ctx.spawned
    assert [v["kind"] for v in ctx.doc["runs"]] == [
        "publish",
        "publish_check",
        "publish_check",
        "publish_check",
    ]
    assert not any(s["id"].startswith("suggest:idle:") for s in domain.studio._suggestions(ctx.doc))


@pytest.mark.asyncio
async def test_rejected_note_requires_revision_and_cannot_go_back_on_schedule() -> None:
    ctx = configured()
    await submit(ctx, readback(platform_status="reviewing"))
    parent = ctx.doc["runs"][0]
    ctx.receipts.append(readback(platform_status="rejected"))
    await domain.command(ctx, "publish.recheck", {"run_id": parent["id"], "confirmed": True})
    await ctx.drain()
    draft = ctx.doc["drafts"][0]
    assert draft["review_status"] == "platform_rejected"
    with pytest.raises(domain.PluginAppError, match="platform_rejected"):
        await domain.command(ctx, "plan.update", {"action": "approve", "ids": ["d1"]})
    await domain.command(
        ctx,
        "draft.save",
        {
            "id": "d1",
            "version": draft["version"],
            "account_id": "a1",
            "project_id": "p1",
            "title": "修改内容",
            "content": "重新审核此稿",
        },
    )
    assert ctx.doc["drafts"][0]["review_status"] == "platform_rejected"
    assert ctx.doc["drafts"][1]["review_status"] == "pending_review"
    assert ctx.doc["drafts"][1]["revision_of"] == "d1"
    assert ctx.doc["runs"][0]["evidence"]["post_id"] == "example-post"
    assert not domain.performance.published(ctx.doc)


@pytest.mark.asyncio
async def test_checked_batch_updates_original_and_requires_manual_signoff() -> None:
    ctx = configured()
    ctx.doc["member_settings"]["automation_level"] = "semi"
    await domain.command(
        ctx,
        "batch.save",
        {
            "id": "batch-one",
            "project_id": "p1",
            "name": "发布审核",
            "items": [{"id": "one", "draft_id": "d1", "account_id": "a1"}],
        },
    )
    await domain.command(ctx, "batch.precheck", {"id": "batch-one", "version": 1})
    batch = ctx.doc["batches"][0]
    ctx.receipts.append(readback(platform_status="reviewing"))
    await domain.command(
        ctx,
        "batch.start",
        {
            "id": batch["id"],
            "version": batch["version"],
            "confirmed": True,
            "confirm_digest": batch["precheck"]["digest"],
            "idempotency_key": "batch-pub",
        },
    )
    await ctx.drain()
    assert ctx.doc["batches"][0]["status"] == "platform_reviewing"
    ctx.receipts.append(readback(platform_status="approved"))
    await domain.command(
        ctx, "publish.recheck", {"run_id": ctx.doc["runs"][0]["id"], "confirmed": True}
    )
    await ctx.drain()
    run = ctx.doc["runs"][0]
    assert ctx.doc["batches"][0]["status"] == run["status"] == "awaiting_verification"
    assert not domain.performance.published(ctx.doc)
    await domain.command(
        ctx,
        "run.verify",
        {
            "run_id": run["id"],
            "confirmed": True,
            "reference": "核实状态正常",
            "evidence_url": run["evidence_url"],
        },
    )
    assert ctx.doc["batches"][0]["status"] == "completed"
    assert ctx.doc["drafts"][0]["review_status"] == "published"
    assert not ctx.doc["runs"][0].get("auto_verified")
    assert len(ctx.phone_calls) == 2


@pytest.mark.asyncio
async def test_mixed_failed_reads_stop_after_budget_and_allow_manual_recovery(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = configured()
    monkeypatch.setattr(domain.workspace, "device_rest_reason", lambda *args, **kw: "")
    parent = await submit(ctx, readback(platform_status="reviewing"))
    dispatch = ctx.run_phone
    for index, delay in enumerate(domain.publishing.CHECK_DELAYS):
        parent = ctx.doc["runs"][0]
        assert datetime.fromisoformat(parent["next_review_at"]) == (
            datetime.fromisoformat(parent["updated_at"]) + timedelta(minutes=delay)
        )
        parent["next_review_at"] = (datetime.now(UTC) - timedelta(minutes=1)).isoformat()
        if index == 1:
            monkeypatch.setattr(ctx, "run_phone", AsyncMock(side_effect=TimeoutError))
        else:
            monkeypatch.setattr(ctx, "run_phone", dispatch)
            ctx.receipts.append(readback(platform_status="unknown"))
        await domain.publishing.tick(ctx, domain)
        await ctx.drain()
        assert ctx.doc["runs"][-1]["status"] == "error"
        assert ctx.doc["runs"][0]["review_checks"] == index + 1
        assert ctx.doc["runs"][0]["status"] == "platform_reviewing"
    assert parent["review_manual_required"] and "next_review_at" not in parent
    await domain.publishing.tick(ctx, domain)
    assert not ctx.spawned
    ctx.receipts.append(readback(platform_status="approved"))
    await domain.command(ctx, "publish.recheck", {"run_id": parent["id"], "confirmed": True})
    await ctx.drain()
    assert ctx.doc["runs"][0]["status"] == "operator_verified"
    assert not ctx.doc["runs"][0].get("review_manual_required")
    assert [r["kind"] for r in ctx.doc["runs"]] == ["publish"] + ["publish_check"] * 4


@pytest.mark.asyncio
async def test_generate_forks_and_stale_save_cannot_create_another_revision(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ctx = configured()
    await submit(ctx, readback(platform_status="approved"))
    original = deepcopy(ctx.doc["drafts"][0])
    monkeypatch.setattr(
        ctx, "generate_text", AsyncMock(return_value='{"title":"新标题","content":"改写正文"}')
    )
    await domain.command(
        ctx,
        "content.generate",
        {"id": "d1", "project_id": "p1", "version": original["version"], "theme": "分享"},
    )
    with pytest.raises(domain.PluginAppError, match="version_conflict"):
        await domain.command(
            ctx,
            "draft.save",
            {"id": "d1", "version": 1, "project_id": "p1", "title": "旧稿", "content": "旧稿"},
        )
    prior, revision = ctx.doc["drafts"]
    assert prior == original
    assert revision["revision_of"] == "d1" and revision["title"] == "新标题"
    assert revision["review_status"] == "pending_review"


@pytest.mark.asyncio
async def test_legacy_pending_review_uses_logged_version_increment() -> None:
    ctx = configured()
    parent = await submit(ctx, readback(platform_status="reviewing"))
    parent.pop("review_draft_version")
    ctx.receipts.append(readback(platform_status="approved"))
    await domain.command(ctx, "publish.recheck", {"run_id": parent["id"], "confirmed": True})
    await ctx.drain()
    assert ctx.doc["drafts"][0]["published_run_id"] == parent["id"]


@pytest.mark.asyncio
async def test_protected_edit_returns_client_revision_and_subsequent_read_is_accepted() -> None:
    ctx = configured()
    parent = await submit(ctx, readback(platform_status="reviewing"))
    original = ctx.doc["drafts"][0]
    revision_id = "b" * 32
    changes = {
        "id": "d1",
        "version": original["version"],
        "project_id": "p1",
        "account_id": "a1",
        "title": "一份修订稿",
        "content": "更新",
        "revision_id": revision_id,
    }
    await domain.command(ctx, "draft.save", changes)
    with pytest.raises(domain.PluginAppError, match="version_conflict"):
        await domain.command(ctx, "draft.save", changes)
    with pytest.raises(domain.PluginAppError, match="draft_submitted"):
        await domain.command(ctx, "content.meta", {"id": "d1", "meta": {"nature": "marketing"}})
    ctx.receipts.append(readback(status="read", platform_status="approved"))
    await domain.command(ctx, "publish.recheck", {"run_id": parent["id"], "confirmed": True})
    await ctx.drain()
    old, new = ctx.doc["drafts"]
    assert old["title"] == original["title"] and old["review_status"] == "published"
    assert new["id"] == revision_id and new["revision_of"] == old["id"]
    assert new["review_status"] == "pending_review" and not new.get("post_id")
