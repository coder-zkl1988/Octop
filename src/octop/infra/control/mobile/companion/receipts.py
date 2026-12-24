"""Durable task status and bounded, encrypted receipts for a single phone binding."""

from __future__ import annotations

import hashlib
import json
import re
import time
from dataclasses import asdict
from typing import Any

from octop.infra.control.mobile.companion.protocol import TaskProgress, TaskResult, runtime_summary
from octop.infra.crypto.fernet import get_fernet
from octop.infra.db.pool import DatabasePool
from octop.infra.db.repos.companion_tasks import BODY_TTL, Binding, CompanionTasksRepo
from octop.infra.db.repos.secrets import SecretRepo

_OPERATIONS = {
    "account_identity",
    "audit",
    "publish",
    "profile",
    "inbox",
    "comment",
    "reply",
    "reply_delete",
    "stats",
    "publish_check",
    "daily",
    "browse",
}
_ACTIONS = {
    "phone_launch_app",
    "phone_tap",
    "phone_back",
    "phone_scroll",
    "phone_observe",
    "phone_type_text",
    "phone_screenshot",
    "phone_wait",
    "phone_swipe",
    "phone_list_elements",
    "phone_press_key",
    "click",
    "scroll",
    "wait",
    "back",
    "type",
    "waiting",
    "blocked",
}
LIVE_STATES = {
    "accepted",
    "running",
    "waiting_input",
    "waiting_confirmation",
    "waiting_takeover",
    "waiting_launch",
}


def now_ms() -> int:
    return time.time_ns() // 1_000_000


def task_operation(params: dict[str, Any]) -> str:
    policy = params.get("taskPolicy") or {}
    scope = policy.get("xhsScope") or {}
    kind = scope.get("kind") if isinstance(scope, dict) else None
    if isinstance(kind, str) and kind in _OPERATIONS:
        return kind
    return (
        "business"
        if policy.get("policyMode") == "enforce" or policy.get("allowedActions")
        else "task"
    )


def progress_event(progress: TaskProgress) -> tuple[str, str]:
    action = progress.action.lower()
    state = str(progress.metadata.get("state", ""))
    if state not in LIVE_STATES:
        state = (
            "waiting_input"
            if progress.interaction_message
            else ("running" if progress.step else "accepted")
        )
    return state, action if action in _ACTIONS else "step"


def terminal_state(result: TaskResult) -> str:
    if result.error_code == "TASK_INTERRUPTED":
        return "interrupted"
    if result.status == "aborted":
        return "cancelled"
    return "completed" if result.success else "failed"


class ReceiptJournal:
    def __init__(self, db: DatabasePool, secrets: SecretRepo):
        self.repo = CompanionTasksRepo(db)
        self._codec = get_fernet(secrets, "companion_receipts_fernet")
        self._next_prune = 0
        self.prune()

    def prune(self) -> None:
        now = now_ms()
        if now >= self._next_prune:
            self.repo.prune(now)
            self._next_prune = now + 3_600_000

    def reserve(self, owner: Binding, params: dict[str, Any], source_key: str = "") -> str:
        self.prune()
        digest = hashlib.sha256(
            json.dumps([source_key, params], sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest()
        return self.repo.reserve(
            owner, params["taskId"], digest, task_operation(params), now_ms(), source_key
        )

    def save(self, owner: Binding, result: TaskResult) -> bool:
        self.prune()
        shot = result.final_screenshot
        fields = asdict(result)
        fields.pop("final_screenshot")
        body = json.dumps(
            {
                "binding": owner.key,
                "fields": fields,
                "shot": hashlib.sha256(shot).hexdigest() if shot else None,
            },
            separators=(",", ":"),
        ).encode()
        error = (
            result.error_code
            if re.fullmatch(r"[A-Z][A-Z0-9_]{0,63}", result.error_code or "")
            else None
        )
        return self.repo.finish(
            owner,
            result.task_id,
            now_ms(),
            terminal_state(result),
            result.total_steps,
            result.duration_ms,
            error,
            self._codec.encrypt(body),
            self._codec.encrypt(shot) if shot else None,
            json.dumps(runtime_summary(result.runtime)),
        )

    def restore(self, owner: Binding, task_id: str) -> TaskResult | None:
        payload = self.repo.payload(owner, task_id, now_ms())
        if not payload:
            return None
        raw, encrypted = payload
        data = json.loads(self._codec.decrypt(raw))
        fields = data["fields"]
        if (
            data["binding"] != list(owner.key)
            or fields["task_id"] != task_id
            or fields["device_id"] != owner.device_id
        ):
            raise ValueError("receipt binding mismatch")
        shot = self._codec.decrypt(encrypted) if encrypted else None
        if shot and data["shot"] != hashlib.sha256(shot).hexdigest():
            raise ValueError("receipt image mismatch")
        return TaskResult(**fields, final_screenshot=shot)

    def history(
        self, owner: Binding, limit: int, task_id: str | None = None
    ) -> list[dict[str, Any]]:
        self.prune()
        now = now_ms()
        rows = self.repo.history(owner, now, limit, task_id)
        for row in rows:
            row["device_id"] = owner.device_id
            row["trace"] = json.loads(row["trace"])
            row["summary"] = runtime_summary(json.loads(row["summary"]))
            fresh = (row["terminal_ms"] or 0) >= now - BODY_TTL
            row["has_body"] = fresh and bool(row["has_body"])
            row["has_screenshot"] = fresh and bool(row["has_screenshot"])
            row["had_screenshot"] = bool(row["had_screenshot"])
        return rows
