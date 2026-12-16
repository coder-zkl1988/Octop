"""Conversation groups API: CRUD, linked folders, and filing conversations."""

from __future__ import annotations

from pathlib import Path

import pytest

from tests.support.auth import create_user


@pytest.fixture
async def env(env_with_provider):
    yield env_with_provider


async def _expert(client, auth: dict[str, str], name: str = "group-bot") -> str:
    response = await client.post(
        "/api/agents/from-expert/default", headers=auth, json={"name": name}
    )
    assert response.status_code == 201, response.text
    return response.json()["agent_id"]


async def test_group_crud_and_folder_rules(env, tmp_path: Path) -> None:
    client, _srv, admin_auth = env
    auth = await create_user(client, admin_auth, username="group_owner")
    folder = tmp_path / "Claw"
    folder.mkdir()

    response = await client.post(
        "/api/projects", headers=auth, json={"name": "  Claw  ", "folder": str(folder)}
    )
    assert response.status_code == 201, response.text
    created = response.json()
    assert created["name"] == "Claw"
    assert created["folder"] == folder.resolve().as_posix()
    project_id = created["project_id"]

    response = await client.post("/api/projects", headers=auth, json={"name": "Claw"})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "PROJECT_NAME_TAKEN"

    response = await client.post(
        "/api/projects",
        headers=auth,
        json={"name": "Missing", "folder": str(tmp_path / "nope")},
    )
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "PROJECT_FOLDER_INVALID"

    response = await client.post("/api/projects", headers=auth, json={"name": "   "})
    assert response.status_code == 422

    response = await client.patch(
        f"/api/projects/{project_id}", headers=auth, json={"name": "Claw 2", "folder": ""}
    )
    assert response.status_code == 200, response.text
    assert (response.json()["name"], response.json()["folder"]) == ("Claw 2", "")

    response = await client.get("/api/projects", headers=auth)
    assert [row["project_id"] for row in response.json()] == [project_id]

    response = await client.delete(f"/api/projects/{project_id}", headers=auth)
    assert response.status_code == 204
    response = await client.get("/api/projects", headers=auth)
    assert response.json() == []


async def test_control_plane_folder_is_rejected(env) -> None:
    client, srv, admin_auth = env
    auth = await create_user(client, admin_auth, username="group_guard")
    # The Octop data directory holds the control-plane database.
    target = str(srv.paths.root)
    response = await client.post(
        "/api/projects", headers=auth, json={"name": "Danger", "folder": target}
    )
    assert response.status_code == 400
    assert response.json()["error"]["code"] == "PROJECT_FOLDER_INVALID"


async def test_filing_conversations_into_a_group(env) -> None:
    client, _srv, admin_auth = env
    auth = await create_user(client, admin_auth, username="group_filer")
    other_auth = await create_user(client, admin_auth, username="group_other")
    agent_id = await _expert(client, auth)

    response = await client.post("/api/projects", headers=auth, json={"name": "Report"})
    project_id = response.json()["project_id"]

    response = await client.post(
        f"/api/agents/{agent_id}/threads",
        headers=auth,
        params={"project_id": project_id},
    )
    assert response.status_code == 201, response.text
    filed = response.json()["thread_id"]

    response = await client.post(f"/api/agents/{agent_id}/threads", headers=auth)
    loose = response.json()["thread_id"]

    response = await client.get(f"/api/agents/{agent_id}/threads", headers=auth)
    by_id = {row["thread_id"]: row for row in response.json()}
    assert by_id[filed]["project_id"] == project_id
    assert by_id[loose]["project_id"] is None

    response = await client.patch(
        f"/api/agents/{agent_id}/threads/{loose}",
        headers=auth,
        json={"project_id": project_id},
    )
    assert response.status_code == 200, response.text
    assert response.json()["project_id"] == project_id

    response = await client.get(f"/api/projects/{project_id}/threads", headers=auth)
    assert response.status_code == 200
    assert {row["thread_id"] for row in response.json()} == {filed, loose}
    assert {row["agent_id"] for row in response.json()} == {agent_id}

    response = await client.patch(
        f"/api/agents/{agent_id}/threads/{loose}", headers=auth, json={"project_id": None}
    )
    assert response.json()["project_id"] is None

    # Another user's group can be neither seen nor used.
    response = await client.get(f"/api/projects/{project_id}/threads", headers=other_auth)
    assert response.status_code == 404
    other_agent = await _expert(client, other_auth, name="other-bot")
    response = await client.post(
        f"/api/agents/{other_agent}/threads",
        headers=other_auth,
        params={"project_id": project_id},
    )
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "PROJECT_NOT_FOUND"

    # Deleting the group keeps the conversation.
    await client.delete(f"/api/projects/{project_id}", headers=auth)
    response = await client.get(f"/api/agents/{agent_id}/threads", headers=auth)
    by_id = {row["thread_id"]: row for row in response.json()}
    assert by_id[filed]["project_id"] is None
