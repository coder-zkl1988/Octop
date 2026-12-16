"""A conversation in a group with a linked folder briefs the expert each turn."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any

from octop.infra.agents.middleware.team_dispatch import CONFIG_KEY
from octop.infra.gateway.process.processor import GlobalProcessor


class _Threads:
    def __init__(self, project_id: str | None) -> None:
        self._project_id = project_id

    def get_thread(self, thread_id: str) -> Any:
        return SimpleNamespace(thread_id=thread_id, project_id=self._project_id)


class _Projects:
    def __init__(self, folder: str) -> None:
        self._folder = folder

    def get(self, project_id: str) -> Any:
        return SimpleNamespace(project_id=project_id, name="Claw", folder=self._folder)


def _processor(project_id: str | None, folder: str = "/Users/ada/Claw") -> GlobalProcessor:
    processor = GlobalProcessor.__new__(GlobalProcessor)
    processor._thread_registry = _Threads(project_id)  # type: ignore[assignment]
    processor._project_repo = _Projects(folder)
    return processor


def test_linked_folder_is_appended_to_the_turn_briefing() -> None:
    request: dict[str, Any] = {"configurable": {CONFIG_KEY: "Team note"}}
    _processor("p1")._stamp_project_folder(request, thread_id="t1", locale="en")
    briefing = request["configurable"][CONFIG_KEY]
    assert briefing.startswith("Team note\n\n")
    assert "/Users/ada/Claw" in briefing
    assert "Claw" in briefing


def test_no_group_or_no_folder_leaves_the_request_alone() -> None:
    request: dict[str, Any] = {}
    _processor(None)._stamp_project_folder(request, thread_id="t1", locale="zh")
    assert request == {}
    _processor("p1", folder="")._stamp_project_folder(request, thread_id="t1", locale="zh")
    assert request == {}


def test_chinese_briefing_names_the_folder() -> None:
    request: dict[str, Any] = {}
    _processor("p1")._stamp_project_folder(request, thread_id="t1", locale="zh")
    assert "关联的本地文件夹是 /Users/ada/Claw" in request["configurable"][CONFIG_KEY]
