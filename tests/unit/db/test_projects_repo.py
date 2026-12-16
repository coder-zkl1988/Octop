"""Conversation groups ("分组") and thread membership."""

from __future__ import annotations

from pathlib import Path

import pytest

from octop.infra.db import migrate as migrate_module
from octop.infra.db.migrate import run_migrations
from octop.infra.db.pool import SqlitePool
from octop.infra.db.repos.agents import AgentRepo
from octop.infra.db.repos.projects import ProjectNameTaken, ProjectRepo
from octop.infra.db.repos.threads import ThreadRepo
from octop.infra.db.repos.users import UserRepo


def _setup(tmp_path: Path) -> tuple[SqlitePool, ProjectRepo, ThreadRepo, int]:
    pool = SqlitePool(tmp_path / "octop.db")
    run_migrations(pool)
    user_id = UserRepo(pool).create(username="ada", password_hash="x", role="user")
    AgentRepo(pool).create(agent_id="agt", user_id=user_id, name="Helper")
    AgentRepo(pool).create(agent_id="agt2", user_id=user_id, name="Writer")
    threads = ThreadRepo(pool)
    for thread_id, agent_id in (("t1", "agt"), ("t2", "agt2"), ("t3", "agt")):
        threads.insert(
            thread_id=thread_id,
            agent_id=agent_id,
            user_id=user_id,
            channel_type="dashboard",
            session_key=f"sk-{thread_id}",
            title=thread_id,
        )
    return pool, ProjectRepo(pool), threads, user_id


def test_create_list_update_and_unique_names(tmp_path: Path) -> None:
    _pool, projects, _threads, user_id = _setup(tmp_path)
    first = projects.create(owner_user_id=user_id, name="Claw", folder="/tmp/claw")
    projects.create(owner_user_id=user_id, name="Report")
    assert first.project_id.startswith("p")
    assert {row.name for row in projects.list_for_owner(user_id)} == {"Claw", "Report"}
    with pytest.raises(ProjectNameTaken):
        projects.create(owner_user_id=user_id, name="Claw")
    with pytest.raises(ProjectNameTaken):
        projects.update(first.project_id, name="Report")
    renamed = projects.update(first.project_id, name="Claw 2", folder="")
    assert renamed is not None
    assert (renamed.name, renamed.folder) == ("Claw 2", "")
    assert projects.get_for_owner(first.project_id, user_id + 1) is None


def test_threads_join_a_group_across_experts(tmp_path: Path) -> None:
    _pool, projects, threads, user_id = _setup(tmp_path)
    group = projects.create(owner_user_id=user_id, name="Claw")
    threads.set_project("t1", group.project_id)
    threads.set_project("t2", group.project_id)
    listed = threads.list_for_project(project_id=group.project_id, user_id=user_id)
    assert {(row.thread_id, row.agent_id) for row in listed} == {("t1", "agt"), ("t2", "agt2")}
    assert threads.get("t1").project_id == group.project_id  # type: ignore[union-attr]
    assert threads.get("t3").project_id is None  # type: ignore[union-attr]
    # Another user never sees this group's threads.
    assert threads.list_for_project(project_id=group.project_id, user_id=user_id + 1) == []
    threads.set_project("t1", None)
    assert threads.get("t1").project_id is None  # type: ignore[union-attr]


def test_deleting_a_group_keeps_its_threads(tmp_path: Path) -> None:
    _pool, projects, threads, user_id = _setup(tmp_path)
    group = projects.create(owner_user_id=user_id, name="Claw")
    threads.set_project("t1", group.project_id)
    projects.delete(group.project_id)
    assert projects.get(group.project_id) is None
    row = threads.get("t1")
    assert row is not None
    assert row.project_id is None


def test_schema_repair_is_idempotent_and_takes_no_version(tmp_path: Path) -> None:
    """Upstream owns the numbered migrations; groups must not claim one."""
    pool, projects, threads, user_id = _setup(tmp_path)
    group = projects.create(owner_user_id=user_id, name="Claw")
    threads.set_project("t1", group.project_id)
    run_migrations(pool)
    assert threads.get("t1").project_id == group.project_id  # type: ignore[union-attr]
    numbered = sorted(
        int(path.name[:3])
        for path in (Path(migrate_module.__file__).parent / "migrations").glob("[0-9]*.sql")
    )
    with pool.connect() as conn:
        # Groups add no numbered migration: the version is upstream's latest.
        assert conn.execute("SELECT version FROM _schema_version").fetchone()[0] == numbered[-1]
