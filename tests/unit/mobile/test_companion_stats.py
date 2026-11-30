"""TaskStats: the per-day outcome counts behind the success-rate baseline."""

from __future__ import annotations

import json
from datetime import date

from tests.support.companion import FakeSettings

from octop.infra.control.mobile.companion.protocol import TaskResult
from octop.infra.control.mobile.companion.stats import KEEP_DAYS, SETTINGS_KEY, TaskStats


class _Clock:
    def __init__(self, day: date) -> None:
        self.day = day

    def __call__(self) -> date:
        return self.day


def _result(device: str, status: str, *, code: str | None = None) -> TaskResult:
    return TaskResult("t", device, status, "", total_steps=3, error_code=code)


def test_summary_gives_rates_overall_and_per_phone_worst_first() -> None:
    stats = TaskStats(FakeSettings(), today=_Clock(date(2026, 11, 30)))
    for _ in range(3):
        stats.record(_result("good", "completed"))
    stats.record(_result("good", "stuck"))
    stats.record(_result("bad", "completed"))
    stats.record(_result("bad", "error", code="VLM_UNAVAILABLE"))
    stats.record(_result("bad", "blocked", code="POLICY_X"))

    summary = stats.summary(7)
    assert summary["total"] == 7 and summary["completed"] == 4
    assert summary["success_rate"] == 0.571
    assert summary["by_status"] == {"completed": 4, "stuck": 1, "error": 1, "blocked": 1}
    assert summary["by_failure_class"] == {"stuck": 1, "model_service": 1, "policy": 1}
    assert [d["device_id"] for d in summary["devices"]] == ["bad", "good"]
    assert summary["devices"][0] == {
        "device_id": "bad",
        "total": 3,
        "completed": 1,
        "success_rate": 0.333,
    }


def test_summary_is_limited_to_the_window_and_the_given_phones() -> None:
    clock = _Clock(date(2026, 11, 20))
    stats = TaskStats(FakeSettings(), today=clock)
    stats.record(_result("a", "error"))
    clock.day = date(2026, 11, 30)
    stats.record(_result("a", "completed"))
    stats.record(_result("b", "completed"))

    assert stats.summary(1)["total"] == 2
    assert stats.summary(11)["total"] == 3
    only_a = stats.summary(30, {"a"})
    assert only_a["total"] == 2 and [d["device_id"] for d in only_a["devices"]] == ["a"]
    assert stats.summary(7, set())["success_rate"] is None


def test_old_days_are_dropped_and_a_broken_document_starts_over() -> None:
    settings = FakeSettings()
    clock = _Clock(date(2026, 10, 1))
    stats = TaskStats(settings, today=clock)
    stats.record(_result("a", "completed"))
    clock.day = date(2026, 10, 1 + KEEP_DAYS)
    stats.record(_result("a", "completed"))
    assert list(json.loads(settings.data[SETTINGS_KEY])) == [clock.day.isoformat()]

    settings.data[SETTINGS_KEY] = "not json"
    assert stats.summary(7)["total"] == 0
    stats.record(_result("a", "completed"))
    assert stats.summary(7)["total"] == 1
