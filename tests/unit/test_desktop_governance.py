"""Tests for the managed desktop contract, independent of any live control plane."""

from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest
from octop_harness.security.models import SecurityPolicy

from octop.api.common.desktop_access import check_operation
from octop.api.routers.enterprise import _apply_expert_limit, _policy_payload
from octop.infra.enterprise_access import Access, domain_allowed, load_access, store_access
from octop.infra.enterprise_policy import enterprise_policy_permissions
from octop.infra.enterprise_security import apply_floor, for_member
from octop.infra.errors import OctopError
from octop.infra.users.groups import GroupAccess


class KV:
    def __init__(self) -> None:
        self.rows: dict[str, str] = {}

    def set(self, k: str, v: str) -> None:
        self.rows[k] = v

    def get(self, k: str) -> str | None:
        return self.rows.get(k)

    def delete(self, k: str) -> None:
        self.rows.pop(k, None)


def managed(*permissions: str, **policy: Any) -> Access:
    return Access({"desktop": {"schema": 2, "permissions": list(permissions)}, **policy})


def test_snapshot_and_service_are_identical_and_cannot_grant_machine_admin() -> None:
    raw = {
        "policy": {
            "modules": {"mobile": "allow", "skills": "allow"},
            "desktop": {
                "schema": 2,
                "permissions": [
                    "mobile",
                    "mobile_view",
                    "users",
                    "plugins",
                    "app_config",
                    "plugin_app:my-app:main",
                ],
            },
            "locks": {
                "lock.hitl": {"enabled": True, "scope": "high_risk"},
                "lock.sync_required": True,
                "lock.pii_redact": False,
                "lock.tool_guard": "strict",
            },
        }
    }
    view = _policy_payload(raw, updated_at="now")
    assert (
        view["permissions"]
        == enterprise_policy_permissions(raw)
        == ["mobile", "mobile_view", "plugin_app:my-app:main"]
    )
    assert view["syncLocked"] and view["toolApprovalForced"] and view["approvalMode"] == "high_risk"
    assert not view["piiRedaction"] and view["toolGuard"] == "strict"
    assert not next(i["allowed"] for i in view["capabilities"] if i["key"] == "adb")
    assert (
        enterprise_policy_permissions({"desktop": {"schema": 999, "permissions": ["mobile"]}}) == []
    )


@pytest.mark.parametrize(
    ("area", "action", "key"),
    [
        ("cron", "create_cron", "tasks"),
        ("cron", "run_now", "tasks"),
        ("workspace_git", "workspace_git_commit", "workspace_git"),
        ("agent_mcp", "agent_mcp_post", "agent_mcp"),
        ("projects", "create_project", "projects"),
        ("mobile.status", "get_mobile_status", "mobile_adb"),
        ("local_settings", "export_my_data", "data_export"),
        ("mobile.companion", "get_companion_snapshot", "mobile_view"),
        ("mobile.companion", "approve_pair_request", "mobile_pair"),
        ("mobile.companion", "put_companion_settings", "mobile_control"),
        ("connectors", "put_custom_mcp", "connector_custom"),
        ("providers", "admin_create_provider", "personal_providers"),
        ("computer_use", "request_permissions", "computer_use"),
        ("teams", "create_team", "teams"),
        ("memory_portable", "pack_agent_memory", "memory_transfer"),
        ("proactive_care", "get_proactive_care_config", "proactive_care"),
        ("channels", "create_channel", "channel_config"),
        ("agent_tools", "put_tool_settings", "tools"),
    ],
)
def test_operations_require_their_own_grants(area: str, action: str, key: str) -> None:
    args = (area, action, "POST", {}, {})
    with pytest.raises(OctopError):
        check_operation(managed("experts", "mobile", "connector_enabled"), *args)
    check_operation(
        managed(
            "experts", "mobile", "connector_enabled", key, caps={"cap.fs": {"access": "read_write"}}
        ),
        *args,
    )


def test_limited_catalog_grants_do_not_give_management_rights() -> None:
    access = managed("skill_packages_use", "knowledge_bases_private")
    assert enterprise_policy_permissions(access.policy) == [
        "knowledge_bases_private",
        "skill_packages_use",
    ]
    check_operation(access, "skill_packages", "list_skill_packages", "GET", {}, {})
    check_operation(
        access, "skills", "replace_skill_package_mounts", "PUT", {}, {"package_ids": ["p"]}
    )
    for action, method in [("create_skill_package", "POST"), ("export_skill_package", "GET")]:
        with pytest.raises(OctopError):
            check_operation(access, "skill_packages", action, method, {}, {})
    with pytest.raises(OctopError):
        check_operation(managed(), "skills", "replace_skill_package_mounts", "PUT", {}, {})


def test_skill_installation_and_sources() -> None:
    with pytest.raises(OctopError):
        check_operation(
            managed("skills"), "skills", "hub_install_skill", "POST", {}, {"skill_name": "ok"}
        )
    access = managed(
        "skills", "skill_install", "skill_market", resources={"skill.allowlist": ["ok"]}
    )
    access.policy["desktop"]["skill_install"] = "allowlist"
    check_operation(access, "skills", "hub_install_skill", "POST", {}, {"skill_name": "ok"})
    with pytest.raises(OctopError):
        check_operation(access, "skills", "hub_install_skill", "POST", {}, {"skill_name": "other"})
    with pytest.raises(OctopError):
        check_operation(
            access,
            "skills",
            "import_skill_from_url",
            "POST",
            {},
            {"bundle_url": "https://example.org"},
        )
    access.policy["desktop"]["skill_install"] = "any"
    check_operation(
        access, "skills", "import_skill_from_url", "POST", {}, {"bundle_url": "https://example.org"}
    )


def test_floors_and_tool_authorization_apply_to_the_correct_member() -> None:
    kv = KV()
    policy = managed(
        "terminal",
        "mobile",
        "browser",
        "workspace_git",
        caps={
            "cap.fs": {"access": "read"},
            "cap.net.egress": {"enabled": True, "domains": ["*.example.org"]},
        },
        locks={
            "lock.hitl": {"enabled": True, "scope": "all"},
            "lock.tool_guard": "strict",
            "lock.pii_redact": True,
            "lock.sync_required": True,
        },
    )
    store_access(kv, 12, policy.policy)
    assert load_access(kv, 13) is None
    view = apply_floor(SecurityPolicy.defaults(), for_member(kv, 12)).to_dict()
    assert view["hitl"]["enabled"] and view["tool_guard"]["mode"] in {"require_approval", "block"}
    assert view["pii"]["enabled"] and view["filesystem"]["rules"][0]["operations"] == ["write"]
    assert policy.tool_allowed("read_file", {})
    for tool in (
        "write_file",
        "delete",
        "bash",
        "task",
        "mobile_tap",
        "browser_use",
        "write_env_file",
    ):
        assert not policy.tool_allowed(tool, {})
    assert policy.tool_allowed("web_fetch", {"url": "https://help.example.org/guide"})
    assert not policy.tool_allowed("web_fetch", {"url": "https://notexample.org/guide"})
    assert not domain_allowed("https://example.org.other.test", ["example.org"])
    with pytest.raises(OctopError):
        check_operation(policy, "workspace", "write_file", "PUT", {}, {})
    with pytest.raises(OctopError):
        check_operation(policy, "cloud_files", "set_location", "PUT", {}, {"location": "local"})


def test_group_filters_apply_before_ownership_and_registry_defaults() -> None:
    kv = KV()
    rule = managed(
        "connector_enabled", resources={"model.allowlist": ["a"], "connector.allowlist": ["caldav"]}
    )
    rule.policy["desktop"]["blocked"] = {"expert": ["hidden"]}
    store_access(kv, 7, rule.policy)
    repos = MagicMock(settings_repo=kv)
    repos.resource_group_grant_repo.group_ids.return_value = set()
    repos.resource_group_grant_repo.group_ids_by_resource.return_value = {}
    guard = GroupAccess(repos)
    assert not guard.allows(
        user_id=7, is_admin=False, resource_type="expert", resource_key="hidden", is_owner=True
    )
    assert guard.filter_rows(
        ["enterprise/a", "enterprise/b", "personal/c"],
        user_id=7,
        is_admin=False,
        resource_type="model",
        key_of=str,
        is_owner=lambda _: True,
    ) == ["enterprise/a"]
    assert guard.filter_rows(
        ["enterprise/a", "enterprise/b", "personal/c"],
        user_id=8,
        is_admin=False,
        resource_type="model",
        key_of=str,
        is_owner=lambda _: True,
    ) == ["enterprise/a", "enterprise/b", "personal/c"]
    assert rule.connector("caldav") and not rule.connector("custom_mcp")
    assert "secret" not in json.dumps(kv.rows)


def test_role_backend_allowlist_and_token_quota_follow_grants() -> None:
    repo = MagicMock()
    repo.get.return_value = None
    server = SimpleNamespace(services=SimpleNamespace(user_policy_repo=repo))
    policy = managed(resources={"backend.types": ["filesystem"]}, limits={"token_quota": 6500})
    policy.policy["desktop"]["default_backend_type"] = "filesystem"
    _apply_expert_limit(server, 7, {"policy": policy.policy})
    repo.merge.assert_any_call(7, {"token_quota": "6500"})
    repo.merge.assert_any_call(7, {"allowed_backend_types": "filesystem"})
    repo.merge.assert_any_call(7, {"default_backend_type": "filesystem"})


@pytest.mark.asyncio
async def test_wipe_requires_registered_owner_and_success_before_receipt(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from octop.infra import enterprise_wipe as wipe

    user = SimpleNamespace(is_admin=False, id=7, username="u@test.local", permissions=["tools"])
    kv = KV()
    config = SimpleNamespace(
        enterprise_backend_url="https://enterprise.test", database=SimpleNamespace(is_sqlite=True)
    )
    app = SimpleNamespace(
        services=SimpleNamespace(settings_repo=kv, user_repo=MagicMock(), config=config),
        user_manager=SimpleNamespace(get_by_id=lambda _: user),
    )
    monkeypatch.setenv("OCTOP_DESKTOP_SHELL", "1")
    session = {"cookies": "test-only"}
    monkeypatch.setattr(wipe.enterprise_client, "session_entry", lambda *_: session)
    monkeypatch.setattr(wipe.enterprise_device, "identity", lambda *_: {"device_id": "mine"})
    monkeypatch.setattr(wipe.enterprise_device, "is_registered", lambda *_: True)
    command = {
        "device_id": "foreign",
        "status": "wiping",
        "wipe": {"job_id": "wipe_abcd", "state": "uploading", "upload_first": True},
    }
    request = AsyncMock(return_value=command)
    monkeypatch.setattr(wipe.enterprise_client, "request", request)
    monkeypatch.setattr(wipe.enterprise_client, "discard_session", lambda *_: False)
    monkeypatch.setattr(wipe.enterprise_gateway, "remove_provider", AsyncMock())
    purge = AsyncMock()
    monkeypatch.setattr(wipe, "_purge", purge)
    with pytest.raises(OctopError):
        await wipe.check(app, 7)
    assert user.permissions == ["tools"]
    command["device_id"] = "mine"
    assert await wipe.check(app, 7) == "unmanaged"
    wipe.mark_owned(app, 7, user.username)
    monkeypatch.setattr(wipe.cloud_files, "sync_all", AsyncMock(return_value={"pending": 1}))
    assert await wipe.check(app, 7) == "pending"
    assert purge.await_count == 0
    monkeypatch.setattr(
        wipe.cloud_files, "sync_all", AsyncMock(return_value={"pending": 0, "verified": True})
    )
    assert await wipe.check(app, 7) == "wiping"
    purge.assert_awaited_once_with(app, 7, user)
    request.assert_awaited_with(app, 7, "POST", "/desktop/v1/wipe/wipe_abcd:complete", body={})


@pytest.mark.asyncio
async def test_bot_binding_enforces_member_and_role_and_drops_secrets_on_revocation(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import base64
    import secrets

    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
    from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    from octop.infra import enterprise_channels as bots
    from octop.infra.enterprise_device import identity
    from octop.infra.gateway.gateway import Gateway

    def encode(b: bytes) -> str:
        return base64.urlsafe_b64encode(b).decode()

    kv = KV()
    repo = MagicMock()
    repo.get.return_value = None
    gateway = MagicMock(spec=Gateway)
    gateway.get_channel.return_value = None
    bot = {"id": "im_a", "app_id": "account", "name": "internal", "kind": "feishu", "revision": "1"}
    services = SimpleNamespace(
        settings_repo=kv,
        config=SimpleNamespace(enterprise_backend_url="https://example.test"),
        repos=SimpleNamespace(channel_repo=repo),
    )
    registry = MagicMock()
    registry.get_row.return_value = SimpleNamespace(user_id=7)
    server = SimpleNamespace(
        services=services, app_runtime=SimpleNamespace(agent_registry=registry, gateway=gateway)
    )
    spec = managed("channels", "channel_config", resources={"channel.allowlist": []})
    spec.policy["desktop"]["channels"] = [bot]
    store_access(kv, 7, spec.policy)
    with pytest.raises(OctopError):
        await bots.bind(server, 7, "im_a", "agent")
    spec.policy["resources"]["channel.allowlist"] = ["im_a"]
    store_access(kv, 7, spec.policy)
    with pytest.raises(OctopError):
        await bots.bind(server, 8, "im_a", "agent")
    private = X25519PrivateKey.generate()
    public = X25519PublicKey.from_public_bytes(
        base64.urlsafe_b64decode(identity(server, 7)["public_key"] + "==")
    )
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"tabby-device-key").derive(
        private.exchange(public)
    )
    nonce = secrets.token_bytes(12)
    raw = secrets.token_hex(12)
    payload = {
        "channel_id": "im_a",
        "nonce": encode(nonce),
        "ephemeral_public_key": encode(private.public_key().public_bytes_raw()),
        "ciphertext": encode(ChaCha20Poly1305(key).encrypt(nonce, raw.encode(), None)),
    }
    monkeypatch.setattr(bots.enterprise_client, "request", AsyncMock(return_value=payload))
    await bots.bind(server, 7, "im_a", "agent")
    stored = gateway.create_channel.await_args.args[0]
    assert stored.channel_id == "im_a" and stored.config == {"managed_by": "enterprise"}
    assert gateway.configure_enterprise_channel.await_args.args[-1]["app_secret"] == raw
    repo.list_all.return_value = [
        SimpleNamespace(user_id=7, channel_id="im_a", enabled=True, kind="feishu")
    ]
    store_access(kv, 7, managed().policy)
    await bots.reconcile(server, 7)
    gateway.configure_enterprise_channel.assert_awaited_with(7, "im_a", None, None)


def test_enterprise_decision_model_is_scoped_and_does_not_use_personal_keys() -> None:
    from octop.infra.enterprise_gateway import decision_config

    kv = KV()
    repo = MagicMock()
    repo.get_by_name.return_value = SimpleNamespace(
        enabled=True,
        name="enterprise",
        base_url="http://127.0.0.1:1234/v1",
        extra_json=json.dumps({"integration": "enterprise_gateway", "user_id": 12}),
        api_key="test",
        get_models=lambda: [
            {"id": "chat", "task": "chat"},
            {"id": "decision-A", "task": "decision"},
        ],
    )
    repos = SimpleNamespace(settings_repo=kv, provider_repo=repo)
    local = MagicMock()
    access = managed("model_decision", resources={"model.allowlist": ["chat", "decision-A"]})
    for uid in (12, 16):
        store_access(kv, uid, access.policy)
    config = decision_config(repos, 12, local)
    assert config.model == "decision-A" and config.endpoint.endswith("/decisions")
    assert decision_config(repos, 16, local) is None
    store_access(kv, 12, managed().policy)
    assert decision_config(repos, 12, local) is None
    local.harness_config.assert_not_called()


def test_managed_providers_are_distinct_from_personal_credentials() -> None:
    from octop.api.common.desktop_access import protect_managed_providers

    managed_row = SimpleNamespace(
        id=4, extra_json=json.dumps({"integration": "enterprise_gateway", "user_id": 1})
    )
    repo = MagicMock()
    repo.get_by_name.return_value = managed_row
    server = SimpleNamespace(services=SimpleNamespace(voice_provider_repo=repo, provider_repo=repo))
    for area in ("voice", "providers", "decision"):
        with pytest.raises(OctopError):
            protect_managed_providers(server, area, {"provider_id": "4"}, {})
        with pytest.raises(OctopError):
            protect_managed_providers(server, area, {}, {"services": [{"source_provider_id": 4}]})
        protect_managed_providers(server, area, {"provider_id": 5}, {})
    for area in ("decision", "media_generation", "search"):
        with pytest.raises(OctopError):
            check_operation(
                managed("model_decision", "model_generation", "search"),
                area,
                "test",
                "POST",
                {},
                {"provider": {"api_key": "example"}},
            )
        with pytest.raises(OctopError):
            check_operation(
                managed(
                    "personal_providers",
                    caps={"cap.net.egress": {"enabled": True, "domains": ["example.org"]}},
                ),
                area,
                "test",
                "POST",
                {},
                {"services": [{"endpoint": "https://other.example.net/"}]},
            )


def test_onnx_settings_and_knowledge_downloads_obey_the_same_allowlist() -> None:
    role = managed("onnx_models", resources={"model.local.allowlist": ["ok"]})
    for area, action in [
        ("onnx_models", "put_config"),
        ("onnx_models", "post_download"),
        ("knowledge_bases", "activate_onnx_service"),
    ]:
        with pytest.raises(OctopError):
            check_operation(role, area, action, "POST", {}, {"enabled": True, "model": "hidden"})
        check_operation(role, area, action, "POST", {}, {"enabled": True, "model": "ok"})
    with pytest.raises(OctopError):
        check_operation(
            managed("knowledge_settings"),
            "knowledge_bases",
            "start_onnx_download",
            "POST",
            {},
            {"model": "ok"},
        )


def test_scope_applies_to_knowledge_and_owned_experts_as_well_as_shared_rows() -> None:
    from octop.infra.knowledge.service import KnowledgeService
    from octop.infra.users.access import user_may_access_agent

    kv = KV()
    access = managed("knowledge_bases", "experts")
    access.policy["desktop"]["blocked"] = {"knowledge_base": ["hidden"], "expert": ["owned"]}
    store_access(kv, 7, access.policy)
    repos = MagicMock(settings_repo=kv)
    hidden = SimpleNamespace(id="hidden", owner_user_id=7)
    visible = SimpleNamespace(id="visible", owner_user_id=7)
    repos.knowledge_repo.list_visible.return_value = [hidden, visible]
    knowledge = KnowledgeService(repos)
    assert knowledge.list_visible_bases(actor_user_id=7) == [visible]
    with pytest.raises(PermissionError):
        knowledge.get_readable_base("hidden", actor_user_id=7)
    assert not user_may_access_agent(
        SimpleNamespace(user_id=7, agent_id="owned"),
        SimpleNamespace(id=7, is_admin=False),
        repos=repos,
    )


def test_session_termination_clears_local_authorization_without_touching_another_member() -> None:
    from octop.infra.enterprise_client import discard_session

    kv = KV()
    for uid in (1, 2):
        store_access(kv, uid, managed("tools").policy)
    current = SimpleNamespace(id=1, is_admin=False, permissions=["tools"])
    entry = {"cookies": "old"}
    app = SimpleNamespace(
        _enterprise_auth_sessions={1: entry},
        user_manager=SimpleNamespace(get_by_id=lambda _: current),
        services=SimpleNamespace(settings_repo=kv, user_repo=MagicMock()),
    )
    assert not discard_session(app, 1, {"cookies": "old"}, "old")
    assert current.permissions == ["tools"]
    assert discard_session(app, 1, entry, "old")
    assert current.permissions == []
    assert not load_access(kv, 1).tool_allowed("any_tool", {})
    assert load_access(kv, 2).has("tools")


@pytest.mark.asyncio
async def test_enterprise_tools_recheck_catalog_owner_and_revoke_before_execution(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from octop.infra.agents import enterprise_models as em
    from octop.infra.agents.providers.turn_access import turn_model_access

    kv = KV()
    cfg = managed(
        "model_generation",
        "search",
        resources={"model.allowlist": ["img", "film", "lookup"]},
        caps={"cap.fs": {"access": "read_write"}},
    )
    cfg.policy["desktop"]["catalog"] = {
        "models": [
            {"alias": "img", "kind": "image"},
            {"alias": "film", "kind": "video"},
            {"alias": "lookup", "kind": "search"},
        ]
    }
    store_access(kv, 7, cfg.policy)
    provider = MagicMock()
    provider.get_by_name.return_value = SimpleNamespace(
        enabled=True,
        name="enterprise",
        base_url="http://127.0.0.1:18080/api/internal/enterprise/gateway/v1",
        extra_json=json.dumps({"integration": "enterprise_gateway", "user_id": 7}),
        api_key="synthetic",
    )
    repos = SimpleNamespace(settings_repo=kv, provider_repo=provider)
    ws = SimpleNamespace(aupload_bytes=AsyncMock())
    tools = {t.name: t for t in em.build_tools(repos, 7, "qa", ws)}
    responses = [
        {"data": [{"b64_json": "cG5n"}]},
        {"id": "t1", "model": "film", "status": "queued"},
        {"results": [{"title": "test"}]},
    ]
    fake = AsyncMock(side_effect=responses)
    monkeypatch.setattr(em, "_invoke", fake)
    assert (await tools["enterprise_image"].ainvoke({"prompt": "qa"})).endswith(".png")
    assert ws.aupload_bytes.await_args.args[1] == b"png"
    assert "queued" in await tools["enterprise_video"].ainvoke({"prompt": "qa"})
    assert "test" in await tools["enterprise_search"].ainvoke({"query": "test"})
    with turn_model_access(5, is_admin=False):
        assert "owner" in await tools["enterprise_search"].ainvoke({"query": "test"})
    store_access(kv, 7, managed().policy)
    assert "unavailable" in await tools["enterprise_image"].ainvoke({"prompt": "qa"})
    assert fake.await_count == 3


@pytest.mark.asyncio
async def test_desktop_tray_refresh_without_an_open_dashboard(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from octop.api.routers import enterprise

    app = SimpleNamespace(
        services=SimpleNamespace(settings_repo=KV()),
        user_manager=SimpleNamespace(
            list=lambda: [
                SimpleNamespace(id=1, is_admin=True),
                SimpleNamespace(id=2, is_admin=False),
                SimpleNamespace(id=3, is_admin=False),
            ]
        ),
        _enterprise_auth_sessions={2: {"cookies": "synthetic"}},
    )
    fetch = AsyncMock()
    monkeypatch.setattr(enterprise, "_snapshot", fetch)
    await enterprise._refresh_background(app)
    fetch.assert_awaited_once_with(app, 2)


@pytest.mark.asyncio
async def test_wipe_receipt_retry_does_not_delete_again(monkeypatch: pytest.MonkeyPatch) -> None:
    from octop.infra import enterprise_wipe as wipe

    store = KV()
    app = SimpleNamespace(
        services=SimpleNamespace(settings_repo=store),
        user_manager=SimpleNamespace(get_by_id=lambda _: None),
    )
    store.set(wipe._PENDING, json.dumps({"wipe_abc": {"user_id": 2, "device_id": "bound"}}))
    monkeypatch.setattr(wipe.enterprise_device, "is_registered", lambda *_: True)
    monkeypatch.setattr(wipe.enterprise_device, "identity", lambda *_: {"device_id": "bound"})
    monkeypatch.setattr(wipe.enterprise_client, "session_entry", lambda *_: {"cookies": "qa"})
    monkeypatch.setattr(wipe.enterprise_client, "discard_session", lambda *_: False)
    send = AsyncMock()
    delete = AsyncMock()
    monkeypatch.setattr(wipe.enterprise_client, "request", send)
    monkeypatch.setattr(wipe, "_purge", delete)
    await wipe.retry_receipts(app)
    await wipe.retry_receipts(app)
    send.assert_awaited_once_with(app, 2, "POST", "/desktop/v1/wipe/wipe_abc:complete", body={})
    delete.assert_not_awaited()
    assert not wipe._pending(app)


def test_allowed_channel_types_cover_pairing_and_existing_instances() -> None:
    access = managed("channels", "channel_config", resources={"channel.types": ["wecom"]})
    assert access.channel("wecom", "id") and not access.channel("qq", "id")
    check_operation(access, "channels", "wecom_qrcode_generate", "POST", {}, {})
    for name, body in [
        ("dingtalk_qrcode_generate", {}),
        ("create_channel", {"kind": "qq"}),
        ("probe_channel_config", {"kind": "slack"}),
    ]:
        with pytest.raises(OctopError):
            check_operation(access, "channels", name, "POST", {}, body)
    access.policy["resources"]["channel.allowlist"] = ["im_first"]
    assert access.channel("wecom", "im_first") and not access.channel("wecom", "im_second")
    with pytest.raises(OctopError):
        check_operation(
            access,
            "channels",
            "patch_channel",
            "PATCH",
            {"channel_id": "im_first"},
            {"config": {"token": "example"}},
        )


def test_channel_envelopes_cover_the_official_adapter_catalog() -> None:
    from octop.infra.enterprise_channels import channel_config
    from octop.infra.gateway.channels.catalog import CATALOG

    for kind, fields in CATALOG["fields"].items():
        values = {f["name"]: "qa" for f in fields if f.get("required")}
        if kind == "whatsapp":
            values.update(access_token="qa", phone_number_id="1")
        if kind == "mqtt":
            values.update(host="broker.example", port="1883")
        if kind == "octopbot":
            values.update(api_base_url="https://example.test")
        packet = "im-v2:" + json.dumps({"kind": kind, "config": values})
        opened = channel_config(kind, None, packet)
        assert values.keys() <= opened.keys()
        with pytest.raises(OctopError):
            channel_config("unknown", None, packet)
    assert channel_config("feishu", "app", "legacy") == {"app_id": "app", "app_secret": "legacy"}
    with pytest.raises(OctopError):
        channel_config(
            "telegram", None, 'im-v2:{"kind":"telegram","config":{"unexpected":"secret"}}'
        )
