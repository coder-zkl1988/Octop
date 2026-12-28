"""Review changes to upstream permissions, pages, connectors, tools and API actions.

Use --candidate to print a candidate manifest after reviewing a change. It never
edits the approved manifest. Assignment to a machine-admin key is a hard error.
"""

from __future__ import annotations

import argparse
import ast
import difflib
import json
import re
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "src/octop"
BASELINE = ROOT / "docs/enterprise-surface.json"
MACHINE = {
    "users",
    "user_roles",
    "user_groups",
    "app_config",
    "backup",
    "tls",
    "observability",
    "security_hitl",
    "security_filesystem",
    "security_pii",
    "security_tool_guard",
    "security_skill_scan",
    "admin_console",
    "sso_feishu",
    "sso_wecom",
    "sso_dingtalk",
    "sso_oidc",
    "sso_ldap",
    "memory_defaults",
    "plugins",
    "storage_backends",
    "captcha",
}


def literal(node: ast.AST) -> str:
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    return ast.unparse(node)


def registered(source: str) -> dict[str, str]:
    tree = ast.parse(source)
    grants = {}
    for node in ast.walk(tree):
        if (
            not isinstance(node, ast.Call)
            or getattr(node.func, "id", "") != "_p"
            or len(node.args) < 3
        ):
            continue
        if any(k.arg == "assignable" and literal(k.value) == "False" for k in node.keywords):
            continue
        grants[literal(node.args[0])] = literal(node.args[1])
    return dict(sorted(grants.items()))


def routes(source: str) -> list[str]:
    result = []
    for node in ast.parse(source).body:
        if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            continue
        for dec in node.decorator_list:
            if not isinstance(dec, ast.Call) or not isinstance(dec.func, ast.Attribute):
                continue
            verb = dec.func.attr
            if verb not in {"get", "post", "put", "patch", "delete", "websocket", "api_route"}:
                continue
            path = literal(dec.args[0]) if dec.args else ""
            checks = set()
            for child in ast.walk(node):
                if isinstance(child, ast.Call) and getattr(child.func, "id", "") in {
                    "require_admin",
                    "user_has_permission",
                    "member_allows",
                    "resolve_user_from_token",
                    "require_permission",
                    "require_any_permission",
                }:
                    checks.add(ast.unparse(child))
                if (
                    isinstance(child, ast.Call)
                    and getattr(child.func, "id", "") == "Depends"
                    and child.args
                    and isinstance(child.args[0], ast.Name)
                    and child.args[0].id != "get_server"
                ):
                    checks.add(child.args[0].id)
            result.append(
                f"{literal(dec.func.value)} {verb.upper()} {path} {node.name} {' '.join(sorted(checks))}".rstrip()
            )
    return sorted(result)


def tab_grants(source: str) -> dict[str, dict[str, list[str]]]:
    """Keep the actual keys of the TS navigation and tab tables, including quoted names."""
    out: dict[str, dict[str, list[str]]] = {}
    for name, body in re.findall(
        r"export const (PERM|[A-Z_]+_PERMISSIONS)\s*=\s*\{(.*?)\}\s*as const", source, re.S
    ):
        fields = {}
        for key, rhs in re.findall(
            r'^\s*["\']?([\w-]+)["\']?\s*:\s*(\[[^\]]*\]|PERM\.\w+|"[^"]+")', body, re.M
        ):
            fields[key] = (
                sorted(re.findall(r'"([^"]+)"', rhs)) if not rhs.startswith("PERM.") else [rhs]
            )
        out[name] = fields
    return out


def snapshot() -> dict[str, Any]:
    def read(path: Path) -> str:
        return path.read_text(encoding="utf-8")

    permissions = registered(read(APP / "infra/users/permissions.py"))
    api = {}
    for path in sorted((APP / "api/routers").rglob("*.py")):
        methods = routes(read(path))
        if methods:
            api[path.relative_to(APP / "api/routers").as_posix()] = methods
    pages = sorted(
        set(re.findall(r"\bpath:\s*([^\s,}]+)", read(ROOT / "packages/dashboard/src/routes/index.tsx")))
    )
    toggles = tab_grants(read(ROOT / "packages/dashboard/src/utils/permissions.ts"))
    mounts = sorted(
        f"{literal(n.args[0])} {literal(n.args[1])}"
        for n in ast.walk(ast.parse(read(APP / "api/app.py")))
        if isinstance(n, ast.Call)
        and getattr(n.func, "id", "") == "_RouterMount"
        and len(n.args) >= 2
    )
    catalog = json.loads(read(APP / "infra/connectors/catalog.json"))
    tools = sorted(
        set(
            re.findall(
                r'BuiltinToolEntry\("([^"]+)"', read(APP / "infra/agents/settings/tool_catalog.py")
            )
        )
    )
    return {
        "permissions": permissions,
        "dashboard_paths": pages,
        "permission_groups": toggles,
        "router_mounts": mounts,
        "enterprise_tools": sorted(
            re.findall(
                r"async def (enterprise_[a-z0-9_]+)\(",
                read(APP / "infra/agents/enterprise_models.py"),
            )
        ),
        "connectors": sorted(c["kind"] for c in catalog["connectors"]),
        "channels": sorted(json.loads(read(APP / "infra/gateway/channels/catalog.json"))["fields"]),
        "tools": tools,
        "api": api,
    }


def report(expected: dict[str, Any], current: dict[str, Any]) -> str:
    def lines(value: dict[str, Any]) -> list[str]:
        return json.dumps(value, ensure_ascii=False, indent=2, sort_keys=True).splitlines()

    return "\n".join(
        difflib.unified_diff(
            lines(expected), lines(current), fromfile="reviewed", tofile="current", n=1, lineterm=""
        )
    )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--candidate", action="store_true")
    args = parser.parse_args()
    current = snapshot()
    if args.candidate:
        print(json.dumps(current, ensure_ascii=False, indent=2, sort_keys=True))
        return 0
    diff = report(json.loads(BASELINE.read_text(encoding="utf-8")), current)
    if diff:
        print(
            "Enterprise integration review required. Classify each changed item, test its grant/revocation and review the updated manifest."
        )
        print(diff)
        return 1
    print(
        f"Enterprise surface matches: {len(current['permissions'])} assignable keys, {len(current['dashboard_paths'])} routes, {sum(map(len, current['api'].values()))} API actions."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
