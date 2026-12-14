"""Workbench screens: persona files, rewriting, rescheduling, dismissals and a scoped pause."""

from __future__ import annotations

import base64
import json
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest

from tests.unit.test_xhs_app_domain import domain
from tests.unit.test_xhs_workspace import FULL, ctx_with

workspace = domain.workspace
PNG = base64.b64encode(b"\x89PNG\r\n\x1a\nimage").decode()


def _image() -> dict[str, Any]:
    return {"filename": "me.png", "mime_type": "image/png", "data_base64": PNG}


@pytest.mark.asyncio
async def test_persona_file_saves_profile_and_interest_pools() -> None:
    ctx = ctx_with(FULL)
    await domain.command(
        ctx,
        "persona_file.save",
        {
            "account_id": "a1",
            "version": 1,
            "age": "29",
            "gender": "女",
            "region": "成都",
            "occupation": "HR",
            "content_style": "知识分享",
            "bio_material": "天秤 · ENFJ",
            "core": ["通勤包", "通勤包", " 职场妆容 "],
            "extended": ["面试穿搭"],
            "general": ["探店"],
        },
    )
    account = ctx.doc["accounts"][0]
    assert account["persona"]["occupation"] == "HR"
    assert account["interest_pool"]["core"] == ["通勤包", "职场妆容"]
    assert account["content_style"] == "知识分享" and account["version"] == 2
    with pytest.raises(domain.PluginAppError, match="version_conflict"):
        await domain.command(ctx, "persona_file.save", {"account_id": "a1", "version": 1})


@pytest.mark.asyncio
async def test_real_portrait_needs_an_active_authorization() -> None:
    ctx = ctx_with(FULL)
    upload = {
        "account_id": "a1",
        "action": "upload",
        "group": "portrait",
        "label": "正面",
        "image": _image(),
    }
    with pytest.raises(domain.PluginAppError, match="portrait_authorization_required"):
        await domain.command(ctx, "persona_file.image", upload)
    # A clothing or hairstyle reference is not a person's likeness.
    await domain.command(ctx, "persona_file.image", {**upload, "group": "reference"})
    today = datetime.now(UTC).date()
    await domain.command(
        ctx,
        "consent.save",
        {
            "person": "小王",
            "covers": ["portrait"],
            "account_ids": ["a1"],
            "valid_from": today.isoformat(),
            "valid_to": (today + timedelta(days=90)).isoformat(),
            "proof_asset": "授权书.pdf",
        },
    )
    await domain.command(ctx, "persona_file.image", upload)
    images = ctx.doc["accounts"][0]["character_images"]
    assert [i["group"] for i in images] == ["reference", "portrait"]
    snapshot = await domain.snapshot(ctx)
    assert snapshot["persona_sources"]["a1"]["kind"] == "authorized"
    await domain.command(
        ctx,
        "persona_file.image",
        {"account_id": "a1", "action": "delete", "image_id": images[0]["id"]},
    )
    assert len(ctx.doc["accounts"][0]["character_images"]) == 1


@pytest.mark.asyncio
async def test_rewrite_sends_an_approved_draft_back_to_review() -> None:
    ctx = ctx_with(FULL)
    ctx.doc["drafts"][0].update(review_status="approved", nature="life")
    prompts: list[str] = []

    async def generate(system: str, _prompt: str, **_kwargs: Any) -> str:
        prompts.append(system)
        return json.dumps({"title": "新标题", "content": "新的正文", "hashtags": ["#通勤"]})

    ctx.generate_text = generate
    with pytest.raises(domain.PluginAppError, match="reference_required"):
        await domain.command(ctx, "content.rewrite", {"id": "d1", "version": 1, "mode": "imitate"})
    with pytest.raises(domain.PluginAppError, match="template_required"):
        await domain.command(ctx, "content.rewrite", {"id": "d1", "version": 1, "mode": "template"})
    await domain.command(ctx, "content.rewrite", {"id": "d1", "version": 1, "mode": "polish"})
    draft = ctx.doc["drafts"][0]
    assert draft["title"] == "新标题" and draft["hashtags"] == ["通勤"]
    assert draft["review_status"] == "pending_review"
    assert draft["review_log"][-1]["event"] == "AI 润色"
    assert "不写未经证实的疗效" in prompts[0]


@pytest.mark.asyncio
async def test_rewrite_keeps_the_draft_when_the_model_returns_garbage() -> None:
    ctx = ctx_with(FULL)

    async def generate(*_args: Any, **_kwargs: Any) -> str:
        return "抱歉，我不能"

    ctx.generate_text = generate
    with pytest.raises(domain.PluginAppError, match="rewrite_invalid"):
        await domain.command(ctx, "content.rewrite", {"id": "d1", "version": 1, "mode": "angle"})
    assert ctx.doc["drafts"][0]["title"] == "old title"


@pytest.mark.asyncio
async def test_reschedule_spreads_approved_drafts_inside_the_pace_rules() -> None:
    ctx = ctx_with(FULL)
    first = ctx.doc["drafts"][0]
    first.update(review_status="approved", nature="life", approved_at="2026-01-01T00:00:00+00:00")
    ctx.doc["drafts"].append(
        {**first, "id": "d2", "title": "second", "approved_at": "2026-01-02T00:00:00+00:00"}
    )
    await domain.command(ctx, "plan.reschedule", {})
    one, two = (datetime.fromisoformat(d["scheduled_at"]) for d in ctx.doc["drafts"])
    assert abs(two - one) >= timedelta(hours=48)
    assert all(d["review_status"] == "scheduled" for d in ctx.doc["drafts"])
    assert ctx.doc["last_reschedule"]["scheduled"] == 2
    assert ctx.doc["last_reschedule"]["unplaced"] == 0


@pytest.mark.asyncio
async def test_dismissed_alerts_and_cold_start_notes_reach_the_snapshot() -> None:
    ctx = ctx_with(FULL)
    await domain.command(ctx, "alert.dismiss", {"id": "gap:d1:x"})
    await domain.command(
        ctx, "coldstart.observe", {"drift": "closer", "note": "推荐页开始出现穿搭"}
    )
    await domain.command(ctx, "coldstart.pause", {"account_id": "a1", "paused": True})
    snapshot = await domain.snapshot(ctx)
    assert "gap:d1:x" in ctx.doc["dismissed_alerts"]
    assert snapshot["coldstart_observation"]["drift"] == "closer"
    assert ctx.doc["accounts"][0]["cold_start_paused"] is True
    assert all(a["id"] != "gap:d1:x" for a in snapshot["alerts"])


def test_member_pause_can_be_limited_to_accounts_and_kinds() -> None:
    doc = {
        "member_settings": {
            "paused": True,
            "paused_scope": ["publish"],
            "paused_accounts": ["a1"],
        }
    }
    assert workspace.member_pause_applies(doc, {"id": "a1"}, "publish") is True
    assert workspace.member_pause_applies(doc, {"id": "a1"}, "nurture") is False
    assert workspace.member_pause_applies(doc, {"id": "a2"}, "publish") is False
    # No scope given means everything stops.
    everything = {"member_settings": {"paused": True}}
    assert workspace.member_pause_applies(everything, {"id": "a2"}, "reply") is True
    assert workspace.member_pause_applies({"member_settings": {}}, {"id": "a1"}, "publish") is False


@pytest.mark.asyncio
async def test_scoped_pause_records_scope_and_resolves_a_project() -> None:
    ctx = ctx_with(FULL)
    await domain.command(
        ctx, "pause.set", {"paused": True, "scope": ["publish", "bogus"], "project_id": "p1"}
    )
    settings = ctx.doc["member_settings"]
    assert settings["paused"] is True
    assert settings["paused_scope"] == ["publish"]
    assert settings["paused_accounts"] == ["a1"]
    await domain.command(ctx, "pause.set", {"paused": False})
    assert ctx.doc["member_settings"]["paused"] is False


@pytest.mark.asyncio
async def test_profile_sync_adds_general_interests_only_after_confirmation() -> None:
    ctx = ctx_with(FULL)
    ctx.doc["projects"][0]["profile"] = {"general_interests": ["健身"], "confirmed_at": None}
    ctx.doc["accounts"][0]["interest_pool"] = {"core": ["通勤"], "general": ["咖啡"]}
    call = {"project_id": "p1", "version": 1, "confirmed": True}
    with pytest.raises(domain.PluginAppError, match="confirmation_required"):
        await domain.command(ctx, "profile.sync_personas", {**call, "confirmed": False})
    with pytest.raises(domain.PluginAppError, match="profile_confirmation_required"):
        await domain.command(ctx, "profile.sync_personas", call)
    ctx.doc["projects"][0]["profile"]["confirmed_at"] = domain.now()
    await domain.command(ctx, "profile.sync_personas", call)
    account = ctx.doc["accounts"][0]
    assert account["interest_pool"] == {"core": ["通勤"], "general": ["咖啡", "健身"]}
    assert account["version"] == 2


def _persona(label: str, core: str) -> dict[str, Any]:
    return {
        "label": label,
        "positioning": "通勤穿搭记录",
        "persona": {
            "age": "27",
            "gender": "女",
            "region": "上海",
            "occupation": label,
            "life_status": "独居",
        },
        "persona_tags": {"vertical": ["通勤穿搭"], "general": ["咖啡", "探店"]},
        "interest_pool": {"core": [core], "extended": ["大衣"], "general": ["咖啡"]},
    }


@pytest.mark.asyncio
async def test_regenerating_one_candidate_leaves_the_others_untouched() -> None:
    ctx = ctx_with(FULL)
    ctx.doc["projects"][0]["profile"] = {"confirmed_at": domain.now()}
    ctx.doc["persona_candidates"] = [
        {**_persona("设计师", "胶囊衣橱"), "id": "c1", "project_id": "p1", "status": "draft"},
        {**_persona("产品经理", "小个子"), "id": "c2", "project_id": "p1", "status": "draft"},
    ]

    async def generate(_system: str, prompt: str, **_kwargs: Any) -> str:
        assert "产品经理" in prompt and "设计师" not in json.loads(prompt)["existing"][0]["label"]
        return json.dumps(_persona("HR", "通勤包"), ensure_ascii=False)

    ctx.generate_text = generate
    await domain.command(
        ctx,
        "persona.regenerate_one",
        {"project_id": "p1", "version": 1, "candidate_id": "c1"},
    )
    by_id = {c["id"]: c for c in ctx.doc["persona_candidates"]}
    assert by_id["c1"]["status"] == "stale" and by_id["c2"]["status"] == "draft"
    fresh = [c for c in ctx.doc["persona_candidates"] if c["id"] not in {"c1", "c2"}]
    assert [c["label"] for c in fresh] == ["HR"] and fresh[0]["status"] == "draft"


@pytest.mark.asyncio
async def test_enterprise_report_is_a_summary_and_is_sent_only_when_it_changes() -> None:
    ctx = ctx_with(FULL)
    sent: list[dict[str, Any]] = []

    async def enterprise(
        method: str, name: str, body: dict[str, Any] | None = None
    ) -> dict[str, Any]:
        if (method, name) == ("POST", "report"):
            assert body is not None
            sent.append(body)
        return {}

    ctx.has_enterprise = True
    ctx.enterprise = enterprise
    ctx.doc["authorizations"] = [
        {
            "id": "c1",
            "person": "小王",
            "role": "employee",
            "covers": ["portrait"],
            "account_ids": ["a1"],
            "valid_to": "2099-01-01",
            "status": "active",
            "proof_asset": "授权书.pdf",
        }
    ]
    await domain.tick(ctx)
    await domain.tick(ctx)
    assert len(sent) == 1
    body = sent[0]
    assert body["accounts"][0]["name"] == "A" and body["accounts"][0]["status"] == "ok"
    assert body["authorizations"] == [
        {
            "person": "小王",
            "role": "employee",
            "covers": ["portrait"],
            "accounts": ["A"],
            "valid_to": "2099-01-01",
            "status": "active",
            "has_proof": True,
            "materials": 0,
        }
    ]
    # Nothing that identifies the platform account or carries content leaves the desktop.
    text = json.dumps(body, ensure_ascii=False)
    assert "secret-account" not in text and "old content" not in text and "授权书.pdf" not in text
    ctx.doc["accounts"][0]["paused"] = True
    await domain.tick(ctx)
    assert len(sent) == 2 and sent[1]["accounts"][0]["status"] == "paused"


@pytest.mark.asyncio
async def test_takeover_plan_parts_are_written_only_on_request_and_never_raise_the_budget() -> None:
    ctx = ctx_with(FULL)
    account = ctx.doc["accounts"][0]
    account["interest_pool"] = {"core": ["通勤"], "extended": [], "general": []}
    plan = domain.studio.clean_ops_plan(
        {
            "interest_pool": {"core": ["大衣", "通勤"], "general": ["咖啡"], "x": ["y"]},
            "weekly_posts": 3,
            "min_interval_hours": 72,
            "tier": "low",
            "topics": ["通勤包怎么选"],
            "publish_now": True,
        }
    )
    assert "publish_now" not in plan and "x" not in plan["interest_pool"]
    ctx.doc["diagnoses"] = [{"id": "dg", "account_id": "a1", "status": "draft", "ops_plan": plan}]
    call = {"id": "dg", "confirmed": True}
    with pytest.raises(domain.PluginAppError, match="confirmation_required"):
        await domain.command(ctx, "takeover.apply_plan", {"id": "dg", "part": "pool"})
    await domain.command(ctx, "takeover.apply_plan", {**call, "part": "pool"})
    assert ctx.doc["accounts"][0]["interest_pool"]["core"] == ["通勤", "大衣"]
    await domain.command(ctx, "takeover.apply_plan", {**call, "part": "pace"})
    assert ctx.doc["accounts"][0]["pace"] == {"weekly_max_posts": 3, "min_interval_hours": 72}
    await domain.command(ctx, "takeover.apply_plan", {**call, "part": "tier"})
    browse = ctx.doc["accounts"][0]["operation_settings"]["browse_defaults"]
    assert browse["daily_target_posts"] == 30 and browse["daily_segments"] == 1
    # "high" would raise the budget above what the tier just set, so it is refused.
    ctx.doc["diagnoses"][0]["ops_plan"]["tier"] = "high"
    with pytest.raises(domain.PluginAppError, match="tier_would_raise"):
        await domain.command(ctx, "takeover.apply_plan", {**call, "part": "tier"})
    await domain.command(ctx, "takeover.apply_plan", {**call, "part": "topics"})
    assert [t["title"] for t in ctx.doc["content_tasks"]] == ["通勤包怎么选"]
    assert set(ctx.doc["diagnoses"][0]["applied"]) == {"pool", "pace", "tier", "topics"}


def test_an_account_pace_can_only_tighten_the_schedule() -> None:
    ctx = ctx_with(FULL)
    base = datetime(2026, 11, 2, 12, tzinfo=UTC)
    doc = {
        "member_settings": {"min_interval_hours": 48},
        "accounts": [{"id": "a1", "pace": {"min_interval_hours": 72, "weekly_max_posts": 9}}],
        "drafts": [
            {
                "id": "d0",
                "account_id": "a1",
                "review_status": "scheduled",
                "scheduled_at": base.isoformat(),
            }
        ],
    }
    draft = {"id": "d1", "account_id": "a1", "nature": "life"}
    assert "min_interval" in workspace.check_pace(ctx, doc, draft, base + timedelta(hours=60))
    assert "min_interval" not in workspace.check_pace(ctx, doc, draft, base + timedelta(hours=73))
    # The enterprise weekly cap of 4 still wins over the account's looser 9.
    assert workspace.effective(ctx, doc)["weekly_max_posts"] == 4


@pytest.mark.asyncio
async def test_bio_segment_rewrite_is_a_suggestion_that_leaves_the_draft_alone() -> None:
    ctx = ctx_with(FULL)
    before = json.dumps(ctx.doc["accounts"], sort_keys=True)

    async def generate(system: str, _prompt: str, **_kwargs: Any) -> str:
        assert "不写联系方式" in system
        return "“155 的通勤穿搭记录｜加微信”\n"

    ctx.generate_text = generate
    await domain.command(
        ctx, "profile.rewrite_bio", {"account_id": "a1", "part": 1, "bio": "白羊｜旧｜兴趣"}
    )
    suggestion = ctx.doc["bio_suggestion"]
    assert suggestion["part"] == 1 and "｜" not in suggestion["text"]
    assert json.dumps(ctx.doc["accounts"], sort_keys=True) == before
    with pytest.raises(domain.PluginAppError, match="invalid_input"):
        await domain.command(ctx, "profile.rewrite_bio", {"account_id": "a1", "part": 5})


@pytest.mark.asyncio
async def test_replacing_a_core_keyword_keeps_the_old_one_in_the_extended_pool() -> None:
    ctx = ctx_with(FULL)
    ctx.doc["accounts"][0]["interest_pool"] = {
        "core": ["通勤包", "大衣"],
        "extended": ["托特包通勤"],
        "general": [],
    }
    call = {"account_id": "a1", "from": "通勤包", "to": "托特包通勤"}
    await domain.command(ctx, "pool.replace_keyword", call)
    pool = ctx.doc["accounts"][0]["interest_pool"]
    assert pool["core"] == ["托特包通勤", "大衣"] and pool["extended"] == ["通勤包"]
    with pytest.raises(domain.PluginAppError, match="keyword_not_in_pool"):
        await domain.command(ctx, "pool.replace_keyword", call)


@pytest.mark.asyncio
async def test_reschedule_failed_only_moves_failed_unpublished_drafts() -> None:
    ctx = ctx_with(FULL)
    d1 = ctx.doc["drafts"][0]
    d1.update(review_status="scheduled", scheduled_at="2026-12-20T12:00:00+00:00")
    ctx.doc["drafts"].append(
        {**d1, "id": "d2", "title": "失败待重排", "scheduled_at": "2026-12-19T12:00:00+00:00"}
    )
    ctx.doc["drafts"].append(
        {**d1, "id": "d3", "title": "已发布不动", "review_status": "published"}
    )
    ctx.doc["runs"] = [
        {"id": "r-fail", "kind": "publish", "draft_id": "d2", "status": "unknown"},
    ]
    await domain.command(ctx, "plan.reschedule", {"failed": True})
    assert ctx.doc["drafts"][0]["scheduled_at"] == "2026-12-20T12:00:00+00:00"
    assert ctx.doc["drafts"][1]["scheduled_at"] != "2026-12-19T12:00:00+00:00"
    assert ctx.doc["drafts"][2]["review_status"] == "published"


@pytest.mark.asyncio
async def test_phase3_reference_images_image_prompt_reconstruct_and_loops() -> None:
    ctx = ctx_with(FULL)
    today = datetime.now(UTC).date()
    await domain.command(
        ctx,
        "consent.save",
        {
            "person": "小王",
            "covers": ["portrait"],
            "account_ids": ["a1"],
            "valid_from": today.isoformat(),
            "valid_to": (today + timedelta(days=5)).isoformat(),
            "proof_asset": "consent.pdf",
        },
    )
    await domain.command(
        ctx,
        "persona_file.image",
        {
            "account_id": "a1",
            "action": "upload",
            "group": "portrait",
            "label": "正面",
            "image": _image(),
        },
    )
    portrait_id = ctx.doc["accounts"][0]["character_images"][0]["id"]
    refs = domain.studio.resolve_reference_images(ctx, ctx.doc, ctx.doc["accounts"][0])
    assert refs == [ctx.doc["accounts"][0]["character_images"][0]["asset_id"]]

    img_calls: list[dict[str, Any]] = []

    async def gen_img(_prompt: str, **kwargs: Any) -> list[dict[str, Any]]:
        img_calls.append(kwargs)
        return [_image()]

    async def gen_txt(_system: str, _prompt: str, **_kwargs: Any) -> str:
        return json.dumps(
            {
                "cover_prompt": "自然光桌面平铺笔记封面",
                "slide_prompts": ["细节对比图"],
                "style_notes": "暖色调低饱和",
                "aspect_ratio": "3:4",
            },
            ensure_ascii=False,
        )

    ctx.generate_image = gen_img
    ctx.generate_text = gen_txt
    await domain.command(ctx, "content.image_prompt", {"draft_id": ctx.doc["drafts"][0]["id"]})
    assert ctx.doc["image_prompt_suggestion"]["cover_prompt"] == "自然光桌面平铺笔记封面"

    await domain.command(
        ctx,
        "image.generate",
        {
            "draft_id": ctx.doc["drafts"][0]["id"],
            "version": ctx.doc["drafts"][0]["version"],
            "prompt": "换个角度",
            "use_persona_reference": True,
        },
    )
    assert len(img_calls[-1]["reference_images"]) == 1

    await domain.command(
        ctx,
        "material.save",
        {
            "id": "mat-src",
            "kind": "experience",
            "owner": "account",
            "account_ids": ["a1"],
            "title": "旧笔记",
            "text": "原口述",
        },
    )
    await domain.command(
        ctx,
        "material.reconstruct",
        {
            "account_id": "a1",
            "source_material_id": "mat-src",
            "text": "晨光下试背包",
            "with_persona": True,
            "count": 1,
        },
    )
    assert any(m.get("source_material_id") == "mat-src" for m in ctx.doc["materials"])
    src_mat = next(m for m in ctx.doc["materials"] if m["id"] == "mat-src")
    assert len(src_mat["images"]) == 1

    await domain.command(
        ctx, "coldstart.observe", {"account_id": "a1", "drift": "closer", "note": "更准"}
    )
    snap = await domain.snapshot(ctx)
    assert snap["coldstart_observations_by_account"]["a1"]["drift"] == "closer"
    suggestion_ids = {s["id"] for s in snap["plan_suggestions"]}
    assert any(sid.startswith("suggest:consent_expiring:") for sid in suggestion_ids)
    assert any(sid.startswith("suggest:material:") for sid in suggestion_ids)

    ctx.doc["projects"][0]["profile"] = {
        "confirmed_at": domain.now(),
        "vertical_interests": ["通勤背包"],
        "general_interests": ["探店"],
    }
    ctx.doc["accounts"][0]["interest_pool"] = {"core": ["旧词"], "extended": [], "general": []}
    await domain.command(
        ctx,
        "profile.sync_personas",
        {"project_id": "p1", "version": ctx.doc["projects"][0]["version"], "confirmed": True},
    )
    assert "通勤背包" in ctx.doc["accounts"][0]["interest_pool"]["core"]

    ctx.doc["accounts"][0]["character_images"][0]["status"] = "frozen"
    with pytest.raises(domain.PluginAppError, match="portrait_authorization_required"):
        domain.studio.resolve_reference_images(ctx, ctx.doc, ctx.doc["accounts"][0], [portrait_id])
