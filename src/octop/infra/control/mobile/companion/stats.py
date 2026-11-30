"""Daily outcome counts of companion-phone tasks: the success-rate baseline.

Kept in the settings KV as one small JSON document, so it survives a restart
without a schema change. Days are UTC dates.
"""

from __future__ import annotations

import json
import threading
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from typing import Any, Protocol

from octop.infra.control.mobile.companion.protocol import TaskResult

SETTINGS_KEY = "mobile.companion.task_stats"
KEEP_DAYS = 30


class SettingsStore(Protocol):
    def get(self, key: str) -> str | None: ...

    def set(self, key: str, value: str) -> None: ...


def _utc_today() -> date:
    return datetime.now(UTC).date()


def _add(counts: dict[str, int], more: dict[str, int]) -> None:
    for key, n in more.items():
        counts[key] = counts.get(key, 0) + n


class TaskStats:
    """Counts finished tasks per day and device, by status and failure class."""

    def __init__(self, settings: SettingsStore, *, today: Callable[[], date] = _utc_today) -> None:
        self._settings = settings
        self._today = today
        self._lock = threading.Lock()

    def _load(self) -> dict[str, dict[str, dict[str, dict[str, int]]]]:
        raw = self._settings.get(SETTINGS_KEY)
        try:
            data = json.loads(raw) if raw else {}
        except (json.JSONDecodeError, ValueError):
            return {}
        return data if isinstance(data, dict) else {}

    def record(self, result: TaskResult) -> None:
        today = self._today()
        oldest = (today - timedelta(days=KEEP_DAYS - 1)).isoformat()
        with self._lock:
            data = {day: devices for day, devices in self._load().items() if day >= oldest}
            entry = data.setdefault(today.isoformat(), {}).setdefault(
                result.device_id, {"status": {}, "failure": {}}
            )
            _add(entry["status"], {result.status: 1})
            if result.failure_class is not None:
                _add(entry["failure"], {result.failure_class: 1})
            self._settings.set(SETTINGS_KEY, json.dumps(data, separators=(",", ":")))

    def summary(self, days: int, device_ids: set[str] | None = None) -> dict[str, Any]:
        """Totals over the last *days* days (today included), newest data first.

        ``device_ids`` limits the count to those phones (``None`` = all).
        """
        oldest = (self._today() - timedelta(days=max(days, 1) - 1)).isoformat()
        by_status: dict[str, int] = {}
        by_failure: dict[str, int] = {}
        per_device: dict[str, dict[str, int]] = {}
        with self._lock:
            data = self._load()
        for day, devices in data.items():
            if day < oldest:
                continue
            for device_id, entry in devices.items():
                if device_ids is not None and device_id not in device_ids:
                    continue
                _add(by_status, entry.get("status", {}))
                _add(by_failure, entry.get("failure", {}))
                _add(per_device.setdefault(device_id, {}), entry.get("status", {}))

        def rate(counts: dict[str, int]) -> float | None:
            total = sum(counts.values())
            return round(counts.get("completed", 0) / total, 3) if total else None

        rows = [
            {
                "device_id": device_id,
                "total": sum(counts.values()),
                "completed": counts.get("completed", 0),
                "success_rate": rate(counts),
            }
            # Worst phones first: they are what the reader is looking for.
            for device_id, counts in sorted(
                per_device.items(), key=lambda item: (rate(item[1]) or 0.0, item[0])
            )
        ]
        return {
            "days": max(days, 1),
            "total": sum(by_status.values()),
            "completed": by_status.get("completed", 0),
            "success_rate": rate(by_status),
            "by_status": by_status,
            "by_failure_class": by_failure,
            "devices": rows,
        }
