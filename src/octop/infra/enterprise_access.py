"""Authenticated desktop grants. The control plane compiles them once per member.

Never turn an arbitrary policy string into a machine-admin grant. The legacy
standalone edition keeps using Octop's own permission model.
"""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass
from typing import Any, NoReturn
from urllib.parse import urlsplit

from octop.infra.errors import ErrorCode, OctopError

GRANT_KEYS = frozenset(
    [
        "chat",
        "experts",
        "tasks",
        "channels",
        "skills",
        "memory_sharing",
        "mobile",
        "bridge",
        "terminal",
        "browser",
        "desktop",
        "mobile_adb",
        "acp",
        "knowledge_bases",
        "knowledge_bases_private",
        "connector_enabled",
        "connector_custom",
        "skill_install",
        "skill_market",
        "workbench",
        "providers",
        "model_chat",
        "model_embedding",
        "model_generation",
        "voice",
        "search",
        "model_decision",
        "model_phone",
        "personal_providers",
        "ollama_models",
        "onnx_models",
        "knowledge_settings",
        "teams",
        "managed_agents",
        "acp_unattended",
        "subagents",
        "tools",
        "agent_plugins",
        "agent_mcp",
        "bridge_local",
        "bridge_remote",
        "mobile_pair",
        "mobile_view",
        "mobile_control",
        "mobile_tasks",
        "computer_use",
        "cloud",
        "workspace_git",
        "git_push",
        "connector_builtin",
        "connector_oauth",
        "channel_config",
        "skill_builtin",
        "skill_packages",
        "skill_packages_use",
        "plugin_market",
        "themes",
        "mbti",
        "memory",
        "proactive_care",
        "memory_transfer",
        "token_usage",
        "projects",
        "data_export",
        "envs",
        "update",
    ]
)
_APPLICATION = re.compile(r"plugin_app:[a-z0-9][a-z0-9_-]{0,63}:[a-z0-9][a-z0-9_-]{0,47}")


def sanitized_keys(desktop: dict[str, Any]) -> list[str]:
    values = desktop.get("permissions")
    if (
        desktop.get("schema") != 2
        or desktop.get("upgrade_required")
        or not isinstance(values, list)
    ):
        return []
    return sorted(
        {k for k in values if isinstance(k, str) and (k in GRANT_KEYS or _APPLICATION.fullmatch(k))}
    )


def deny(key: str) -> NoReturn:
    raise OctopError(ErrorCode.FORBIDDEN, "enterprise policy", details={"permission": key})


def domain_allowed(value: str, domains: list[str]) -> bool:
    try:
        actual = urlsplit(value if "://" in value else "//" + value).hostname
    except ValueError:
        return False
    if not actual:
        return False
    host = actual.rstrip(".").lower()
    for entry in domains:
        pattern = entry.lower().rstrip(".")
        if pattern == host or (
            pattern.startswith("*.") and host.endswith(pattern[1:]) and host != pattern[2:]
        ):
            return True
    return False


@dataclass(frozen=True)
class Access:
    policy: dict[str, Any]
    owns_desktop: bool = True

    @property
    def desktop(self) -> dict[str, Any]:
        return dict(self.policy.get("desktop") or {})

    @property
    def resources(self) -> dict[str, Any]:
        return dict(self.policy.get("resources") or {})

    @property
    def caps(self) -> dict[str, Any]:
        return dict(self.policy.get("caps") or {})

    @property
    def locks(self) -> dict[str, Any]:
        return dict(self.policy.get("locks") or {})

    def has(self, key: str) -> bool:
        return not self.inactive and key in self.desktop.get("permissions", [])

    def require(self, key: str) -> None:
        if not self.has(key):
            deny(key)

    def listed(self, key: str, value: str) -> bool:
        values = self.resources.get(key)
        return values is None or (isinstance(values, list) and value in values)

    def require_listed(self, key: str, value: str) -> None:
        if not self.listed(key, value):
            deny(key)

    @property
    def inactive(self) -> bool:
        deadline = self.desktop.get("recheck_at")
        return bool(
            self.desktop.get("revoked")
            or self.desktop.get("upgrade_required")
            or (isinstance(deadline, (float, int)) and time.time() >= deadline)
        )

    def resource(self, kind: str, key: str) -> bool:
        if self.inactive:
            return False
        blocked = self.desktop.get("blocked", {}).get(kind, [])
        if key in blocked:
            return False
        if kind == "model":
            provider, sep, alias = key.partition("/")
            if not sep:
                return key in self.resources.get("model.allowlist", [])
            if alias in blocked:
                return False
            if provider == "enterprise":
                return self.owns_desktop and alias in self.resources.get("model.allowlist", [])
            if provider.lower() in {"ollama", "onnx"}:
                return bool(
                    self.resources.get("model.local.enabled")
                    and self.listed("model.local.allowlist", alias)
                )
            return self.has("personal_providers")
        if kind == "plugin":
            return self.listed("plugin.allowlist", key)
        return True

    def url_allowed(self, url: str, *, bridge: bool = False) -> bool:
        if (
            bridge
            and "bridge.hosts" in self.resources
            and not domain_allowed(url, self.resources["bridge.hosts"])
        ):
            return False
        network = self.caps.get("cap.net.egress")
        if network == "deny":
            return False
        if not isinstance(network, dict) or not network.get("enabled"):
            return True
        return domain_allowed(url, network.get("domains") or [])

    def tool_allowed(self, name: str, args: dict[str, Any]) -> bool:
        if self.inactive:
            return False
        base = name.rsplit("__", 1)[-1].rsplit(".", 1)[-1]
        if not (self.listed("tools.allowlist", name) or self.listed("tools.allowlist", base)):
            return False
        if base == "task" and not self.has("subagents"):
            return False
        if base.startswith("cronjob_") and not self.has("tasks"):
            return False
        if base.startswith("memory_") and not self.has("memory"):
            return False
        if base.startswith("mobile_") and not self.has("mobile_adb"):
            return False
        if base.startswith("phone_") and not self.has("mobile_tasks"):
            return False
        if base in ("desktop_screenshot", "computer_use") and not self.has("computer_use"):
            return False
        if base in ("read_env_file", "write_env_file") and not self.has("envs"):
            return False
        if base in ("generate_image", "generate_video", "generate_3d"):
            return (
                self.has("model_generation")
                and self.has("personal_providers")
                and self.tool_allowed("write_file", {})
            )
        if base in ("enterprise_image", "enterprise_video"):
            return self.has("model_generation")
        if base == "enterprise_search":
            return self.has("search")
        if base == "search_knowledge" and not self.has("knowledge_bases"):
            return False
        if base in {"acp_delegate", "acp_runner"} and (
            not self.has("acp")
            or not self.listed(
                "acp.runners", str(args.get("runner") or args.get("runner_id") or "")
            )
        ):
            return False
        fs = self.caps.get("cap.fs")
        mode = fs.get("access") if isinstance(fs, dict) else None
        if base in ("write_file", "edit_file", "delete", "write_env_file") and mode != "read_write":
            return False
        if base in ("read_file", "ls", "glob", "grep", "send_file_to_user") and mode not in (
            "read",
            "read_write",
        ):
            return False
        if base == "mobile_launch_app" and not self.listed(
            "mobile.apps", str(args.get("package_name") or args.get("package") or "")
        ):
            return False
        network = self.caps.get("cap.net.egress")
        filtered = network == "deny" or (isinstance(network, dict) and network.get("enabled"))
        if base in ("bash", "execute", "shell"):
            # An arbitrary host command cannot be confined by checking the URL in its text.
            return self.has("terminal") and mode == "read_write" and not filtered
        if base in ("browser_use", "browser_tool") and (not self.has("browser") or filtered):
            return False
        if (
            base.endswith("_search")
            and base not in ("memory_search", "knowledge_search")
            and (not self.has("search") or not self.has("personal_providers") or filtered)
        ):
            return False
        if filtered and base == "web_fetch" and not args.get("url"):
            return False
        return not filtered or all(
            self.url_allowed(str(value))
            for k, value in args.items()
            if k in ("url", "endpoint", "base_url", "uri", "target_url") and isinstance(value, str)
        )

    def channel(self, kind: str, key: str) -> bool:
        return (
            self.has("channels")
            and self.listed("channel.types", kind)
            and self.listed("channel.allowlist", key)
        )

    def connector(self, kind: str, key: str = "") -> bool:
        if not self.has("connector_enabled") or not self.resource("connector", key):
            return False
        if kind in {"custom-mcp", "custom_mcp"}:
            return self.has("connector_custom")
        if kind in {"open-computer-use", "computer_use", "computer-use"} and not self.has(
            "computer_use"
        ):
            return False
        return self.listed("connector.allowlist", kind) and self.resource("connector", kind)

    def installation(self, slug: str | None) -> None:
        self.require("skill_install")
        mode = self.desktop.get("skill_install")
        if mode == "any":
            return
        if mode != "allowlist" or not slug or slug not in self.resources.get("skill.allowlist", []):
            deny("skill.allowlist")


def key_for(user_id: int) -> str:
    return f"enterprise.desktop.access.{user_id}"


def store_access(settings: Any, user_id: int, payload: dict[str, Any]) -> None:
    if settings is None:
        return
    body = payload.get("policy", payload)
    if not isinstance(body, dict) or not isinstance(body.get("desktop"), dict):
        return
    key = key_for(user_id)
    policy = {
        k: body[k]
        for k in ("desktop", "resources", "caps", "locks", "limits", "version", "security")
        if k in body
    }
    desktop = dict(body["desktop"])
    desktop["permissions"] = sanitized_keys(desktop)
    policy["desktop"] = desktop
    serialized = json.dumps(policy, sort_keys=True, ensure_ascii=False)
    if settings.get(key) != serialized:
        settings.set(key, serialized)


def load_access(settings: Any, user_id: int | None) -> Access | None:
    if settings is None or user_id is None:
        return None
    raw = settings.get(key_for(user_id))
    if not raw or not isinstance(raw, str):
        return None
    try:
        policy = json.loads(raw)
    except ValueError:
        policy = None
    if not isinstance(policy, dict) or not isinstance(policy.get("desktop"), dict):
        return Access({})
    from octop.infra.enterprise_client import FOREGROUND_KEY

    active = settings.get(FOREGROUND_KEY)
    return Access(policy, owns_desktop=not isinstance(active, str) or active == str(user_id))


def member_allows(server: Any, user_id: int, permission: str) -> bool:
    access = access_for(server, user_id)
    return access is None or access.has(permission)


def access_for(server: Any, user_id: int) -> Access | None:
    services = getattr(server, "services", None)
    if not getattr(getattr(services, "config", None), "enterprise_backend_url", None):
        return None
    return load_access(getattr(services, "settings_repo", None), user_id)


def suspend_access(server: Any, user_id: int) -> None:
    """Invalidate only enterprise members; an old desktop JWT cannot keep local grants alive."""
    services = getattr(server, "services", None)
    if services is None:
        return
    settings = getattr(services, "settings_repo", None)
    if load_access(settings, user_id) is None:
        return
    manager = getattr(server, "user_manager", None)
    user = manager.get_by_id(user_id) if manager else None
    if user is None or user.is_admin:
        return
    store_access(settings, user_id, {"desktop": {"schema": 2, "permissions": [], "revoked": True}})
    if user.permissions:
        user.permissions = []
        services.user_repo.set_permissions(user_id, [])
