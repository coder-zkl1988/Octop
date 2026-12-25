"""SQL for the companion receipt journal. One device binding is the smallest read scope."""

from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

from octop.infra.db.pool import DatabasePool

_SCOPE = "user_id=? AND pairing_id=? AND device_id=?"
_KEY = _SCOPE + " AND task_id=?"
_COLUMNS = """task_id, operation, state, started_ms, updated_ms, steps, duration_ms,
    error_code, trace, summary, terminal_ms, ack_ms, had_screenshot,
    (screenshot IS NOT NULL) AS has_screenshot, (result_body IS NOT NULL) AS has_body"""
_DAY = 86_400_000
BODY_TTL = 3 * _DAY
HISTORY_TTL = 30 * _DAY
HISTORY_LIMIT = 200
SCREENSHOT_LIMIT = 10
TRACE_LIMIT = 32
ACTION_TRACE_LIMIT = 96


@dataclass(frozen=True)
class Binding:
    user_id: int
    pairing_id: str
    device_id: str

    @property
    def key(self) -> tuple[int, str, str]:
        return self.user_id, self.pairing_id, self.device_id


class CompanionTasksRepo:
    def __init__(self, db: DatabasePool) -> None:
        self.db = db

    def reserve(
        self, owner: Binding, task_id: str, digest: str, operation: str, now: int, source_key: str
    ) -> str:
        key = (*owner.key, task_id)
        with self.db.transaction() as conn:
            inserted = conn.execute(
                """INSERT INTO companion_tasks (user_id,pairing_id,device_id,task_id,
                    request_digest,operation,source_key,state,started_ms,updated_ms)
                    VALUES (?,?,?,?,?,?,?,'dispatched',?,?) ON CONFLICT DO NOTHING""",
                (*key, digest, operation, source_key, now, now),
            )
            if inserted.rowcount:
                return "new"
            row = conn.execute(
                "SELECT request_digest FROM companion_tasks WHERE " + _KEY, key
            ).fetchone()
            return "duplicate" if row and row["request_digest"] == digest else "conflict"

    def _lock(self, conn: Any, owner: Binding, task_id: str) -> Any:
        suffix = " FOR UPDATE" if self.db.dialect == "postgresql" else ""
        return conn.execute(
            "SELECT state,steps,trace,terminal_ms FROM companion_tasks WHERE " + _KEY + suffix,
            (*owner.key, task_id),
        ).fetchone()

    @staticmethod
    def _append(
        row: Any,
        now: int,
        step: int,
        state: str,
        action: str,
        events: list[dict[str, Any]] | None,
        *,
        stale: bool = False,
    ) -> str:
        trace = json.loads(row["trace"])
        terminal = action == "result"
        # The original stream used a periodic snapshot. Sequenced actions replace
        # that approximation. Only the task state machine can append a terminal.
        indexed = {e["seq"]: e for e in trace if "seq" in e}
        if events or indexed:
            for event in events or ():
                indexed.setdefault(
                    event["seq"],
                    {
                        **event,
                        "backfilled": terminal or stale or event["step"] < step,
                    },
                )
            trace = [indexed[i] for i in sorted(indexed)[-ACTION_TRACE_LIMIT:]]
            if terminal:
                trace.append({"step": step, "state": state, "action": action, "at_ms": now})
        elif not stale:
            item = {"step": step, "state": state, "action": action}
            if not trace or any(trace[-1][k] != v for k, v in item.items()):
                trace.append({**item, "at_ms": now})
            trace = trace[-TRACE_LIMIT:]
        return json.dumps(trace, separators=(",", ":"))

    def progress(
        self,
        owner: Binding,
        task_id: str,
        now: int,
        step: int,
        state: str,
        action: str,
        error: str | None = None,
        *,
        events: list[dict[str, Any]] | None = None,
    ) -> None:
        with self.db.transaction() as conn:
            row = self._lock(conn, owner, task_id)
            if not row or row["terminal_ms"] is not None:
                return
            stale = step < row["steps"]
            trace = self._append(row, now, step, state, action, events, stale=stale)
            if stale:
                if events and trace != row["trace"]:
                    conn.execute(
                        "UPDATE companion_tasks SET trace=? WHERE " + _KEY,
                        (trace, *owner.key, task_id),
                    )
                return
            if (
                trace == row["trace"]
                and error is None
                and state == row["state"]
                and step == row["steps"]
            ):
                return
            conn.execute(
                "UPDATE companion_tasks SET updated_ms=?, steps=?, state=?, trace=?, error_code=? WHERE "
                + _KEY,
                (now, step, state, trace, error, *owner.key, task_id),
            )

    def finish(
        self,
        owner: Binding,
        task_id: str,
        now: int,
        state: str,
        step: int,
        duration: int,
        error: str | None,
        body: bytes,
        screenshot: bytes | None,
        summary: str,
        *,
        events: list[dict[str, Any]] | None = None,
    ) -> bool:
        """First phone terminal wins, including when two replicas receive a replay."""
        key = (*owner.key, task_id)
        with self.db.transaction() as conn:
            # Pending receipts from phones paired before the upgrade have no reservation.
            conn.execute(
                """INSERT INTO companion_tasks (user_id,pairing_id,device_id,task_id,
                request_digest,operation,state,started_ms,updated_ms)
                VALUES (?,?,?,?,'','legacy','unknown',?,?) ON CONFLICT DO NOTHING""",
                (*key, now, now),
            )
            row = self._lock(conn, owner, task_id)
            if row["terminal_ms"] is not None:
                return False
            step = max(step, row["steps"])
            trace = self._append(row, now, step, state, "result", events)
            conn.execute(
                """UPDATE companion_tasks SET updated_ms=?, terminal_ms=?, state=?, steps=?,
                duration_ms=?, error_code=?, trace=?, summary=?, result_body=?, screenshot=?, had_screenshot=? WHERE """
                + _KEY,
                (
                    now,
                    now,
                    state,
                    step,
                    duration,
                    error,
                    trace,
                    summary,
                    body,
                    screenshot,
                    int(bool(screenshot)),
                    *key,
                ),
            )
            self._trim(conn, owner)
            return True

    def ack(self, owner: Binding, task_id: str, now: int) -> None:
        with self.db.transaction() as conn:
            conn.execute(
                "UPDATE companion_tasks SET ack_ms=? WHERE "
                + _KEY
                + " AND terminal_ms IS NOT NULL AND ack_ms IS NULL",
                (now, *owner.key, task_id),
            )

    @staticmethod
    def _trim(conn: Any, owner: Binding) -> None:
        # Only acknowledged terminal rows are evictable by count. Pending delivery stays recoverable.
        for column, limit, statement in (
            ("screenshot", SCREENSHOT_LIMIT, "UPDATE companion_tasks SET screenshot=NULL"),
            ("terminal_ms", HISTORY_LIMIT, "DELETE FROM companion_tasks"),
        ):
            conn.execute(
                statement
                + " WHERE "
                + _SCOPE
                + " AND ack_ms IS NOT NULL AND task_id NOT IN ("
                + "SELECT task_id FROM companion_tasks WHERE "
                + _SCOPE
                + " AND "
                + column
                + " IS NOT NULL ORDER BY updated_ms DESC,task_id DESC LIMIT ?)"
                + " AND "
                + column
                + " IS NOT NULL",
                (*owner.key, *owner.key, limit),
            )

    def prune(self, now: int) -> None:
        with self.db.transaction() as conn:
            conn.execute("DELETE FROM companion_tasks WHERE updated_ms<?", (now - HISTORY_TTL,))
            conn.execute(
                "UPDATE companion_tasks SET result_body=NULL,screenshot=NULL WHERE terminal_ms<? AND result_body IS NOT NULL",
                (now - BODY_TTL,),
            )

    def forget(self, owner: Binding) -> None:
        with self.db.transaction() as conn:
            conn.execute("DELETE FROM companion_tasks WHERE " + _SCOPE, owner.key)

    def history(
        self, owner: Binding, now: int, limit: int, task_id: str | None = None
    ) -> list[dict[str, Any]]:
        condition = " AND task_id=?" if task_id else ""
        params = (*owner.key, now - HISTORY_TTL, *((task_id,) if task_id else ()), limit)
        with self.db.connect() as conn:
            rows = conn.execute(
                "SELECT "
                + _COLUMNS
                + " FROM companion_tasks WHERE "
                + _SCOPE
                + " AND updated_ms>=?"
                + condition
                + " ORDER BY updated_ms DESC,task_id DESC LIMIT ?",
                params,
            ).fetchall()
        return [dict(row) for row in rows]

    def matches_source(self, owner: Binding, task_id: str, source_key: str, operation: str) -> bool:
        with self.db.connect() as conn:
            return (
                conn.execute(
                    "SELECT 1 FROM companion_tasks WHERE "
                    + _KEY
                    + " AND source_key=? AND operation=?",
                    (*owner.key, task_id, source_key, operation),
                ).fetchone()
                is not None
            )

    def payload(self, owner: Binding, task_id: str, now: int) -> tuple[bytes, bytes | None] | None:
        with self.db.connect() as conn:
            row = conn.execute(
                "SELECT result_body,screenshot FROM companion_tasks WHERE "
                + _KEY
                + " AND terminal_ms>=? AND result_body IS NOT NULL",
                (*owner.key, task_id, now - BODY_TTL),
            ).fetchone()
            if row:
                return bytes(row["result_body"]), bytes(row["screenshot"]) if row[
                    "screenshot"
                ] else None
        return None
