"""Behavior an upstream merge dropped from AgentManager; keep it from regressing.

The fork's Nov 23 merge of upstream resolved ``manager.py`` with its own side
and lost: the team/bridge file-target middleware, the shared-team roster
check, and the safe cleanup of a team whose creation failed.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest

from octop.config import OctopConfig
from octop.infra.agents.manager import AgentManager
from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.repos.agents import AgentRow
from octop.infra.db.services import build_shared_services
from octop.infra.utils.paths import PathLayout


@pytest.fixture
def manager(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> AgentManager:
    from octop_harness.plugins.registry import PluginRegistry

    monkeypatch.setattr(PluginRegistry, "_instance", None)
    paths = PathLayout(tmp_path / ".octop")
    paths.ensure_root()
    db = SqlitePool(paths.db)
    run_migrations(db)
    services = build_shared_services(db=db, paths=paths, config=OctopConfig())
    return AgentManager(repos=services.repos, paths=services.paths)


def _row(agent_id: str = "AGT001") -> AgentRow:
    return AgentRow(
        id=1,
        agent_id=agent_id,
        user_id=1,
        name="bot",
        description=None,
        persona_mbti=None,
        default_model=None,
        system_prompt=None,
        enabled=1,
        config_json=None,
        last_state=None,
        last_error=None,
        created_at=0,
        updated_at=0,
    )


def test_every_expert_mounts_the_team_file_target(manager: AgentManager) -> None:
    """Team members and bridge peers work in the host's directory through it."""
    from octop.infra.agents.middleware.team_file_target import TeamFileTargetMiddleware

    cfg = manager._build_harness_config(_row())
    assert any(isinstance(item, TeamFileTargetMiddleware) for item in (cfg.middleware or []))


@pytest.mark.asyncio
async def test_shared_team_chat_checks_the_roster(
    manager: AgentManager, monkeypatch: pytest.MonkeyPatch
) -> None:
    from octop.infra.agents.teams import team_manager

    seen: dict[str, Any] = {}

    def capture(team: Any, **kwargs: Any) -> None:
        seen.update(kwargs)

    monkeypatch.setattr(team_manager, "wire_shared_member_peers", capture)
    await manager.boot()
    try:
        assert seen["roster_visible"] == manager.teams.viewer_may_run_roster_member
    finally:
        await manager.shutdown()


@pytest.mark.asyncio
async def test_failed_create_keeps_a_user_chosen_workspace(
    manager: AgentManager, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    chosen = tmp_path / "my-project"
    chosen.mkdir()
    (chosen / "notes.md").write_text("keep me", encoding="utf-8")
    monkeypatch.setattr(manager, "resolve_workspace_dir", lambda *_a, **_k: chosen)

    await manager._abort_incomplete_create("GONE01")

    assert (chosen / "notes.md").read_text(encoding="utf-8") == "keep me"


@pytest.mark.asyncio
async def test_failed_create_removes_the_workspace_octop_allocated(
    manager: AgentManager, monkeypatch: pytest.MonkeyPatch
) -> None:
    allocated = manager.paths.agent_workspace("GONE02")
    allocated.mkdir(parents=True)
    (allocated / "AGENTS.md").write_text("seed", encoding="utf-8")
    monkeypatch.setattr(manager, "resolve_workspace_dir", lambda *_a, **_k: allocated)

    await manager._abort_incomplete_create("GONE02")

    assert not allocated.exists()
