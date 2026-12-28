"""Additional member checks for a managed desktop, after identifying the local user.

Use the resolved endpoint, never the spelling of an incoming URL. The original
Octop role, object ownership, licence and group checks still run afterwards.
"""

from __future__ import annotations

from typing import Any

from fastapi import Request

from octop.infra.enterprise_access import Access, access_for, deny

_MODULES = {
    "cron": "tasks",
    "managed": "managed_agents",
    "agent_mcp": "agent_mcp",
    "acp": "acp",
    "workspace_git": "workspace_git",
    "projects": "projects",
    "mobile.install": "mobile_adb",
    "mobile.status": "mobile_adb",
    "computer_use": "computer_use",
    "cloud": "cloud",
    "memory_portable": "memory_transfer",
    "memory_storage": "memory",
    "proactive_care": "proactive_care",
    "memory": "memory",
    "memory_sharing": "memory_sharing",
    "subagents": "subagents",
    "mbti": "mbti",
    "envs": "envs",
    "usage": "token_usage",
}
_ACTIONS = {
    "export_my_data": "data_export",
    "export_workspace_archive": "data_export",
    "workspace_git_push": "git_push",
    "put_tool_settings": "tools",
    "patch_tool_setting": "tools",
    "create_team": "teams",
    "patch_team": "teams",
    "delete_team": "teams",
    "patch_agent_plugins": "agent_plugins",
    "patch_agent_plugin_tools": "agent_plugins",
    "create_companion_pairing": "mobile_pair",
    "approve_pair_request": "mobile_pair",
    "reject_pair_request": "mobile_pair",
    "list_pair_requests": "mobile_pair",
    "unpair_companion_device": "mobile_pair",
    "rename_companion_device": "mobile_pair",
    "get_companion_snapshot": "mobile_view",
    "companion_task_snapshot": "mobile_view",
    "cancel_companion_task": "mobile_tasks",
    "put_companion_settings": "mobile_control",
    "put_extract_config": "memory",
    "put_strong_memory": "memory",
    "install_expert_hub_item": "experts",
    "install_published_expert": "experts",
    "publish_agent_expert": "experts",
    "refresh_published_expert": "experts",
    "unpublish_expert": "experts",
}
# Only SkillHub can establish a new trusted source by name. Local authoring,
# archives and arbitrary URLs require the explicit unrestricted mode.
_UNVERIFIED_INSTALLS = frozenset(
    {
        "create_skill",
        "create_package_skill",
        "import_skill_from_url",
        "import_package_skill",
        "install_expert_extension",
    }
)
_MARKET_INSTALLS = {
    "hub_install_skill": "skill_name",
    "hub_install_package_skill": "skill_name",
    "create_from_skillhub": "slug",
}


def _check_skill_operation(
    access: Access, operation: str, params: dict[str, Any], body: dict[str, Any]
) -> None:
    if operation in _UNVERIFIED_INSTALLS:
        access.installation(None)
    if operation in _MARKET_INSTALLS:
        access.installation(str(body.get(_MARKET_INSTALLS[operation]) or "").strip())
    if "hub_" in operation or operation == "create_from_skillhub":
        access.require("skill_market")
    if operation in {"update_skill", "update_package_skill", "push_workspace_skill_to_package"}:
        field = "slug" if operation == "update_package_skill" else "name"
        # These handlers independently require an existing skill. Replacing
        # the whole tree is equivalent to importing a new archive.
        access.installation(None if body.get("files") else str(params.get(field, "")))
    if operation == "copy_skill_from_agent":
        if not access.resource("expert", str(body.get("source_agent_id", ""))):
            deny("expert")
        access.installation(str(body.get("slug", "")))
    if operation == "copy_skill_package_to_workspace":
        slugs = body.get("skill_slugs")
        if not isinstance(slugs, list) or not slugs:
            deny("skill.allowlist")
        for slug in slugs:
            access.installation(str(slug).strip())
    if operation == "push_workspace_skill_to_package" and not access.resource(
        "skill_package", str(body.get("package_id", ""))
    ):
        deny("skill_package")
    if operation == "replace_skill_package_mounts":
        if not access.has("skill_packages_use"):
            access.require("skill_packages")
        for package in body.get("package_ids") or []:
            if not access.resource("skill_package", str(package)):
                deny("skill_package")


_READS = {"GET", "HEAD", "OPTIONS"}
_FS_MUTATIONS = {
    "write_file",
    "mkdir_workspace_dir",
    "delete_workspace_file",
    "move_workspace_file",
    "upload_file",
    "write_doc",
    "import_workspace_archive",
    "mkdir_host_dir",
    "rename_host_directory",
    "save_local_download",
    "workspace_git_stage",
    "workspace_git_unstage",
    "workspace_git_discard",
    "workspace_git_commit",
}
_OBJECTS = {
    "agent_id": "expert",
    "kb_id": "knowledge_base",
    "package_id": "skill_package",
    "connection_id": "bridge",
    "plugin_id": "plugin",
    "only_agent": "expert",
    "backend_id": "storage_backend",
    "instance_id": "connector",
}


def check_operation(
    access: Access,
    area: str,
    operation: str,
    method: str,
    params: dict[str, Any],
    body: dict[str, Any],
) -> None:
    for field, kind in _OBJECTS.items():
        if field in params and not access.resource(kind, str(params[field])):
            deny(kind)
    if perm := _MODULES.get(area):
        access.require(perm)
    if perm := _ACTIONS.get(operation):
        access.require(perm)
    if area == "agents" and operation in {"create_agent", "patch_agent", "delete_agent"}:
        access.require("experts")
    if (
        area in ("agents", "managed", "experts", "teams")
        and operation.startswith(("create_", "install_"))
        and access.resources.get("backend.types") == []
    ):
        deny("backend.types")
    if area == "cron":
        if body.get("task_type") == "script" and not access.tool_allowed("execute", {}):
            deny("terminal")
        if body.get("allow_all") and (access.locks.get("lock.hitl") or {}).get("enabled"):
            deny("lock.hitl")
    if area == "teams" and method not in _READS:
        access.require("experts")
    if area.startswith("browser."):
        access.require("browser")
        if not access.tool_allowed("browser_use", {}):
            deny("cap.net.egress")
    if area == "managed":
        access.require("acp")
        if method not in _READS:
            access.require_listed("acp.runners", str(body.get("runner", "")).strip())
    if area == "skill_packages" and not (
        access.has("skill_packages_use")
        and method in _READS
        and operation
        in {
            "list_skill_packages",
            "get_skill_package",
            "get_skill_package_avatar",
            "list_package_skills",
            "get_package_skill",
            "list_package_skill_tree",
            "read_package_skill_file",
        }
    ):
        access.require("skill_packages")
    if area in ("skills", "skill_packages"):
        _check_skill_operation(access, operation, params, body)
    if area == "bridge":
        access.require("bridge")
        if body.get("peer_base_url") and not access.url_allowed(
            str(body["peer_base_url"]), bridge=True
        ):
            deny("bridge.hosts")
    if area == "connectors":
        access.require("connector_enabled")
        if "custom_mcp" in operation:
            access.require("connector_custom")
        if operation in ("create_instance", "test_credentials", "connector_install_cli"):
            access.require("connector_builtin")
        if "oauth" in operation or "auth_" in operation:
            access.require("connector_oauth")
        if connector_kind := body.get("kind"):
            access.require_listed("connector.allowlist", str(connector_kind))
            if connector_kind in {"open-computer-use", "computer_use", "computer-use"}:
                access.require("computer_use")
    if area == "channels" and method not in _READS:
        access.require("channel_config")
        kind = str(body.get("kind") or "").strip().lower()
        if "qrcode" in operation or "bot_creator" in operation:
            kind = operation.partition("_")[0]
        if kind:
            access.require_listed("channel.types", kind)
        if (
            operation == "patch_channel"
            and str(params.get("channel_id", "")).startswith("im_")
            and ("config" in body or "kind" in body)
        ):
            deny("enterprise_channel")
        # Personal credentials must never stand in for an allowlisted tenant bot.
        if "channel.allowlist" in access.resources:
            allowed = access.resources["channel.allowlist"]
            if str(params.get("channel_id") or body.get("channel_id") or "") not in allowed:
                deny("channel.allowlist")
    if area == "providers" and (operation.startswith("admin_") or "oauth" in operation):
        access.require("personal_providers")
    if area == "voice" and operation.startswith("admin_"):
        access.require("personal_providers")
    if area == "voice":
        access.require("voice")
    if area == "plugins" and operation in {"patch_agent_plugins", "patch_agent_plugin_tools"}:
        for key in body.get("plugins", {}) if isinstance(body.get("plugins"), dict) else []:
            if not access.resource("plugin", key):
                deny("plugin.allowlist")
    if operation == "set_active_model" and not access.resource(
        "model", str(body.get("provider_name")) + "/" + str(body.get("model"))
    ):
        deny("model.allowlist")
    if area in {"search", "media_generation"} and method not in _READS:
        access.require("personal_providers")
    if area == "decision" and method not in _READS:
        access.require("personal_providers")
        if "model.decision.allowlist" in access.resources:
            deny("model.decision.allowlist")
    if (
        area
        in {
            "media_generation",
            "decision",
            "voice",
            "providers",
            "connectors",
            "channels",
            "knowledge_bases",
            "search",
            "bridge",
            "skills",
            "skill_packages",
        }
        and method not in _READS
    ):
        for field, value in _settings_fields(body):
            if (
                field
                in {
                    "url",
                    "base_url",
                    "endpoint",
                    "bundle_url",
                    "server_url",
                    "target_url",
                    "peer_base_url",
                    "api_base_url",
                    "webhook_url",
                    "uri",
                }
                and value
                and not access.url_allowed(value)
            ):
                deny("cap.net.egress")
    if area == "decision" and method not in _READS and (model := body.get("model")):
        access.require_listed("model.decision.allowlist", str(model))
    if area == "knowledge_bases" and operation in {
        "start_onnx_download",
        "activate_onnx_service",
        "test_onnx_model",
    }:
        access.require("onnx_models")
    if (
        area == "onnx_models"
        and operation
        in {
            "put_config",
            "post_test",
            "delete_local_model",
            "get_model_meta",
        }
        and (operation != "put_config" or body.get("enabled"))
    ):
        access.require_listed(
            "model.local.allowlist",
            str(body.get("model") or params.get("model_name") or "").strip(),
        )
    if operation == "delete_ollama_model":
        access.require_listed("model.local.allowlist", str(params.get("name", "")))
    if operation == "put_ollama_service" and body.get("models_dir") is not None:
        deny("models_dir")
    if operation in (
        "test_onnx_model",
        "download_ollama_model",
        "post_download",
        "start_onnx_download",
        "activate_onnx_service",
    ):
        access.require_listed(
            "model.local.allowlist",
            str(body.get("name") or body.get("model") or body.get("model_id") or "").strip(),
        )
    if (
        area == "local_settings"
        and operation == "export_my_data"
        and access.locks.get("lock.export_disabled")
    ):
        deny("data_export")
    if area in ("workspace", "filesystem", "workspace_git"):
        fs = access.caps.get("cap.fs") or {}
        mode = fs.get("access") if isinstance(fs, dict) else "deny"
        if mode == "deny" or (operation in _FS_MUTATIONS and mode != "read_write"):
            deny("cap.fs")
    if (
        area == "cloud_files"
        and access.locks.get("lock.sync_required")
        and method not in _READS
        and (
            body.get("location") == "local"
            or body.get("enabled") is False
            or body.get("sync") is False
            or body.get("cloud") in ("off", False)
        )
    ):
        deny("lock.sync_required")


def _settings_fields(payload: dict[str, Any]) -> list[tuple[str, str]]:
    """Provider test bodies can carry several nested settings, including OAuth endpoints."""
    result = []
    stack: list[Any] = [payload]
    while stack:
        value = stack.pop()
        if isinstance(value, list):
            stack.extend(value)
        elif isinstance(value, dict):
            for k, v in value.items():
                if isinstance(v, str):
                    result.append((str(k).lower(), v))
                elif isinstance(v, (dict, list)):
                    stack.append(v)
    return result


def protect_managed_providers(
    server: Any, area: str, params: dict[str, Any], body: dict[str, Any]
) -> None:
    # Reject draft/credential probes as well as edits and deletions. The managed
    # loopback key must not be reusable with a caller's replacement endpoint.
    from octop.infra.enterprise_gateway import managed_row, managed_voice_row

    if area not in {"providers", "voice", "decision"}:
        return
    if area == "voice":
        row = managed_voice_row(server.services.voice_provider_repo)
    else:
        row = managed_row(server.services.provider_repo)
    if str(body.get("name", "")).strip().lower() == "enterprise":
        deny("enterprise")
    if row:
        ids = [params.get("provider_id"), body.get("provider_id"), body.get("source_provider_id")]
        if isinstance(body.get("services"), list):
            ids.extend(s.get("source_provider_id") for s in body["services"] if isinstance(s, dict))
        if any(str(v).strip() == str(row.id) for v in ids if v is not None):
            deny("enterprise")


async def authorize_desktop(request: Request, server: Any, user_id: int) -> None:
    endpoint = request.scope.get("endpoint")
    if endpoint is None:
        return
    area = endpoint.__module__.removeprefix("octop.api.routers.")
    name = endpoint.__name__
    if area in {"auth", "auth_device", "health", "i18n"} or (
        area == "enterprise" and name in {"snapshot", "events", "account_revocation"}
    ):
        return
    access = access_for(server, user_id)
    if access is None:
        return
    if access.desktop.get("revoked"):
        deny("revoked")
    if access.inactive and area != "update":
        deny("upgrade_required" if access.desktop.get("upgrade_required") else "policy_expired")
    body: dict[str, Any] = {}
    if request.method not in _READS and "json" in request.headers.get("content-type", ""):
        try:
            raw = await request.json()
            if isinstance(raw, dict):
                body = raw
        except ValueError:
            pass  # Invalid JSON is rejected by FastAPI.
    if area == "channels" and (cid := request.path_params.get("channel_id")):
        row = server.app_runtime.gateway.get_channel(cid)
        if row is not None and not access.channel(row.kind, cid):
            deny("channel.allowlist")
    check_operation(access, area, name, request.method, request.path_params, body)
    if request.method not in _READS:
        protect_managed_providers(server, area, request.path_params, body)
