"""Chat tools for 小红薯运营. Each one prepares something through the same commands as the
workbench and returns a card; anything that publishes, sends, or changes an account stays behind
a button the person presses on that card or in the workbench.
"""

import json
from typing import Any
from uuid import uuid4

from octop_harness.plugins import PluginContext

from octop.infra.plugin_apps.contracts import PluginAppError, current_context

ALL = ["xhs.content", "xhs.ops", "xhs.publish", "xhs.comment", "xhs.takeover", "xhs.analytics"]
HUMAN = (
    "发布、评论、回复咨询和资料变更都要用户在卡片或工作台里确认，不要替用户确认，也不要重复调用。"
)


def _card(kind: str, text: str, **data: Any) -> str:
    return json.dumps(
        {
            "octop_ui": {"renderer": "xhs_card", "version": 1},
            "data": {"kind": kind, "url": "/apps/xhs-ops", **data},
            "text": f"{text} {HUMAN}",
        },
        ensure_ascii=False,
    )


def _say(text: str) -> str:
    return json.dumps({"text": text}, ensure_ascii=False)


def _pick(rows: list[dict[str, Any]], name: str, what: str) -> dict[str, Any] | str:
    """Find one row by name. An unclear name comes back as a question for the person, never a guess."""
    wanted = name.strip()
    exact = [r for r in rows if str(r.get("name") or "") == wanted]
    close = exact or [r for r in rows if wanted and wanted in str(r.get("name") or "")]
    if not wanted and len(rows) == 1:
        close = rows
    if len(close) == 1:
        return close[0]
    names = "、".join(str(r.get("name") or r["id"]) for r in rows) or "（还没有）"
    return f"没有找到唯一的{what}“{wanted}”。现有{what}：{names}。请向用户确认是哪一个。"


async def _run(name: str, payload: dict[str, Any]) -> tuple[Any, Any, str]:
    """Run one workbench command; a refusal comes back as text the agent can relay."""
    ctx = current_context.get()
    domain = ctx.host.module(ctx.plugin_id)
    try:
        await domain.command(ctx, name, payload)
    except PluginAppError as exc:
        return ctx, domain, str(exc.args[0] if exc.args else "failed")
    return ctx, domain, ""


def _refused(reason: str) -> str:
    if reason == "phone_model_not_ready":
        return _say("手机视觉模型未就绪。请在设置的手机模型页确认模型已下发，并检查手机连接。")
    return _say(f"工作台拒绝了这次操作（{reason}）。请把原因告诉用户，不要换一种方式重试。")


def _scope(doc: dict[str, Any], project: str, account: str) -> tuple[str, str] | str:
    """Resolve exact names only. A scoped request must never become a global operation."""
    project_id = ""
    if project.strip():
        projects = [p for p in doc.get("projects", []) if p.get("name") == project.strip()]
        if len(projects) != 1:
            return "未找到唯一可用的项目，请核对项目全名和工作台权限。"
        project_id = projects[0]["id"]
    if account.strip():
        accounts = [
            a
            for a in doc.get("accounts", [])
            if a.get("name") == account.strip()
            and (not project_id or a.get("project_id") == project_id)
        ]
        if len(accounts) != 1:
            return "未找到唯一可用的账号，请核对项目、账号全名和工作台权限。"
        return accounts[0].get("project_id", ""), accounts[0]["id"]
    return project_id, ""


async def _content_scope(ctx: Any, project: str, account: str) -> tuple[str, str] | str:
    await ctx.require("xhs.content")
    doc = await ctx.read()
    if not project.strip() and not account.strip() and len(doc.get("projects", [])) > 1:
        return "工作台有多个项目。请先指定项目或账号全名。"
    if account.strip() and not set(ctx.license.features).intersection(
        ctx.host.definition(ctx.plugin_id)["app"]["read_scopes"]["accounts"]
    ):
        return "当前授权无法按账号选择，请指定项目或在工作台确认范围。"
    if not project.strip() and not account.strip() and len(doc.get("projects", [])) == 1:
        return doc["projects"][0]["id"], ""
    return _scope(doc, project, account)


async def xhs_operations_brief(project: str = "", account: str = "") -> str:
    """Summarize existing records only. No generation, phone call, command or raw customer data."""
    ctx = current_context.get()
    await ctx.require_any(ALL)
    features = set(ctx.license.features)
    doc = await ctx.read()
    scopes = ctx.host.definition(ctx.plugin_id, require_enabled=True)["app"]["read_scopes"]
    visible = {k: doc.get(k, []) for k, allowed in scopes.items() if features.intersection(allowed)}
    chosen = _scope(visible, project, account)
    if isinstance(chosen, str):
        return _say(chosen)
    pid, aid = chosen
    accounts = [
        a
        for a in visible.get("accounts", [])
        if (not pid or a.get("project_id") == pid) and (not aid or a["id"] == aid)
    ]
    ids = {a["id"] for a in accounts}

    def selected(key: str) -> list[dict[str, Any]]:
        return [
            item
            for item in visible.get(key, [])
            if (not pid or not item.get("project_id") or item["project_id"] == pid)
            and (
                not (pid or aid)
                or item.get("account_id") in ids
                or (
                    not aid
                    and item.get("project_id") == pid
                    and ("accounts" not in visible or not item.get("account_id"))
                )
            )
        ]

    lines: list[dict[str, str]] = []

    def add(feature: str, label: str, value: str) -> None:
        lines.append({"feature": feature, "label": label, "value": value})

    if "xhs.ops" in features:
        paused = sum(bool(a.get("paused")) for a in accounts)
        unbound = sum(not a.get("device_id") for a in accounts)
        add("xhs.ops", "账号", f"{len(accounts)} 个，暂停 {paused}，未绑设备 {unbound}")
    if "xhs.takeover" in features:
        pending = sum(a.get("status") == "pending_confirmation" for a in selected("audits"))
        add("xhs.takeover", "老号接管", f"{pending} 份盘点基线待确认")
    if "xhs.content" in features:
        planned = sum(t.get("status") == "to_make" for t in selected("content_tasks"))
        review = sum(
            (d.get("review_status") or "pending_review") == "pending_review"
            for d in selected("drafts")
        )
        add("xhs.content", "内容", f"待出稿 {planned}，待审核 {review}")
    if "xhs.publish" in features:
        scheduled = sum(d.get("review_status") == "scheduled" for d in selected("drafts"))
        runs = [r for r in selected("runs") if r.get("kind") == "publish"]
        verify = sum(r.get("status") == "awaiting_verification" for r in runs)
        unknown = sum(r.get("status") == "unknown" for r in runs)
        platform = sum(r.get("status") == "platform_reviewing" for r in runs)
        rejected = sum(r.get("status") == "platform_rejected" for r in runs)
        add(
            "xhs.publish",
            "发布",
            f"已排期 {scheduled}，平台审核中 {platform}，平台未通过 {rejected}，待核验 {verify}，结果未知 {unknown}",
        )
    if "xhs.comment" in features:
        replies = [r for r in selected("reply_items") if r.get("status") == "new"]
        negative = sum(r.get("kind") == "negative" for r in replies)
        leads = sum(item.get("status") == "new" for item in selected("leads"))
        add(
            "xhs.comment", "笔记维护", f"待处理 {len(replies)}，其中负面 {negative}，新线索 {leads}"
        )
    if "xhs.analytics" in features:
        performance = ctx.host.module(ctx.plugin_id).performance
        readings = selected("post_stats")
        for checkpoint, title in (("24h", "24 小时"), ("3d", "3 天"), ("7d", "7 天")):
            # One reading per publication and checkpoint. Never count missing metrics as zero.
            latest = {
                r["publish_run_id"]: r
                for r in readings
                if r.get("checkpoint") == checkpoint and r.get("publish_run_id")
            }
            rates = [
                rate
                for r in latest.values()
                if r.get("status") == "read"
                and (rate := performance.rate(r.get("stats") or {})) is not None
            ]
            mean = f"{sum(rates) / len(rates):.1f}%" if rates else "未知"
            add("xhs.analytics", title, f"篇均互动率 {mean}，有效样本 {len(rates)}/{len(latest)}")
    scope = "指定账号" if aid else "指定项目" if pid else "当前成员全部可见记录"
    summary = "。".join(line["label"] + " " + line["value"] for line in lines)
    return _card(
        "brief",
        f"小红书运营简报（{scope}），仅统计已保存记录。{summary}。未触发手机任务。",
        scope=scope,
        lines=lines,
    )


async def xhs_workbench() -> str:
    ctx = current_context.get()
    await ctx.require_any(ALL)
    return json.dumps(
        {
            "octop_ui": {"renderer": "xhs_workbench", "version": 1},
            "data": {"url": "/apps/xhs-ops"},
            "text": "小红薯运营工作台：/apps/xhs-ops。发布、养号评论和资料变更需由用户在工作台确认；闲聊类回复仅在企业和成员都开启时自动发送，并在事后通知。",
        },
        ensure_ascii=False,
    )


async def xhs_generate_profile(project: str = "") -> str:
    ctx = current_context.get()
    await ctx.require("xhs.ops")
    doc = await ctx.read()
    found = _pick(doc.get("projects", []), project, "项目")
    if isinstance(found, str):
        return _say(found)
    _, _, refused = await _run(
        "profile.generate", {"project_id": found["id"], "version": found["version"]}
    )
    if refused:
        return _refused(refused)
    return _card(
        "profile",
        f"已为「{found['name']}」生成目标画像草稿，等待用户确认。",
        project_id=found["id"],
    )


async def xhs_generate_personas(project: str = "", count: int | None = None) -> str:
    ctx = current_context.get()
    await ctx.require("xhs.ops")
    doc = await ctx.read()
    found = _pick(doc.get("projects", []), project, "项目")
    if isinstance(found, str):
        return _say(found)
    payload: dict[str, Any] = {"project_id": found["id"], "version": found["version"]}
    if count is not None:
        payload["count"] = int(count)
    _, _, refused = await _run("persona.generate", payload)
    if refused:
        return _refused(refused)
    effective_count = int(count) if count is not None else int(found.get("persona_count") or 10)
    return _card(
        "personas",
        f"已为「{found['name']}」生成 {effective_count} 个候选人设，等待用户逐个采用。",
        project_id=found["id"],
    )


async def xhs_prepare_content(
    instruction: str = "", count: int = 0, project: str = "", account: str = ""
) -> str:
    ctx = current_context.get()
    scope = await _content_scope(ctx, project, account)
    if isinstance(scope, str):
        return _say(scope)
    pid, aid = scope
    if count < 0:
        return _say("请指定正整数篇数，或留空使用项目设置。")
    ctx, domain, refused = await _run(
        "plan.generate",
        {
            "instruction": instruction,
            "project_id": pid,
            "account_id": aid,
            **({"count": int(count)} if count else {}),
        },
    )
    if refused:
        return _refused(refused)
    doc = await ctx.read()
    batch = ctx.generated_plan_id
    tasks = [
        t
        for t in doc.get("content_tasks", [])
        if batch
        and t.get("batch_id") == batch
        and (not pid or t.get("project_id") == pid)
        and (not aid or t.get("account_id") == aid)
    ]
    if not tasks:
        return _say("内容计划已更新，请到工作台核对本次任务。未继续生成草稿。")
    drafted = 0
    # Draft the first few so there is something to review; the rest wait in 内容计划.
    for task in tasks[:3]:
        try:
            await ctx.require("xhs.content")
            await domain.command(ctx, "task.generate", {"id": task["id"]})
            drafted += 1
        except PluginAppError:
            break
    return _card(
        "content" if instruction.strip() else "week",
        f"已准备 {len(tasks)} 个内容任务，其中 {drafted} 篇已出草稿，等待用户逐篇审核。",
        batch_id=batch,
    )


async def xhs_organize_material(text: str, project: str = "", account: str = "") -> str:
    ctx = current_context.get()
    scope = await _content_scope(ctx, project, account)
    if isinstance(scope, str):
        return _say(scope)
    pid, aid = scope
    material_id = uuid4().hex
    _, _, refused = await _run(
        "material.save",
        {
            "id": material_id,
            "project_id": pid,
            "kind": "experience",
            "text": text,
            "owner": "account" if aid else "public",
            "account_ids": [aid] if aid else [],
            "origin": "spoken",
        },
    )
    if refused:
        return _refused(refused)
    # Link the exact record we created, even if another team added a material concurrently.
    _, _, refused = await _run("material.organize", {"id": material_id})
    return _card(
        "material",
        "素材已保存，自动整理未完成，请在素材库核对归属和使用边界。"
        if refused
        else "素材已保存并整理，归属和使用边界等待用户确认。",
        material_id=material_id,
    )


async def xhs_check_comments(account: str = "") -> str:
    ctx = current_context.get()
    await ctx.require("xhs.comment")
    domain = ctx.host.module(ctx.plugin_id)
    doc = await ctx.read()
    scope = _scope(doc, "", account)
    if isinstance(scope, str):
        return _say(scope)
    started = 0
    for target in doc.get("accounts", []):
        if not target.get("device_id") or (scope[1] and target["id"] != scope[1]):
            continue
        try:
            await domain.command(ctx, "inbox.collect", {"account_id": target["id"]})
            started += 1
        except PluginAppError:
            continue
    return _card(
        "replies",
        f"已安排 {started} 个账号只读读取新评论。闲聊类按规则处理，咨询和意向的回复等待用户审核，负面评价不起草。",
    )


async def xhs_account_alerts(account: str = "") -> str:
    ctx = current_context.get()
    await ctx.require_any(["xhs.ops", "xhs.takeover"])
    doc = await ctx.read()
    paused = [a for a in doc.get("accounts", []) if a.get("paused")]
    if account.strip() or len(paused) == 1:
        found = _pick(paused, account, "已暂停账号")
        if isinstance(found, str):
            return _say(found)
        return _card(
            "alerts",
            f"「{found['name']}」已暂停，养号和发布都停下了。需要用户本人在手机上处理（例如重新登录），"
            "再在卡片上只读核对小红薯号、确认后才恢复。不要替用户重试登录，也不要换手机或换账号继续。",
            account_id=found["id"],
        )
    return _card(
        "alerts", "这是当前需要用户处理的账号异常。异常账号的自动任务已停下，恢复由用户决定。"
    )


async def xhs_audit_account(account: str = "") -> str:
    ctx = current_context.get()
    await ctx.require("xhs.takeover")
    doc = await ctx.read()
    found = _pick(
        [a for a in doc.get("accounts", []) if a.get("entry_mode") == "existing"],
        account,
        "已有账号",
    )
    if isinstance(found, str):
        return _say(found)
    if not found.get("authorized_at"):
        return _say(
            f"「{found['name']}」还没有授权接管。授权要用户本人在工作台“老号接管”里完成，授权后再来盘点。"
        )
    audits = [a for a in doc.get("audits", []) if a.get("account_id") == found["id"]]
    open_runs = [
        r
        for r in doc.get("runs", [])
        if r.get("account_id") == found["id"]
        and r.get("kind") == "audit"
        and r.get("status") in {"queued", "preparing", "running", "waiting"}
    ]
    pending = [a for a in audits if a.get("status") == "pending_confirmation"]
    if not open_runs and not pending:
        _, _, refused = await _run(
            "run.start",
            {
                "kind": "audit",
                "account_id": found["id"],
                "idempotency_key": f"chat-audit-{uuid4().hex}",
                "confirmed": True,
            },
        )
        if refused:
            return _refused(refused)
    return _card(
        "audit",
        f"已安排手机只读盘点「{found['name']}」的公开资料、可见作品和页面指标，不改动账号。"
        "盘点完成后由用户核对并确认基线，之后才能生成诊断。",
        account_id=found["id"],
    )


async def xhs_diagnose_account(account: str = "") -> str:
    ctx = current_context.get()
    await ctx.require("xhs.takeover")
    doc = await ctx.read()
    found = _pick(
        [a for a in doc.get("accounts", []) if a.get("entry_mode") == "existing"],
        account,
        "已有账号",
    )
    if isinstance(found, str):
        return _say(found)
    audits = [
        a
        for a in doc.get("audits", [])
        if a.get("account_id") == found["id"] and a.get("status") == "confirmed"
    ]
    if not audits:
        return _card(
            "audit",
            f"「{found['name']}」还没有确认过的审计基线。先完成只读盘点并由用户确认基线，再生成诊断。",
            account_id=found["id"],
        )
    _, _, refused = await _run(
        "diagnosis.generate", {"account_id": found["id"], "audit_id": audits[-1]["id"]}
    )
    if refused:
        return _refused(refused)
    return _card(
        "diagnosis",
        f"已为「{found['name']}」生成诊断，提案等待用户逐项决定。",
        account_id=found["id"],
    )


async def xhs_daily_plan(account: str = "") -> str:
    ctx = current_context.get()
    await ctx.require("xhs.ops")
    domain = ctx.host.module(ctx.plugin_id)
    doc = await ctx.read()
    found = _pick(
        [a for a in doc.get("accounts", []) if a.get("device_id")], account, "已绑定手机的账号"
    )
    if isinstance(found, str):
        return _say(found)
    today = domain.daily.today(ctx)
    day = next(
        (
            d
            for d in reversed(doc.get("operation_days", []))
            if d["account_id"] == found["id"] and d["date"] == today
        ),
        None,
    )
    if day is None or day["status"] == "planned":
        saved = found.get("operation_settings") or {}
        _, _, refused = await _run(
            "ops.save",
            {
                "account_id": found["id"],
                "account_version": found["version"],
                "date": today,
                "browse_defaults": saved.get("browse_defaults") or {},
                "interaction": saved.get("interaction") or {},
                **({"id": day["id"], "version": day["version"]} if day else {}),
            },
        )
        if refused:
            return _refused(refused)
        day = next(
            d
            for d in reversed((await ctx.read()).get("operation_days", []))
            if d["account_id"] == found["id"] and d["date"] == today
        )
        _, _, refused = await _run("ops.precheck", {"id": day["id"], "version": day["version"]})
        if refused:
            return _refused(refused)
    return _card(
        "daily",
        f"「{found['name']}」今天的养号计划已生成并预检，等待用户在卡片上确认启动；确认五分钟内有效。",
        day_id=day["id"],
    )


async def xhs_precheck_batch(batch: str = "") -> str:
    ctx = current_context.get()
    await ctx.require("xhs.publish")
    doc = await ctx.read()
    found = _pick(
        [b for b in doc.get("batches", []) if b.get("status") in {"draft", "prechecked"}],
        batch,
        "待发布批次",
    )
    if isinstance(found, str):
        return _say(found)
    _, _, refused = await _run("batch.precheck", {"id": found["id"], "version": found["version"]})
    if refused:
        return _refused(refused)
    return _card(
        "batch",
        f"批次「{found['name']}」已预检，等待用户在卡片上确认启动；确认五分钟内有效。",
        batch_id=found["id"],
    )


async def xhs_comment_candidates(account: str = "") -> str:
    ctx = current_context.get()
    await ctx.require("xhs.comment")
    domain = ctx.host.module(ctx.plugin_id)
    doc = await ctx.read()
    scope = _scope(doc, "", account)
    if isinstance(scope, str):
        return _say(scope)
    sources = [
        source
        for source in domain.comments.sources(domain, doc)
        if not scope[1] or source["account_id"] == scope[1]
    ]
    if not sources:
        return _say("最近完成的浏览里没有值得评论的笔记。评论只从已完成浏览的回执里生成。")
    run_id = sources[-1]["run_id"]
    posts = [
        {"chunk_index": s["chunk_index"], "post_index": s["post_index"]}
        for s in sources
        if s["run_id"] == run_id
    ][:3]
    _, _, refused = await _run("comment.generate", {"run_id": run_id, "posts": posts})
    if refused:
        return _refused(refused)
    return _card("comments", "已生成候选评论，等待用户审核；发送前还要在工作台预检并确认。")


def setup(ctx: PluginContext) -> None:
    ctx.tool(
        "xhs_operations_brief",
        xhs_operations_brief,
        description="小红书运营简报。只读汇总工作台已保存的账号异常、内容与排期、评论线索和分阶段回读表现，不触发模型、手机或发布。project、account 为可选全名，留空汇总当前成员可见范围。仅需查看情况时优先使用。",
    )
    ctx.tool(
        "xhs_workbench",
        xhs_workbench,
        description="打开小红薯运营工作台，并在对话里显示待审核内容、已自动回复和账号异常。不要直接派发或重复发布；由工作台记录审核和真实手机回执。",
    )
    ctx.tool(
        "xhs_generate_profile",
        xhs_generate_profile,
        description="小红薯 · 生成目标画像。按项目的客户资料生成目标受众画像草稿，并显示确认卡片。project 为项目名称。画像由用户确认，不要替用户确认。",
    )
    ctx.tool(
        "xhs_generate_personas",
        xhs_generate_personas,
        description="小红薯 · 生成候选人设。按已确认的目标画像生成 count 个候选账号人设，并显示卡片。是否采用由用户逐个决定。",
    )
    ctx.tool(
        "xhs_prepare_content",
        xhs_prepare_content,
        description="小红薯 · 生成内容任务 / 准备本周内容。instruction 为用户的推广要求（留空表示按人设、近期发布和素材主动准备本周内容），count 为篇数，project、account 用项目和账号全名限定范围。确认生成范围后才调用。只准备任务和草稿，审核、排期和发布由用户确认。",
    )
    ctx.tool(
        "xhs_organize_material",
        xhs_organize_material,
        description="小红薯 · 整理素材。用户明确要求入库时保存素材。用 project、account 全名限定项目与归属，整理后待人确认。真实经历只能用于本人账号。",
    )
    ctx.tool(
        "xhs_check_comments",
        xhs_check_comments,
        description="小红薯 · 检查新评论。account 为账号全名，留空会安排所有已绑定账号采集评论，可能触发已配置的闲聊自动回复。仅在用户明确要求采集且范围已确认后调用。不要代替用户通过回复。",
    )
    ctx.tool(
        "xhs_account_alerts",
        xhs_account_alerts,
        description="小红薯 · 账号异常。显示需要用户处理的账号异常（登录失效、受限等）。account 为已暂停账号名称时显示该账号的异常与重新核对身份卡片。不要尝试恢复或绕过，恢复由用户在卡片上核对后确认。",
    )
    ctx.tool(
        "xhs_audit_account",
        xhs_audit_account,
        description="小红薯 · 只读盘点账号。为已授权接管的已有账号安排一次只读盘点（公开资料、可见作品、页面指标），并显示盘点卡片。确认基线和生成后的方案由用户决定。",
    )
    ctx.tool(
        "xhs_diagnose_account",
        xhs_diagnose_account,
        description="小红薯 · 生成诊断。基于已确认的审计基线为已有账号生成诊断和资料变更提案，并显示卡片。提案由用户逐项决定。",
    )
    ctx.tool(
        "xhs_daily_plan",
        xhs_daily_plan,
        description="小红薯 · 生成今日计划并预检。为一个已绑定手机的账号生成今天的养号计划并预检，显示确认卡片。是否启动由用户在卡片上确认。",
    )
    ctx.tool(
        "xhs_precheck_batch",
        xhs_precheck_batch,
        description="小红薯 · 预检发布批次。预检一个待发布批次并显示确认卡片。是否发布由用户在卡片上确认，不要替用户确认。",
    )
    ctx.tool(
        "xhs_comment_candidates",
        xhs_comment_candidates,
        description="小红薯 · 从已完成浏览生成候选评论。可传 account 账号全名限制来源。只为已完成浏览里值得评论的笔记生成候选，显示审核卡片；审核和发送由用户决定。",
    )
