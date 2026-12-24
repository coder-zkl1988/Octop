"""Read-only retries are opt-in, preserve history and never relax public writes."""

from __future__ import annotations

import hashlib
from types import SimpleNamespace
from typing import Any

import pytest

from octop.infra.control.mobile.companion import protocol
from tests.support.companion_inventory import inventory
from tests.unit.test_xhs_app_domain import FakeContext, base_doc, domain


class ReadingPhone(FakeContext):
    def device(self, device_id: str) -> dict[str, Any]:
        return {**super().device(device_id), "xhs_read_version": 1, "xhs_policy_version": 1}


def audit(key: str) -> dict[str, Any]:
    return {"account_id": "a1", "kind": "audit", "idempotency_key": key, "confirmed": True}


def test_new_read_contract_is_negotiated_separately_and_cannot_write() -> None:
    assert protocol.parse_phone_info({"xhsReadVersion": 1}).xhs_read_version == 1
    assert protocol.parse_phone_info({}).xhs_read_version is None
    for kind in ("audit", "account_identity"):
        base = domain.policy("audit")
        args = kind, "run_id", "read", base
        assert domain.scoped_policy({"xhs_policy_version": 1}, *args) is base
        assert domain.scoped_policy({"xhs_read_version": 1}, *args) is base
        result = domain.scoped_policy(ReadingPhone(base_doc()).device("phone-1"), *args)
        assert result["xhsScope"]["kind"] == kind
        assert result["xhsScope"]["taskDigest"] == hashlib.sha256(b"read").hexdigest()
        assert ("SCROLL" in result["allowedActions"]) == (kind == "audit")
        assert not ({"TYPE", "SLIDE", "HOME", "LONGPRESS"} & set(result["allowedActions"]))
        assert set(result["confirmationPolicy"].values()) == {"forbidden"}


@pytest.mark.asyncio
async def test_explicit_takeover_still_requires_identity_read_and_proof() -> None:
    ctx = ReadingPhone(base_doc())

    async def identify(_device_id: str, task: str, **kwargs: Any) -> Any:
        scope = kwargs["policy"]["xhsScope"]
        assert scope["taskId"] == kwargs["task_id"] and scope["kind"] == "account_identity"
        assert scope["taskDigest"] == hashlib.sha256(task.encode()).hexdigest()
        return SimpleNamespace(
            task_id=kwargs["task_id"],
            success=True,
            error_code=None,
            message='IDENTITY_JSON:{"v":1,"status":"visible","accountId":"secret-account"}',
            final_screenshot=b"proof",
        )

    ctx.run_phone = identify  # type: ignore[method-assign]
    await domain.command(ctx, "takeover.identity.read", {"account_id": "a1", "confirmed": True})
    await ctx.drain()
    owner = ctx.doc["accounts"][0]
    assert owner["pending_identity"]["account_id"] == "secret-account"
    assert owner["pending_identity"]["evidence_url"]
    assert not owner.get("identity_confirmed_at") and not owner.get("baseline_audit_id")


@pytest.mark.asyncio
async def test_new_audit_after_confirmed_stop_but_not_unknown_or_same_id() -> None:
    ctx = ReadingPhone(base_doc())
    invalid = {
        "verified": True,
        "account_matches": True,
        "status": "read",
        "profile": {"nickname": "a"},
    }
    ctx.receipts = [
        invalid,
        inventory(),
    ]
    await domain.command(ctx, "run.start", audit("audit-read-1"))
    await ctx.drain()
    original = ctx.doc["runs"][0]
    assert original["status"] == "unknown" and not ctx.doc["audits"]
    assert ctx.phone_calls[0]["policy"]["xhsScope"]["kind"] == "audit"
    with pytest.raises(domain.PluginAppError, match="duplicate_operation"):
        await domain.command(ctx, "run.start", audit("audit-read-2"))
    await domain.command(ctx, "run.reconcile", {"run_id": original["id"], "confirmed": True})
    assert ctx.doc["runs"][0]["status"] == "stopped_unverified"
    await domain.command(ctx, "run.start", audit("audit-read-1"))
    assert len(ctx.doc["runs"]) == 1
    await domain.command(ctx, "run.start", audit("audit-read-2"))
    with pytest.raises(domain.PluginAppError, match="duplicate_operation"):
        await domain.command(ctx, "run.start", audit("audit-read-3"))
    await ctx.drain()
    assert [r["status"] for r in ctx.doc["runs"]] == ["stopped_unverified", "success"]
    assert len(ctx.phone_calls) == 2
    assert len(ctx.doc["audits"]) == 1 and ctx.doc["audits"][0]["status"] == "pending_confirmation"
    assert not ctx.doc["accounts"][0].get("baseline_audit_id")


@pytest.mark.parametrize(
    "kind", ["publish", "comment", "profile", "reply", "reply_delete", "daily", "browse"]
)
def test_no_write_or_browse_is_reopened(kind: str) -> None:
    stopped = {"operation_key": "one", "kind": kind, "status": "stopped_unverified"}
    assert domain._blocks_start(stopped, "one", kind)
    assert domain._blocks_start(stopped, "one", "audit")
    assert domain._blocks_start({**stopped, "kind": "audit"}, "one", kind)


def test_failure_detail_never_persists_free_text() -> None:
    assert (
        domain.profile_read_failure(SimpleNamespace(error_code="XHS_LAUNCH_CONFIRMATION"))
        == "XHS_LAUNCH_CONFIRMATION"
    )
    assert (
        domain.profile_read_failure(SimpleNamespace(error_code="message with private data")) is None
    )


def with_card(**change: Any) -> dict[str, Any]:
    metrics = {
        **inventory()["metrics"],
        "visibleNoteCount": 1,
        "visibleReads": 9,
        "visibleLikes": 0,
    }
    return inventory(
        **{
            "metrics": metrics,
            "observedCardCount": 3,
            "scrollPages": 2,
            "deduplicatedNoteCount": 1,
            "observations": [
                {"type": "笔记", "title": "样本", "date": None, "likes": 0, "reads": 9}
            ],
            "stopReason": "stable_end",
            **change,
        }
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("proof", "coverage"),
    [
        (inventory(), "verified"),
        (with_card(), "verified"),
        (with_card(pageGapCount=1, evidenceCompleteness="partial"), "partial"),
        (with_card(pageGapCount=1), "conflict"),
        (with_card(pageGapCount=3), "conflict"),
        (with_card(pageGapCount=True), "conflict"),
        (
            with_card(
                listEndObserved=False, stopReason="step_limit", evidenceCompleteness="partial"
            ),
            "partial",
        ),
        (with_card(listEndObserved=None), "unknown"),
        (with_card(screenStability="unstable"), "unknown"),
        (with_card(accountRechecked=False), "conflict"),
        (with_card(ambiguousNoteCount=1), "conflict"),
        (with_card(deduplicatedNoteCount=0), "conflict"),
        (with_card(scrollPages=0), "conflict"),
        (with_card(observedCardCount=True), "unknown"),
        (with_card(listEndObserved=False, stopReason="step_limit"), "conflict"),
        (with_card(auditEvidenceVersion=None), "unknown"),
        (with_card(metrics={**with_card()["metrics"], "visibleLikes": 1}), "conflict"),
        (with_card(metrics={**with_card()["metrics"], "visibleReads": True}), "conflict"),
        (
            with_card(
                observations=[{"type": "笔记", "title": "样本", "likes": 0, "reads": None}],
                unknownMetricCount=1,
            ),
            "conflict",
        ),
        (
            with_card(
                observations=[{"type": "笔记", "title": "样本", "likes": 0, "reads": None}],
                unknownMetricCount=1,
                metrics={k: v for k, v in with_card()["metrics"].items() if k != "visibleReads"},
                evidenceCompleteness="partial",
            ),
            "partial",
        ),
    ],
)
async def test_evidence_separate_from_transport_and_baseline(
    proof: dict[str, Any], coverage: str
) -> None:
    ctx = ReadingPhone(base_doc())
    ctx.receipts = [proof]
    await domain.command(ctx, "run.start", audit("inventory-1"))
    await ctx.drain()
    run = ctx.doc["runs"][0]
    assert run["evidence"]["evidenceCompleteness"] == coverage
    assert (run["status"] == "success") == (coverage == "verified")
    assert not ctx.doc["accounts"][0].get("baseline_audit_id")
    assert len(ctx.phone_calls) == 1
    if coverage in ("partial", "verified"):
        assert run["evidence"]["listEndObserved"] == proof["listEndObserved"]
        assert run["evidence"]["metrics"]["followers"] == 0
        assert ctx.doc["audits"][0]["status"] == (
            "pending_confirmation" if coverage == "verified" else "partial"
        )
        if coverage == "partial":
            with pytest.raises(domain.PluginAppError, match="verified_audit_required"):
                await domain.command(ctx, "audit.confirm", {"id": run["id"], "confirmed": True})
    else:
        assert not ctx.doc["audits"]


@pytest.mark.parametrize(
    ("title", "marker", "level"),
    [
        ("", True, "verified"),
        ("", None, "conflict"),
        ("", 1, "conflict"),
        (" ", True, "conflict"),
        ("样本", True, "conflict"),
    ],
)
def test_only_explicitly_untitled_cards_can_lack_a_title(
    title: str, marker: Any, level: str
) -> None:
    proof = with_card()
    row = proof["observations"][0]
    row.update(title=title, date="07-27")
    if marker is not None:
        row["untitled"] = marker
    result = domain.audit_proof.assess(proof, native=True, trusted=True)
    assert result["evidenceCompleteness"] == level
    if level == "verified":
        assert result["observations"] == [row]
        assert result["metrics"]["visibleReads"] == 9


@pytest.mark.asyncio
async def test_pre_upgrade_pending_audit_cannot_be_promoted_as_complete() -> None:
    ctx = ReadingPhone(base_doc())
    ctx.doc["audits"] = [
        {
            "id": "old",
            "verified": True,
            "status": "pending_confirmation",
            "account_id": "a1",
            "evidence": {"metrics": {}},
        }
    ]
    with pytest.raises(domain.PluginAppError, match="verified_audit_required"):
        await domain.command(ctx, "audit.baseline", {"id": "old", "confirmed": True})
    assert not ctx.doc["accounts"][0].get("baseline_audit_id")
