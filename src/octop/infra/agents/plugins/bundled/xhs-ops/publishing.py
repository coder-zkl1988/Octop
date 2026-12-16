"""Separate submitting a note from the platform's decision about that note."""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from typing import Any

from octop.infra.plugin_apps.contracts import PluginAppError

PENDING = "platform_reviewing"
REJECTED = "platform_rejected"
AWAITING = "awaiting_verification"
LOCKED = {PENDING, AWAITING}
# A review check is read-only. Bound background checks even if moderation takes days.
CHECK_DELAYS = (5, 15, 60)
REVIEW_INSTRUCTION = (
    "在本人作品页核对笔记，进入该作品的「数据分析」查看平台审核状态，保留状态页截图。"
    "在 platform_status 中只填该页实际显示的结果：笔记状态正常为 approved，笔记审核中为 reviewing，"
    "审核未通过或仅自己可见为 rejected，未显示或无法判断为 unknown。"
    "作者页面的公开可见设置、观看数、作品编号和分享链接都不能单独证明审核通过。"
    "只填写实际读到的完整作品编号或分享链接，缺失的字段留空，不能用省略号或占位符。"
)
CHECK_INSTRUCTION = (
    "只读复核已提交的作品，加载 creator 技能。禁止发布、编辑、删除、点赞、收藏、评论或私信。"
    "按任务数据 note_title 和原作品编号或链接核对，找不到、重名或不匹配就停止。"
    + REVIEW_INSTRUCTION
    + "匹配时返回 target_matches=true，带回核对过的 post_id 或 post_url，禁止仅根据任务数据猜测。"
)


def normalize_receipt(proof: dict[str, Any]) -> dict[str, Any]:
    """A copied placeholder is not a note reference, even with a positive phone verdict."""
    action = str(proof.get("status", "")).strip().lower()
    if proof.get("target_matches", True) is not True or (
        "status" in proof
        and action not in {"completed", "success"}
        and _decision(action) == "unknown"
    ):
        return {}
    result = dict(proof)
    for key in ("post_id", "post_url"):
        raw = result.pop(key, None)
        if not isinstance(raw, str):
            continue
        value = raw.strip()
        reference = value
        if key == "post_url":
            link = re.fullmatch(
                r"https?://(?:(?:[a-z0-9-]+\.)*xiaohongshu\.com/(?:explore|discovery/item)|"
                r"(xhslink\.com)(?:/[a-z0-9_-]+)?)/([a-z0-9_-]+)/?(?:[?#]\S*)?",
                value,
                re.IGNORECASE,
            )
            if not link:
                continue
            reference = link[2]
            if not link[1] and result.get("post_id", reference) != reference:
                return {}
        if (
            re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_-]*", reference)
            and reference.strip("0")
            and reference.lower() not in {"unknown", "null", "undefined", "none", "post_id"}
        ):
            result[key] = value
    return result


def _decision(value: Any) -> str:
    raw = str(value).strip().lower()
    if raw in {
        "rejected",
        "denied",
        "restricted",
        "审核未通过",
        "笔记审核未通过",
        "仅自己可见",
    }:
        return "rejected"
    if raw in {
        "pending",
        "reviewing",
        "under_review",
        "pending_review",
        "审核中",
        "笔记审核中",
    }:
        return "reviewing"
    if raw in {"approved", "normal", "笔记状态正常", "审核通过"}:
        return "approved"
    return "unknown"


def platform_status(proof: dict[str, Any]) -> str:
    """Conflicting decisions cannot establish an approval or rejection."""
    decisions = {
        _decision(proof[key]) for key in ("platform_status", "review_status") if key in proof
    }
    action = str(proof.get("status", "")).strip().lower()
    if action not in {"completed", "success"}:
        if _decision(action) == "approved":
            return "unknown"
        if "status" in proof or "approved" in decisions:
            decisions.add(_decision(action))
    return decisions.pop() if len(decisions) == 1 else "unknown"


def matches_check(payload: dict[str, Any], proof: dict[str, Any]) -> bool:
    if proof.get("target_matches") is not True or platform_status(proof) == "unknown":
        return False
    # Prefer the stable platform ID. A short link may change when copied again.
    key = "post_id" if payload.get("post_id") else "post_url"
    return bool(payload.get(key)) and payload[key] == proof.get(key)


def _schedule_review(run: dict[str, Any], now: str) -> None:
    attempts = int(run.get("review_checks") or 0)
    if attempts >= len(CHECK_DELAYS):
        run.pop("next_review_at", None)
        run["review_manual_required"] = True
        return
    run["next_review_at"] = (
        datetime.fromisoformat(now) + timedelta(minutes=CHECK_DELAYS[attempts])
    ).isoformat()


def failed_check(state: dict[str, Any], check: dict[str, Any]) -> None:
    """A failed read has no uncertain public write and must not hold the device."""
    if check["kind"] != "publish_check":
        return
    check["status"] = "error"
    parent_id = check["payload"]["publish_run_id"]
    for run in state["runs"]:
        if run["id"] == parent_id and run.get("review_check_id") == check["id"]:
            if run["status"] == PENDING:
                run["updated_at"] = check["updated_at"]
                _schedule_review(run, check["updated_at"])
            return


def apply_review(
    ctx: Any, domain: Any, state: dict[str, Any], run: dict[str, Any], decision: str
) -> None:
    now = domain.now()
    run.setdefault("submitted_at", now)
    run.update(platform_status=decision, updated_at=now)
    # The receipt belongs to the original screenshot. Follow-up reads have their own evidence.
    run["evidence"].setdefault("platform_status", decision)
    run.pop("next_review_at", None)
    run.pop("review_manual_required", None)
    snapshot = run.get("draft_snapshot") or {}
    if decision == "reviewing":
        status = PENDING
        _schedule_review(run, now)
    elif decision == "rejected":
        status = REJECTED
    elif (
        decision == "approved"
        and domain.workspace.effective(ctx, state)["automation_level"] == "full"
        and not (snapshot.get("checks") or {}).get("high_risk")
        and not (run.get("payload") or {}).get("require_manual_verify")
    ):
        run.update(status="operator_verified", auto_verified=True, auto_verified_at=now)
        domain._mark_draft_published(state, run)
        return
    else:
        status = AWAITING
    run["status"] = status
    draft = domain._claimed_draft(state, run)
    if draft is None:
        return
    if draft.get("review_status") == status and draft.get("submitted_run_id") == run["id"]:
        return
    draft.update(
        review_status=status,
        submitted_run_id=run["id"],
        submitted_at=run["submitted_at"],
        platform_status=decision,
        scheduled_at=None,
        updated_at=now,
        version=int(draft.get("version") or 0) + 1,
    )
    run["review_draft_version"] = draft["version"]
    event = {PENDING: "平台审核中", REJECTED: "平台未通过", AWAITING: "待人工核验"}[status]
    draft.setdefault("review_log", []).append({"event": event, "at": now, "run_id": run["id"]})


def validate_check(
    domain: Any,
    state: dict[str, Any],
    payload: dict[str, Any],
    account: dict[str, Any],
    *,
    claimed: bool = False,
) -> dict[str, Any]:
    original = domain.find(state, "runs", payload["publish_run_id"])
    if (
        original["kind"] != "publish"
        or original["status"] != PENDING
        or original["account_id"] != account["id"]
        or original["account_snapshot"] != domain.account_identity(account)
        or original.get("review_checks", 0) != payload["previous_checks"] + int(claimed)
    ):
        domain.fail("publish_check_stale", 409)
    return original


async def recheck(ctx: Any, domain: Any, payload: dict[str, Any]) -> None:
    await ctx.require("xhs.publish")
    domain.confirmed(payload)
    doc = await ctx.read()
    run = domain.find(doc, "runs", str(payload["run_id"]))
    account = domain.find(doc, "accounts", run["account_id"])
    evidence = run.get("evidence") or {}
    request = {
        "publish_run_id": run["id"],
        "previous_checks": run.get("review_checks", 0),
        "post_id": evidence.get("post_id", ""),
        "post_url": evidence.get("post_url", ""),
        "note_title": (run.get("draft_snapshot") or {}).get("title", ""),
    }
    validate_check(domain, doc, request, account)
    if domain.workspace.member_pause_applies(doc, account, "publish_check"):
        domain.fail("member_paused", 409)
    if not request["note_title"] or not (request["post_id"] or request["post_url"]):
        domain.fail("publish_check_stale", 409)
    if account.get("device_hold") or account.get("safety_pause"):
        domain.fail("device_reconciliation_required", 409)
    await domain.workspace.start_run(
        ctx,
        domain,
        doc,
        account,
        "publish_check",
        request,
        key=f"publish_check:{run['id']}:{request['previous_checks']}",
    )


async def tick(ctx: Any, domain: Any) -> None:
    if "xhs.publish" not in getattr(ctx.license, "features", []) or domain.workspace.paused_reason(
        ctx
    ):
        return
    doc = await ctx.read()
    if domain.workspace.effective(ctx, doc)["automation_level"] != "full":
        return
    for run in doc.get("runs", []):
        if (
            run.get("status") != PENDING
            or run.get("review_checks", 0) >= len(CHECK_DELAYS)
            or not run.get("next_review_at")
            or datetime.fromisoformat(run["next_review_at"]) > datetime.now(UTC)
        ):
            continue
        if domain.workspace.device_rest_reason(
            ctx, doc, run["device_id"], "publish_check", account_id=run["account_id"]
        ):
            continue
        try:
            await recheck(ctx, domain, {"run_id": run["id"], "confirmed": True})
        except PluginAppError:
            continue
        return
