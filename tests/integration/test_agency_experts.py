"""Bundled expert creation uses the normal API, workspace and team roster."""

from __future__ import annotations

import asyncio
import json
from typing import Any

from octop.infra.agents.experts.catalog import WORKSPACE_MANIFEST_PATH

ROLE = "agency-marketing-xiaohongshu-operator"


async def test_bundled_preview_install_and_reuse(env_with_provider: Any) -> None:
    client, server, auth = env_with_provider
    listing = await client.get("/api/experts", headers=auth)
    assert listing.status_code == 200
    cards = listing.json()
    assert "default" not in {card["id"] for card in cards}
    card = next(item for item in cards if item["id"] == ROLE)
    assert card["label"]["zh"] == "小红书运营专家"
    assert card["skill_slugs"] == [ROLE, "xhs-operations"]
    assert card["preferred_skills"] == ["plan", "llm-wiki"]
    assert card["icon_url"] == f"/experts/avatars/{ROLE}.webp"
    preview = (await client.get(f"/api/experts/{ROLE}", headers=auth)).json()
    assert card["skill_profile"] == preview["skill_profile"]
    assert card["skill_profile"]["tools"] == ["xhs-ops"]
    assert card["skill_profile"]["optional_skills"] == ["jupyter-live-kernel", "ocr-and-documents"]
    files = {item["name"]: item["content"] for item in preview["file_contents"]}
    assert set(files) == {"SOUL.md", f"skills/{ROLE}/SKILL.md", "skills/xhs-operations/SKILL.md"}
    result = await client.post(f"/api/agents/from-expert/{ROLE}", headers=auth, json={})
    assert result.status_code == 201, result.text
    agent_id = result.json()["agent_id"]
    registry = server.app_runtime.agent_registry
    for _ in range(100):
        if registry.get_row(agent_id).last_state != "starting":
            break
        await asyncio.sleep(0.02)
    response = await client.get(f"/api/agents/{agent_id}/skills", headers=auth)
    assert response.status_code == 200, response.text
    enabled = {item["slug"] for item in response.json() if item["enabled"]}
    assert set(card["skill_slugs"]) <= enabled
    # Reopen the persisted workspace with its configured system_files_path.
    await registry.stop(agent_id)
    workspace = registry.workspace_for_agent(agent_id)
    assert workspace is not None
    for path, text in files.items():
        assert await workspace.aread_text(path) == text
    manifest = json.loads(await workspace.aread_text(WORKSPACE_MANIFEST_PATH))
    assert manifest["id"] == ROLE and manifest["quick_prompts"]
    repeated = await client.post(f"/api/agents/from-expert/{ROLE}", headers=auth, json={})
    assert repeated.json()["agent_id"] == agent_id


async def test_edited_skills_and_team_roster(env_with_provider: Any) -> None:
    client, server, auth = env_with_provider
    edited = await client.post(
        f"/api/agents/from-expert/{ROLE}",
        headers=auth,
        json={
            "name": "Editorial lead",
            "omit_files": ["skills/xhs-operations/SKILL.md"],
            "file_overrides": [{"name": "SOUL.md", "content": "My editorial policy"}],
        },
    )
    assert edited.status_code == 201
    lead = edited.json()["agent_id"]
    peer = await client.post(
        "/api/agents/from-expert/agency-design-image-prompt-engineer",
        headers=auth,
        json={"install_extension": False},
    )
    assert peer.status_code == 201
    members = [lead, peer.json()["agent_id"]]
    saved = await client.post(
        "/api/teams",
        headers=auth,
        json={
            "name": "Content studio",
            "icon_url": "/experts/avatars/team-rednote.webp",
            "member_ids": members,
            "config": {"team_preset": "rednote", "team_auto_member_ids": members[1:]},
            "visibility": "owner",
        },
    )
    assert saved.status_code == 200, saved.text
    team_id = saved.json()["agent_id"]
    roster = (await client.get(f"/api/teams/{team_id}", headers=auth)).json()
    assert roster["member_ids"] == members
    assert roster["icon_url"] == "/experts/avatars/team-rednote.webp"
    rows = (await client.get("/api/agents", headers=auth)).json()
    team = next(row for row in rows if row["agent_id"] == team_id)
    assert team["config"]["team_preset"] == "rednote"
    assert team["config"]["team_auto_member_ids"] == members[1:]
    assert team["member_ids"] == members
    assert all(
        0 < row["created_at"] <= team["created_at"] for row in rows if row["agent_id"] in members
    )
    assert team["is_owner"] and not team["is_shared"]
    welcome = (await client.get(f"/api/agents/{team_id}/chat/welcome", headers=auth)).json()
    assert [c["title"]["zh"] for c in welcome["quick_prompts"]] == [
        "运营简报",
        "封面配图",
    ]
    assert [c["agent_id"] for c in welcome["quick_prompts"]] == members
    # Team presentation leaves the existing expert's own prompt and title alone.
    direct = (await client.get(f"/api/agents/{lead}/chat/welcome", headers=auth)).json()
    assert direct["quick_prompts"][0]["title"]["zh"] == "小红书运营工作台协作"
    await server.app_runtime.agent_registry.stop(lead)
    workspace = server.app_runtime.agent_registry.workspace_for_agent(lead)
    assert await workspace.aread_text("SOUL.md") == "My editorial policy"
    assert not await workspace.aexists("skills/xhs-operations/SKILL.md")
    assert await workspace.aexists(f"skills/{ROLE}/SKILL.md")


async def test_explicit_builtins_stay_within_the_declared_profile(env_with_provider: Any) -> None:
    from octop.infra.agents.builtin_skills import effective_skills_disabled

    client, _server, auth = env_with_provider
    url = "/api/agents/from-expert/agency-finance-invoice-manager"
    denied = await client.post(url, headers=auth, json={"optional_skills": ["imessage"]})
    assert denied.status_code == 400
    for name, selected in (("normal", []), ("office", ["office-documents"])):
        response = await client.post(
            url,
            headers=auth,
            json={"name": name, "optional_skills": selected, "install_extension": False},
        )
        assert response.status_code == 201, response.text
        agent_id = response.json()["agent_id"]
        detail = (await client.get(f"/api/agents/{agent_id}", headers=auth)).json()
        disabled = effective_skills_disabled(detail["config"])
        assert ("office-documents" in disabled) == (not selected)
        assert "imessage" in disabled and "nano-pdf" in disabled
        assert not {"ocr-and-documents", "jupyter-live-kernel"}.intersection(disabled)


async def test_market_profile_preview_matches_installed_files(
    env_with_provider: Any, monkeypatch: Any
) -> None:
    import io
    import zipfile

    from octop.api.routers import experts
    from octop.infra.market import http as market_http
    from octop.infra.market import install

    client, server, auth = env_with_provider
    slug = "karpathy-knowledge-base"
    base = f"/api/experts/hub/{slug}"
    card = {
        "id": slug,
        "slug": slug,
        "label": {"zh": "知识库", "en": "Wiki"},
        "skill_slugs": ["llm-wiki"],
        "skill_count": 1,
        "download_url": market_http.remote_base() + "/wiki.zip",
    }
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w") as z:
        z.writestr("manifest.json", json.dumps(card))
        z.writestr("SOUL.md", "Keep original")
        z.writestr(
            "skills/llm-wiki/SKILL.md", "---\nname: llm-wiki\ndescription: packaged\n---\nMy wiki"
        )
    from octop.infra.agents.experts import composer_files
    from octop.infra.skills.skill_packages import resolve_skill_package

    async def fetch(ref: Any) -> Any:
        return resolve_skill_package(
            slug=ref.name,
            files=[("SKILL.md", f"---\nname: {ref.name}\ndescription: Test\n---\n".encode())],
            source="url",
        )

    monkeypatch.setattr(composer_files, "download_extension", fetch)
    monkeypatch.setattr(experts, "get_market_expert", lambda _slug: card)
    monkeypatch.setattr(install, "get_market_expert", lambda _slug: card)
    monkeypatch.setattr(market_http, "fetch_bytes", lambda _url, **_kw: data.getvalue())
    preview = (await client.get(base, headers=auth)).json()
    assert preview["skill_count"] == 2 and preview["skill_slugs"][0] == "llm-wiki"
    assert preview["skill_profile"]["slug"] in preview["skill_labels"]
    file = preview["file_contents"][0]
    registry = server.app_runtime.agent_registry
    for n in range(2):
        body = {"name": f"Wiki {n}", "optional_skills": ["excalidraw"]}
        if n:
            body["omit_files"] = [file["name"]]
            body["install_extension"] = False
        response = await client.post(base + "/install", headers=auth, json=body)
        assert response.status_code == 201, response.text
        aid = response.json()["agent_id"]
        await registry.stop(aid)
        workspace = registry.workspace_for_agent(aid)
        assert workspace is not None
        assert (await workspace.aread_text("skills/llm-wiki/SKILL.md")).endswith("My wiki")
        assert await workspace.aread_text("SOUL.md") == "Keep original"
        ext = preview["skill_profile"]["extension"]["name"]
        assert await workspace.aexists(f"skills/{ext}/SKILL.md") == (not n)
        assert response.json()["installed_extensions"] == ([] if n else [ext])
        if n:
            assert not await workspace.aexists(file["name"])
        else:
            assert await workspace.aread_text(file["name"]) == file["content"]
        disabled = registry.get_config(aid)["skills_disabled"]
        assert "llm-wiki" not in disabled and "excalidraw" not in disabled


async def test_extension_is_lazy_and_idempotent_on_creation_and_retry(
    app_client: Any, monkeypatch: Any
) -> None:
    from octop.api.routers import skills
    from octop.infra.agents.experts import composer_files
    from octop.infra.skills.skill_packages import resolve_skill_package
    from tests.support.auth import auth_header, bootstrap_admin, seed_openai_provider

    client, server, home = app_client
    await bootstrap_admin(client, home)
    auth = await auth_header(client)
    await seed_openai_provider(client, auth)
    slug = "agency-finance-invoice-manager"
    url = f"/api/agents/from-expert/{slug}"
    calls = []
    offline = True

    async def fetch(ref: Any) -> Any:
        calls.append(ref.name)
        if offline:
            raise TimeoutError
        return resolve_skill_package(
            slug=ref.name,
            files=[
                ("SKILL.md", b"---\nname: ap-processor\ndescription: AP\n---\nContent"),
                ("references/check.md", b"Sample"),
            ],
            source="url",
        )

    monkeypatch.setattr(composer_files, "download_extension", fetch)
    monkeypatch.setattr(skills, "download_extension", fetch)
    assert (await client.get("/api/experts", headers=auth)).status_code == 200
    assert (await client.get(f"/api/experts/{slug}", headers=auth)).status_code == 200
    assert not calls
    response = await client.post(url, headers=auth, json={})
    assert response.status_code == 201
    assert response.json()["extension_errors"] == ["ap-processor"]
    agent_id = response.json()["agent_id"]
    info = (await client.get(f"/api/agents/{agent_id}", headers=auth)).json()
    assert info["expert_extension"]["name"] == "ap-processor"
    assert (await client.post(url, headers=auth, json={})).json()["reused"]
    assert calls == ["ap-processor"]
    registry = server.app_runtime.agent_registry
    for _ in range(150):
        if registry.get_row(agent_id).last_state != "starting":
            break
        await asyncio.sleep(0.02)
    offline = False
    endpoint = f"/api/agents/{agent_id}/skills/expert-extension"
    for expected in (True, False):
        result = await client.post(endpoint, headers=auth)
        assert result.status_code == 200, result.text
        assert result.json() == {"installed": expected, "slug": "ap-processor"}
    assert len(calls) == 2
    files = registry.workspace_for_agent(agent_id)
    assert await files.aread_text("skills/ap-processor/references/check.md") == "Sample"
    assert await files.aexists(f"skills/task-{slug}/SKILL.md")
    enabled = {
        item["slug"]
        for item in (await client.get(f"/api/agents/{agent_id}/skills", headers=auth)).json()
        if item["enabled"]
    }
    assert "ap-processor" in enabled
    created = await client.post(url, headers=auth, json={"name": "Second invoice expert"})
    assert created.json()["installed_extensions"] == ["ap-processor"]
    assert len(calls) == 3
    skipped = await client.post(
        url, headers=auth, json={"name": "Base only", "install_extension": False}
    )
    assert skipped.status_code == 201 and len(calls) == 3
