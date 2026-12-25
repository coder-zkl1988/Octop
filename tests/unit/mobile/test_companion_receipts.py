"""Exercise durability with the real SQLite pool and the current phone wire format."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

import pytest
from tests.support.companion import JPEG_BYTES, FakePhone, auth_frame, progress_frame, result_frame

from octop.infra.control.mobile.companion.hub import CompanionError, CompanionHub
from octop.infra.control.mobile.companion.pairing import PairingStore
from octop.infra.control.mobile.companion.protocol import TaskResult, parse_auth
from octop.infra.control.mobile.companion.receipts import ReceiptJournal, now_ms
from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.repos.companion_tasks import (
    BODY_TTL,
    HISTORY_TTL,
    SCREENSHOT_LIMIT,
    TRACE_LIMIT,
    Binding,
)
from octop.infra.db.repos.secrets import SecretRepo
from octop.infra.db.repos.settings import SettingsRepo

pytestmark = pytest.mark.asyncio


def open_hub(path: Path) -> tuple[SqlitePool, CompanionHub, ReceiptJournal]:
    db = SqlitePool(path / "state.db")
    run_migrations(db)
    journal = ReceiptJournal(db, SecretRepo(db))
    hub = CompanionHub(
        PairingStore(SettingsRepo(db)), lambda *_: None, journal=journal, cancel_confirm_s=0.01
    )
    return db, hub, journal


async def pair(
    hub: CompanionHub, key: str | None = None, *, user: int = 1, device: str = "d"
) -> tuple[FakePhone, str, Binding]:
    if not key:
        key, _ = hub.pairing.create(user)
    phone = FakePhone()
    raw = auth_frame(device)
    raw["capabilities"]["taskStatusVersion"] = 1
    hello = parse_auth(raw)
    assert hello
    await hub.attach(key, hello, phone, public_base_url="http://localhost")
    await phone.next()
    return phone, key, hub.binding_for(device, user)


async def start(hub: CompanionHub, phone: FakePhone, task_id: str = "t") -> asyncio.Task[Any]:
    task = asyncio.create_task(hub.run_task("d", "private instructions", task_id=task_id))
    assert (await phone.next())["method"] == "agent.execute"
    return task


async def test_commit_precedes_ack_reopen_and_replay(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db, h, j = open_hub(tmp_path)
    p, key, b = await pair(h)
    task = await start(h, p)
    await h.handle_message("d", p, progress_frame("t", 1, action="do not store this"))
    raw = result_frame(
        "t",
        message="private result",
        extra={"runtime": {"apiKey": "not a counter", "mediaCount": 2}},
    )
    with monkeypatch.context() as m:

        def fail(*args: Any) -> None:
            raise OSError("full")

        m.setattr(j.repo, "finish", fail)
        await h.handle_message("d", p, raw)
        assert p.sent.empty() and not task.done() and j.restore(b, "t") is None
    sent = p.send_json

    async def check(frame: dict[str, Any]) -> None:
        restored = j.restore(b, "t")
        assert restored and restored.final_screenshot == JPEG_BYTES
        assert h.find_result("t") is not None
        await sent(frame)

    p.send_json = check  # type: ignore[method-assign]
    await h.handle_message("d", p, raw)
    assert (await p.next())["method"] == "agent.result_ack"
    assert (await task).message == "private result"
    with db.connect() as conn:
        row = conn.execute("SELECT * FROM companion_tasks").fetchone()
        assert b"private" not in bytes(row["result_body"]) and JPEG_BYTES not in bytes(
            row["screenshot"]
        )
        assert "do not store" not in row["trace"] and "private instructions" not in str(dict(row))
    await h.shutdown()
    db.close()
    db, h, j = open_hub(tmp_path)
    assert h.binding_for("d", 1) == b
    row = await h.task_status(b, "t")
    assert row and row["state"] == "completed" and row["ack_ms"]
    p, _, _ = await pair(h, key)
    await h.handle_message("d", p, result_frame("t", message="modified"))
    assert (await p.next())["method"] == "agent.result_ack"
    saved = await h.saved_result(b, "t")
    assert (
        saved
        and saved.message == "private result"
        and saved.runtime == {"mediaCount": 2}
        and saved.final_screenshot == JPEG_BYTES
    )
    assert len(await h.task_history(b)) == 1
    for goal, code in [
        ("private instructions", "TASK_ALREADY_SUBMITTED"),
        ("different", "TASK_ID_CONFLICT"),
    ]:
        with pytest.raises(CompanionError) as err:
            await h.run_task("d", goal, task_id="t")
        assert err.value.code == code and p.sent.empty()
    await h.shutdown()
    db.close()


async def test_disconnected_turn_only_queries_original_without_dispatch(tmp_path: Path) -> None:
    db, h, j = open_hub(tmp_path)
    p, key, b = await pair(h)
    task = await start(h, p)
    await h.handle_message("d", p, progress_frame("t", 2))
    await h.shutdown()
    task.cancel()
    await asyncio.gather(task, return_exceptions=True)
    db.close()
    db, h, j = open_hub(tmp_path)
    status = await h.task_status(b, "t")
    assert status and status["state"] == "unknown"
    p, _, _ = await pair(h, key)
    query = asyncio.create_task(h.task_status(b, "t"))
    frame = await p.next()
    assert frame["method"] == "task.status" and frame["params"]["taskId"] == "t"

    async def answer(nonce: str) -> None:
        await h.handle_message(
            "d",
            p,
            {
                "channel": "task",
                "method": "task.status.result",
                "params": {"queryId": nonce, "taskId": "t", "state": "waiting_takeover", "step": 4},
            },
        )

    await answer("wrong")
    assert not query.done()
    await answer(frame["params"]["queryId"])
    status = await query
    assert (
        status
        and status["state"] == "waiting_takeover"
        and status["steps"] == 4
        and not status["ack_ms"]
    )
    assert p.sent.empty()
    assert h.list_devices()[0].running_task_id == "t"
    assert h.list_devices()[0].running_state == "waiting_takeover"
    with pytest.raises(CompanionError, match="already running"):
        await h.run_task("d", "other")
    assert p.sent.empty()
    await h.handle_message("d", p, result_frame("t"))
    assert (await p.next())["method"] == "agent.result_ack"
    status = await h.task_status(b, "t")
    assert status and status["state"] == "completed" and p.sent.empty()
    assert not await h.task_status(b, "other") and p.sent.empty()
    await h.shutdown()
    db.close()


async def test_rebind_and_unpair_never_cross_history(tmp_path: Path) -> None:
    db, h, j = open_hub(tmp_path)
    p, _, b = await pair(h)
    await h.handle_message("d", p, result_frame("t", message="first user"))
    p2, _, b2 = await pair(h, user=2)
    with pytest.raises(CompanionError):
        h.binding_for("d", 1)
    assert b != b2 and not h.recent_results({"d"}) and not await h.saved_result(b2, "t")
    await h.handle_message("d", p, result_frame("other"))
    assert not await h.task_history(b2)
    await h.handle_message("d", p2, result_frame("t", message="second user"))
    assert (await h.unpair("d")) and not j.history(b2, 10) and not h.recent_results()
    await h.shutdown()
    db.close()


async def test_bounded_journal_and_receipt_expiry(tmp_path: Path) -> None:
    db, h, j = open_hub(tmp_path)
    _, _, b = await pair(h)
    for n in range(SCREENSHOT_LIMIT + 2):
        tid = f"t{n:03}"
        assert j.reserve(b, {"taskId": tid, "task": "read"}) == "new"
        if n == 0:
            for i in range(50):
                j.repo.progress(b, tid, now_ms(), i, "running", "phone_scroll")
        j.save(b, TaskResult(tid, "d", "completed", "test", final_screenshot=JPEG_BYTES))
        j.repo.ack(b, tid, now_ms())
    rows = j.history(b, 50)
    assert sum(r["has_screenshot"] for r in rows) == SCREENSHOT_LIMIT
    oldest = next(r for r in rows if r["task_id"] == "t000")
    assert (
        len(oldest["trace"]) == TRACE_LIMIT
        and oldest["had_screenshot"]
        and not oldest["has_screenshot"]
    )
    j.repo.prune(now_ms() + BODY_TTL + 1)
    assert j.restore(b, "t000") is None and j.history(b, 50)
    j.repo.prune(now_ms() + HISTORY_TTL + 1)
    assert not j.history(b, 50)
    await h.shutdown()
    db.close()


async def test_unconfirmed_cancel_and_late_receipt(tmp_path: Path) -> None:
    db, h, j = open_hub(tmp_path)
    p, _, b = await pair(h)
    task = await start(h, p)
    await h.cancel_task("d", "t")
    assert (await task).error_code == "CANCEL_NOT_CONFIRMED"
    assert j.history(b, 1)[0]["state"] == "unknown"
    await h.handle_message("d", p, result_frame("t"))
    assert j.history(b, 1)[0]["state"] == "completed"
    await h.shutdown()
    db.close()


async def test_managed_interaction_waits_for_phone_without_exposing_or_resuming_prompt(
    tmp_path: Path,
) -> None:
    db, h, _ = open_hub(tmp_path)
    p, _, owner = await pair(h)
    task = asyncio.create_task(
        h.run_task(
            "d",
            "secret prompt",
            task_id="confirm",
            task_policy={"allowedActions": ["INFO"], "xhsScope": {"kind": "audit"}},
        )
    )
    await p.next_method("agent.execute")
    frame = progress_frame("confirm", 1, interaction="do not send this to the desktop task list")
    frame["params"]["runtime"] = {"state": "waiting_confirmation"}
    await h.handle_message("d", p, frame)
    info = h.list_devices()[0]
    assert (
        info.running_state == "waiting_confirmation"
        and info.running_operation == "audit"
        and info.running_task is None
    )
    assert "secret prompt" not in str(info.to_dict()) and not task.done()
    with pytest.raises(CompanionError):
        await h.run_task("d", "x", session_id="confirm", guidance="new instruction")
    assert p.sent.empty() and "do not send" not in str(await h.task_history(owner))
    await h.handle_message("d", p, result_frame("confirm", status="aborted"))
    assert (await task).status == "aborted" and not h.list_devices()[0].running_task_id
    await h.shutdown()
    db.close()


async def test_offline_trace_is_ordered_scoped_and_cannot_override_a_terminal(
    tmp_path: Path,
) -> None:
    db, hub, journal = open_hub(tmp_path)
    phone, key, owner = await pair(hub)
    task = await start(hub, phone)

    def event(n: int, **overrides: Any) -> dict[str, Any]:
        return {
            "step": n,
            "seq": n,
            "atMs": 5000 + n,
            "state": "running",
            "action": "phone_scroll",
            "outcome": "completed",
            "text": "private action",
            **overrides,
        }

    async def progress(step: int, *items: dict[str, Any]) -> None:
        msg = progress_frame("t", step)
        msg["params"]["actionTrace"] = list(items)
        await hub.handle_message("d", phone, msg)

    await progress(4, event(4), event(1), event(4, action="phone_tap"))
    await progress(2, event(2), event(1, outcome="unconfirmed"))
    row = journal.history(owner, 1)[0]
    assert row["steps"] == 4 and [e["seq"] for e in row["trace"]] == [1, 2, 4]
    assert not task.done() and row["state"] == "running" and not row["terminal_ms"]
    events = [
        event(3),
        event(4),
        event(5),
        event(7, step=1, action="private action"),
        event(8, step=1, state="completed"),
        event(9, step=1, outcome="private action"),
        event(10, step=1, action=[]),
        event(11, step=True),
    ]
    raw = result_frame("t", steps=4, status="error", extra={"actionTrace": events})
    await hub.handle_message("d", phone, raw)
    assert (await phone.next())["method"] == "agent.result_ack" and not (await task).success
    trace = journal.history(owner, 1)[0]["trace"]
    assert [e["step"] for e in trace] == [1, 2, 3, 4, 4]
    assert [e["backfilled"] for e in trace[:-1]] == [True, True, True, False]
    assert trace[0]["outcome"] == "completed" and trace[3]["action"] == "phone_scroll"
    assert trace[-1]["state"] == "failed" and "private" not in str(trace)
    assert not journal.history(Binding(owner.user_id, "wrong", owner.device_id), 1)
    await hub.shutdown()
    db.close()
    db, hub, journal = open_hub(tmp_path)
    phone, _, _ = await pair(hub, key)
    await hub.handle_message(
        "d", phone, result_frame("t", steps=6, extra={"actionTrace": [event(6)]})
    )
    assert (await phone.next())["method"] == "agent.result_ack"
    assert journal.history(owner, 1)[0]["trace"] == trace
    await hub.shutdown()
    db.close()
