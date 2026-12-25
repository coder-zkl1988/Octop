"""Opting in to a historical workspace must wait for the server's receipt."""

from __future__ import annotations

from typing import Any

import httpx
import pytest

from octop.infra import cloud_files, local_data


@pytest.mark.asyncio
async def test_local_workspace_stays_local_until_its_upload_is_confirmed(
    env_with_agent: tuple[httpx.AsyncClient, Any, dict[str, str], str],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client, server, auth, agent_id = env_with_agent
    object.__setattr__(server.services.config, "enterprise_backend_url", "https://qa.example")
    registry = server.app_runtime.agent_registry
    row = registry.get_row(agent_id)
    folder = local_data.local_workspace(row, server.services.paths)
    assert folder and folder.resolve().is_relative_to(server.services.paths.root.resolve())
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "owned.txt").write_bytes(b"owned by this member")
    ready = False
    uploaded: list[bytes] = []

    async def request(
        _server: Any, uid: int, method: str, url: str, *, body: Any = None, **kwargs: Any
    ) -> Any:
        assert uid == row.user_id
        if url.endswith("/status"):
            return {
                "cloud": "on",
                "can_upload": True,
                "expert_choice": False,
                "manifest_protocol": 2,
            }
        assert url.endswith("/manifest")
        item = next(x for x in body["files"] if x["path"] == "owned.txt")
        if body["phase"] == "prepare":
            return {"missing_by_kind": {"files": [item["sha256"]], "att": []}}
        assert body["phase"] == "commit"
        return {"committed": ready, "missing": [], "files": len(body["files"])}

    async def upload(*args: Any, content: bytes, **kwargs: Any) -> bytes:
        uploaded.append(content)
        return b""

    monkeypatch.setattr(cloud_files.enterprise_client, "request", request)
    monkeypatch.setattr(cloud_files.enterprise_client, "request_bytes", upload)

    async def cloud_flag() -> bool:
        result = await client.get("/api/local-settings/workspaces", headers=auth)
        return next(
            e["cloud"]
            for folder in result.json()["items"]
            for e in folder["experts"]
            if e["id"] == agent_id
        )

    assert not await cloud_flag()
    assert not uploaded
    path = f"/api/enterprise/files/experts/{agent_id}/location"
    body = {"location": "cloud", "migrate": True}
    failed = await client.put(path, headers=auth, json=body)
    assert failed.status_code == 200, failed.text
    assert failed.json()["error"] == "unconfirmed_upload"
    assert not await cloud_flag()
    assert not cloud_files.load_state(server.services.settings_repo, row.user_id)
    ready = True
    res = await client.put(path, headers=auth, json=body)
    assert res.status_code == 200, res.text
    assert res.json()["location"] == "cloud"
    assert await cloud_flag()
    assert uploaded == [b"owned by this member"] * 2
    assert (folder / "owned.txt").read_bytes() == uploaded[-1]
    assert (
        cloud_files.load_state(server.services.settings_repo, row.user_id)[agent_id]["files"] >= 1
    )
    refused = await client.put(path, headers=auth, json={"location": "local"})
    assert refused.status_code == 403
