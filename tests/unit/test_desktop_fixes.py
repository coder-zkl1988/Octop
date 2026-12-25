"""End-to-end invariants for desktop policy revocation and resource limits."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
from types import SimpleNamespace as NS
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest

from octop.infra import cloud_files as files
from octop.infra import enterprise_wipe as wipe
from octop.infra.enterprise_access import Access, store_access
from octop.infra.errors import OctopError


class Settings(dict[str, str]):
    def set(self, k: str, v: str) -> None:
        self[k] = v

    def delete(self, k: str) -> None:
        self.pop(k, None)


def policy(*grants: str, **fields: Any) -> dict[str, Any]:
    return {"desktop": {"schema": 2, "permissions": list(grants)}, **fields}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "case",
    [
        "cloud_off",
        "quota",
        "unreadable",
        "oversize",
        "too_many",
        "missing_workspace",
        "lost_confirmation",
        "file_changed",
        "changed_in_commit",
        "disabled_unreadable",
        "walk_failed",
        "replaced_command",
        "skip_upload",
        "ok",
    ],
)
async def test_wipe_needs_a_fresh_complete_upload(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, case: str
) -> None:
    root = tmp_path / "ws"
    root.mkdir()
    (root / "test.txt").write_bytes(b"hello")
    settings = Settings(seed="ok")
    user = NS(username="qa@example.test", id=71, permissions=["mobile"], is_admin=False)
    agent = NS(
        agent_id="fake",
        name="qa",
        user_id=71,
        config_json=json.dumps({"storage_location": "cloud"}),
    )
    disabled = NS(agent_id="hidden", name="disabled", user_id=71, config_json=agent.config_json)

    def all_agents(user_id, *, include_disabled):
        assert include_disabled and user_id == 71
        return [agent, disabled] if case == "disabled_unreadable" else [agent]

    app = NS(
        services=NS(
            settings_repo=settings,
            user_repo=MagicMock(),
            agent_repo=NS(list_by_user=all_agents),
            paths=NS(root=tmp_path),
            config=NS(enterprise_backend_url="https://cp.example", database=NS(is_sqlite=True)),
        ),
        app_runtime=NS(agent_registry=NS(list_agents=lambda _: [agent])),
        user_manager=NS(get_by_id=lambda _: user),
    )
    if case == "too_many":
        (root / "2.txt").write_bytes(b"second")
    monkeypatch.setattr(
        files.local_data,
        "local_workspace",
        lambda row, *_: None if case == "missing_workspace" or row is disabled else root,
    )
    if case == "walk_failed":

        def walk(*args, onerror, **kwargs):
            onerror(PermissionError("unreadable directory"))
            return []

        monkeypatch.setattr(files.os, "walk", walk)
    if case == "unreadable":
        monkeypatch.setattr(files, "_sha256", MagicMock(side_effect=OSError()))
    session = {"cookies": "qa"}
    monkeypatch.setenv("OCTOP_DESKTOP_SHELL", "1")
    wipe.mark_owned(app, 71, user.username)
    monkeypatch.setattr(wipe.enterprise_client, "session_entry", lambda *_: session)
    monkeypatch.setattr(wipe.enterprise_device, "is_registered", lambda *_: True)
    monkeypatch.setattr(wipe.enterprise_device, "identity", lambda *_: {"device_id": "local"})
    monkeypatch.setattr(wipe.enterprise_client, "discard_session", lambda *_: False)
    monkeypatch.setattr(wipe.enterprise_gateway, "remove_provider", AsyncMock())
    purge = AsyncMock()
    monkeypatch.setattr(wipe, "_purge", purge)
    stages = []

    async def request(_srv, uid, method, path, *, body=None, **_):
        if path.endswith("/command"):
            return {
                "device_id": "local",
                "status": "wiping",
                "wipe": {
                    "job_id": "wipe_1234" if case == "replaced_command" and stages else "wipe_abcd",
                    "state": "uploading",
                    "upload_first": case != "skip_upload",
                },
            }
        if path.endswith("/status"):
            assert case != "skip_upload"
            return {
                "cloud": "off" if case == "cloud_off" else "on",
                "can_upload": case != "quota",
                "max_files": 1,
                "max_file_bytes": 2 if case == "oversize" else 1024,
                "manifest_protocol": 2,
            }
        if path.endswith("/manifest"):
            stage = body.get("phase")
            stages.append(stage)
            if stage == "prepare":
                return {
                    "committed": False,
                    "missing_by_kind": {"files": [body["files"][0]["sha256"]], "att": []},
                }
            if case == "changed_in_commit":
                (root / "test.txt").write_bytes(b"new data during commit")
            return {"committed": case != "lost_confirmation", "missing": [], "files": 1}
        if path.endswith(":complete"):
            stages.append("ack")
            return {}
        raise AssertionError(path)

    async def upload(*args, **kwargs):
        if case == "file_changed":
            (root / "test.txt").write_bytes(b"changed")
        return b""

    monkeypatch.setattr(wipe.enterprise_client, "request", request)
    monkeypatch.setattr(wipe.enterprise_client, "request_bytes", upload)
    result = await wipe.check(app, 71)
    if case in ("ok", "skip_upload"):
        assert stages == (["ack"] if case == "skip_upload" else ["prepare", "commit", "ack"])
        assert result == "wiping"
        purge.assert_awaited_once()
    else:
        assert (
            result == ("changed" if case == "replaced_command" else "pending")
            and "ack" not in stages
        )
        purge.assert_not_awaited()
        if case not in ("lost_confirmation", "changed_in_commit", "replaced_command"):
            assert "commit" not in stages
    assert (root / "test.txt").is_file()


def test_force_sync_is_member_scoped_and_does_not_migrate_old_experts() -> None:
    store = Settings()
    files.store_status(store, {"cloud": "on", "expert_choice": True})
    store_access(store, 71, policy("experts", locks={"lock.sync_required": True}))
    new = {"storage_location": "local"}
    files.apply_to_new_expert(store, new, user_id=71)
    assert files.is_cloud(new)
    other = {}
    files.apply_to_new_expert(store, other, user_id=72)
    assert not files.is_cloud(other)
    files.store_status(store, {"cloud": "off"})
    with pytest.raises(OctopError):
        files.apply_to_new_expert(store, {}, user_id=71)


def test_legacy_egress_denial_stays_restricted() -> None:
    a = Access(
        policy(
            "terminal",
            "browser",
            "personal_providers",
            "search",
            caps={"cap.net.egress": "deny", "cap.fs": {"access": "read_write"}},
        )
    )
    assert not a.url_allowed("https://example.test")
    assert not a.tool_allowed("execute", {}) and not a.tool_allowed("browser_use", {})
    assert not a.tool_allowed("web_fetch", {"url": "https://example.test"})


class UserPolicies(dict[str, str | None]):
    def merge(self, uid: int, values: dict[str, str | None]) -> None:
        self.update(values)


class Repo:
    def __init__(self) -> None:
        self.rows = UserPolicies()

    def get(self, uid: int, key: str) -> str | None:
        return self.rows.get(key)

    def merge(self, uid: int, values: dict[str, str | None]) -> None:
        self.rows.update(values)


def test_no_backend_is_not_the_same_as_an_inherited_policy() -> None:
    from octop.api.routers.enterprise import _apply_expert_limit
    from octop.infra.users import resource_policy as rp

    repo = Repo()
    app = NS(services=NS(user_policy_repo=repo))

    def change(values):
        _apply_expert_limit(
            app, 7, {"policy": policy("experts", resources={"backend.types": values}, limits={})}
        )

    change(["filesystem"])
    rp.raise_if_backend_types_disallowed(repo, 7, {"type": "filesystem"}, named_kind=lambda _: None)
    change([])
    assert rp.allowed_backend_types_of(repo.get(7, rp.POLICY_ALLOWED_BACKEND_TYPES)) == []
    for current, old in (
        (None, None),
        ({"type": "filesystem"}, None),
        ({"type": "docker"}, {"type": "filesystem"}),
    ):
        with pytest.raises(OctopError):
            rp.raise_if_backend_types_disallowed(
                repo, 7, current, previous=old, named_kind=lambda _: None
            )
    change(None)
    assert rp.allowed_backend_types_of(repo.get(7, rp.POLICY_ALLOWED_BACKEND_TYPES)) is None
    rp.raise_if_backend_types_disallowed(
        repo, 7, {"type": "local_shell"}, named_kind=lambda _: None
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(("minutes", "expected"), [(None, None), (1, 60), (0, 0)])
async def test_zero_task_timeout_never_starts_a_job(minutes, expected):
    from octop.infra.cron.manager import CronManager

    store = Settings()
    store_access(store, 8, policy("tasks"))
    cron = MagicMock()
    cron.get.return_value = NS(user_id=8, task_type="agent", allow_all=False)
    mgr = NS(
        _repos=NS(settings_repo=store, cron_repo=cron),
        _instance_id="qa",
        _running={},
        _task_limits=lambda _: (None, minutes),
        _limit_text=MagicMock(return_value="limit"),
        _execute_claimed=AsyncMock(),
        _finish_one_shot=AsyncMock(),
    )
    await CronManager._run_user_job(mgr, "fixture")
    if minutes == 0:
        cron.claim_run.assert_not_called()
        mgr._execute_claimed.assert_not_awaited()
        assert cron.set_run_status.call_args.kwargs["status"] == "skipped"
        with pytest.raises(OctopError):
            await CronManager._run_user_job(mgr, "fixture", raise_on_error=True)
    else:
        assert mgr._execute_claimed.await_args.kwargs["timeout_seconds"] == expected


@pytest.mark.asyncio
async def test_companion_resume_rechecks_saved_application_scope():
    from octop.infra.control.mobile.companion.hub import CompanionError, NeedsInteraction
    from tests.unit.mobile.test_companion_hub import _hub, _pair, progress_frame, result_frame

    hub = _hub()
    phone, _ = await _pair(hub)
    settings = Settings()
    hub._desktop_settings = settings

    def grant(items):
        store_access(
            settings, 1, policy("mobile", "mobile_tasks", resources={"mobile.apps": items})
        )

    grant(["allowed"])
    initial = asyncio.create_task(
        hub.run_task("Pixel-1", "fixture", task_policy={"targetPackages": ["allowed"]})
    )
    frame = await phone.next_method("agent.execute")
    task_id = frame["params"]["taskId"]
    await hub.handle_message("Pixel-1", phone, progress_frame(task_id, 1, interaction="Continue?"))
    assert isinstance(await asyncio.wait_for(initial, 3), NeedsInteraction)
    grant(["replacement"])
    with pytest.raises(CompanionError):
        await asyncio.wait_for(
            hub.run_task(
                "Pixel-1",
                "fixture",
                session_id=task_id,
                guidance="go",
                task_policy={"targetPackages": ["replacement"]},
            ),
            1,
        )
    grant(["allowed"])
    resumed = asyncio.create_task(
        hub.run_task("Pixel-1", "fixture", session_id=task_id, guidance="go")
    )
    guidance = await phone.next_method("agent.execute")
    assert guidance["params"]["sessionId"] == task_id
    await hub.handle_message("Pixel-1", phone, result_frame(task_id, message="done"))
    assert (await asyncio.wait_for(resumed, 3)).message == "done"


@pytest.mark.asyncio
async def test_mobile_stream_does_not_deliver_an_input_after_revocation(monkeypatch):
    from octop.api.routers.mobile import stream

    kv = Settings()
    server = NS(
        services=NS(settings_repo=kv, config=NS(enterprise_backend_url="https://example.invalid"))
    )
    user = NS(id=74, role="user", is_admin=False, permissions=["mobile", "mobile_adb"])
    store_access(kv, 74, policy("mobile", "mobile_adb"))
    frames = iter(
        [
            {"type": "start", "device": "fake", "codec": "jpeg"},
            {"type": "review-tick"},
            {"type": "stop"},
        ]
    )

    async def receive():
        frame = next(frames)
        if frame["type"] == "review-tick":
            store_access(kv, 74, policy("mobile"))
        return json.dumps(frame)

    ws = NS(
        app=NS(state=NS(octop_server=server)),
        receive_text=receive,
        accept=AsyncMock(),
        close=AsyncMock(),
        application_state=stream.WebSocketState.CONNECTED,
    )
    monkeypatch.setattr(stream, "resolve_request_locale", lambda _: "zh")
    monkeypatch.setattr(stream, "mobile_status", lambda *a, **k: NS(setup_state="ready", ok=True))
    monkeypatch.setattr(stream, "resolve_user_from_token", lambda *_: user)
    for name in ("set_mobile_agent_control", "clear_mobile_agent_control_if_device"):
        monkeypatch.setattr(stream, name, MagicMock())
    monkeypatch.setattr(stream, "_stream_frames", AsyncMock())
    handler = AsyncMock()
    monkeypatch.setattr(stream, "_handle_input", handler)
    await stream.mobile_stream_ws(ws, "fake")
    handler.assert_not_awaited()
    assert ws.close.await_args_list[0].kwargs["code"] == 4003


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("grant", "module"),
    [
        ("terminal", "terminal"),
        ("browser", "browser"),
        ("mobile_adb", "mobile"),
        ("desktop", "desktop"),
    ],
)
async def test_silent_stream_closed_after_revoke(monkeypatch, grant, module):
    from starlette.websockets import WebSocketDisconnect

    from octop.api.common import live_access

    monkeypatch.setattr(live_access, "RECHECK_SECONDS", 0.01)
    settings = Settings()
    server = NS(
        services=NS(
            settings_repo=settings, config=NS(enterprise_backend_url="https://example.test")
        )
    )
    user = NS(id=6, role="user", is_admin=False, permissions=[module])
    store_access(settings, 6, policy(grant, module, caps={"cap.fs": {"access": "read_write"}}))
    gate = live_access.LiveAccess(server, 6, grant, lambda: user)
    entered = asyncio.Event()

    async def receive():
        entered.set()
        await asyncio.Future()

    ws = NS(close=AsyncMock(), receive_text=receive)
    pending = asyncio.create_task(gate.receive_text(ws))
    await asyncio.wait_for(entered.wait(), 1)
    store_access(settings, 6, policy())
    with pytest.raises(WebSocketDisconnect):
        await asyncio.wait_for(pending, 1)
    assert gate.revoked and ws.close.await_args.kwargs["code"] == 4003


def test_skill_permissions_follow_source_and_each_real_slug():
    from octop.api.common.desktop_access import check_operation
    from octop.api.routers.skill_packages import UpdateSkillPackageBody
    from octop.api.routers.skills import CopyPackageSkillsBody, CreateSkillBody, UpdateSkillBody

    spec = policy(
        "skills",
        "skill_install",
        "skill_market",
        "skill_packages",
        resources={"skill.allowlist": ["approved"]},
    )
    spec["desktop"]["skill_install"] = "allowlist"
    access = Access(spec)
    check_operation(access, "skills", "hub_install_skill", "POST", {}, {"skill_name": "approved"})
    check_operation(
        access,
        "skills",
        "update_skill",
        "PUT",
        {"name": "approved"},
        UpdateSkillBody(content="update").model_dump(),
    )
    check_operation(
        access, "skill_packages", "update_package_skill", "PUT", {"slug": "approved"}, {}
    )
    check_operation(
        access,
        "skills",
        "copy_skill_package_to_workspace",
        "POST",
        {"package_id": "p"},
        CopyPackageSkillsBody(skill_slugs=["approved"]).model_dump(),
    )
    for name, params, body in [
        (
            "copy_skill_package_to_workspace",
            {"package_id": "p"},
            CopyPackageSkillsBody(skill_slugs=["approved", "other"]).model_dump(),
        ),
        ("update_skill", {"name": "other"}, {"content": "update"}),
        ("create_skill", {}, CreateSkillBody(name="approved", content="manual").model_dump()),
        ("create_package_skill", {}, {"name": "approved"}),
        ("import_skill_from_url", {}, {"bundle_url": "https://example.org"}),
        ("copy_skill_from_agent", {}, {"slug": "other", "source_agent_id": "a"}),
    ]:
        with pytest.raises(OctopError):
            check_operation(access, "skills", name, "POST", params, body)
    check_operation(
        Access(policy("skill_packages")),
        "skill_packages",
        "update_skill_package",
        "PATCH",
        {"package_id": "p"},
        UpdateSkillPackageBody(name="new").model_dump(),
    )
    spec["desktop"]["skill_install"] = "any"
    check_operation(access, "skills", "create_skill", "POST", {}, {"name": "mine"})
    locked = Access(policy("skills"))
    check_operation(locked, "skills", "enable_skill", "POST", {"name": "existing"}, {})
    with pytest.raises(OctopError):
        check_operation(locked, "skills", "update_skill", "PUT", {"name": "existing"}, {})


@pytest.mark.asyncio
async def test_tray_refresh_does_not_make_other_accounts_owners(monkeypatch):
    import time

    from octop.api.routers import enterprise as router
    from octop.infra import enterprise_client
    from octop.infra import enterprise_gateway as gateway
    from tests.unit.test_enterprise_gateway import CONFIG, MODELS, FakeRepo

    repo = FakeRepo()
    gateway.upsert_provider(repo, CONFIG, 21, MODELS)
    settings = Settings()
    users = [NS(id=i, is_admin=False, permissions=["chat"]) for i in (21, 22)]
    server = NS(
        services=NS(
            settings_repo=settings, provider_repo=repo, config=CONFIG, user_repo=MagicMock()
        ),
        user_manager=NS(
            list=lambda: users, get_by_id=lambda uid: next(user for user in users if user.id == uid)
        ),
        _enterprise_auth_sessions={u.id: {"cookies": "synthetic"} for u in users},
        _enterprise_refreshed={21: time.monotonic()},
    )
    original = gateway.managed_row(repo).api_key
    refresh = AsyncMock()
    monkeypatch.setattr(router, "_snapshot", refresh)
    monkeypatch.setattr(router, "is_registered", lambda *_: True)

    async def request(server, uid, method, path, **kwargs):
        assert uid == 22
        if path == "/desktop/v1/me":
            return {"member": {"id": "member22"}}
        if path == "/desktop/v1/policy":
            return {"policy": policy("skills", limits={}, resources={})}
        raise AssertionError("Unexpected process-wide side effect: " + path)

    monkeypatch.setattr(router, "_upstream", request)
    await router._refresh_background(server)
    refresh.assert_not_awaited()
    assert gateway.owner_user_id(gateway.managed_row(repo)) == 21
    assert gateway.managed_row(repo).api_key == original
    assert users[1].permissions == ["skills"]
    assert enterprise_client.foreground_id(server) == 21
    await gateway.sync_provider(server, 22, policy={"policy": policy("chat")})
    assert gateway.owner_user_id(gateway.managed_row(repo)) == 21


@pytest.mark.asyncio
async def test_delayed_gateway_refresh_cannot_replace_new_login(monkeypatch):
    from octop.infra import enterprise_client
    from octop.infra import enterprise_gateway as gateway
    from tests.unit.test_enterprise_gateway import CONFIG, MODELS, FakeRepo

    repo = FakeRepo()
    app = NS(
        services=NS(provider_repo=repo, config=CONFIG, settings_repo=Settings()),
        _enterprise_auth_sessions={7: {"cookies": "first"}, 8: {"cookies": "second"}},
    )
    enterprise_client.set_foreground(app, 7)
    ready = asyncio.Event()
    finish = asyncio.Event()

    async def grant(server, uid, force):
        ready.set()
        await finish.wait()
        return gateway.GatewayGrant("mock", "http://localhost", MODELS, 0)

    monkeypatch.setattr(gateway, "grant_for", grant)
    task = asyncio.create_task(
        gateway.sync_provider(app, 7, policy={"policy": policy("model_chat")})
    )
    await asyncio.wait_for(ready.wait(), 2)
    enterprise_client.set_foreground(app, 8)
    gateway.upsert_provider(repo, CONFIG, 8, MODELS[:1])
    key = gateway.managed_row(repo).api_key
    finish.set()
    await task
    assert gateway.owner_user_id(gateway.managed_row(repo)) == 8
    assert gateway.managed_row(repo).api_key == key
    restored = NS(services=app.services)
    assert enterprise_client.foreground_id(restored) == 8
    assert enterprise_client.discard_session(app, 7, app._enterprise_auth_sessions[7], "first")
    assert enterprise_client.foreground_id(app) == 8
    assert enterprise_client.discard_session(app, 8, app._enterprise_auth_sessions[8], "second")
    assert enterprise_client.foreground_id(app) == 0


@pytest.mark.asyncio
async def test_failed_old_grant_cannot_remove_a_new_login(monkeypatch):
    from octop.infra import enterprise_client
    from octop.infra import enterprise_gateway as gateway
    from octop.infra.errors import ErrorCode
    from tests.unit.test_enterprise_gateway import CONFIG, MODELS, FakeRepo

    repo = FakeRepo()
    app = NS(
        services=NS(provider_repo=repo, config=CONFIG, settings_repo=Settings()),
        _enterprise_auth_sessions={7: {"cookies": "first"}},
    )
    enterprise_client.set_foreground(app, 7)

    async def old_response(*args, **kwargs):
        app._enterprise_auth_sessions[7] = {"cookies": "newer"}
        gateway.upsert_provider(repo, CONFIG, 7, MODELS)
        raise OctopError(ErrorCode.FORBIDDEN, "withdrawn session", status=403)

    monkeypatch.setattr(gateway, "grant_for", old_response)
    await gateway.sync_provider(app, 7, policy={"policy": policy("model_chat")})
    assert gateway.owner_user_id(gateway.managed_row(repo)) == 7


@pytest.mark.asyncio
async def test_switch_releases_credentials_and_preserves_per_member_security_hits(monkeypatch):
    import os

    from octop.api.routers import auth
    from octop.infra import (
        enterprise_channels,
        enterprise_client,
        enterprise_env,
        enterprise_security,
    )
    from octop.infra import enterprise_gateway as gateway

    settings = Settings()
    sandbox = MagicMock()
    sandbox.get_by_name.return_value = NS(id=33, enabled=True)
    app = NS(
        services=NS(settings_repo=settings, storage_backend_repo=sandbox, user_repo=MagicMock()),
        _enterprise_auth_sessions={7: {"cookies": "first"}},
    )
    enterprise_client.set_foreground(app, 7)
    monkeypatch.setenv("QA_MANAGED_VALUE", "before")
    app._enterprise_env = enterprise_env.apply(
        settings, [{"name": "QA_MANAGED_VALUE", "value": "owned"}], {}
    )
    enterprise_security.add_hits(settings, {"first": 5})
    settings.set("enterprise.backup", '{"enabled":true}')
    monkeypatch.setattr(gateway, "remove_provider", AsyncMock())
    monkeypatch.setattr(enterprise_channels, "reconcile", AsyncMock())
    monkeypatch.setattr(auth, "reset_identity", MagicMock())
    monkeypatch.setattr(auth, "persist_session", MagicMock())
    await auth._select_enterprise_session(app, NS(id=8), {"cookies": "second"}, policy("skills"))
    assert enterprise_client.foreground_id(app) == 8
    assert "QA_MANAGED_VALUE" not in os.environ and not enterprise_env.managed_names(settings)
    assert "_enterprise_env" not in app.__dict__
    sandbox.update.assert_called_once_with(33, enabled=False)
    assert settings.get("enterprise.backup") == "{}"
    assert enterprise_security.take_hits(settings) == {}
    enterprise_client.set_foreground(app, 7)
    assert enterprise_security.take_hits(settings) == {"first": 5}
