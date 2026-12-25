"""Optional admin picker inventory. Report only shared names and IDs, never content or credentials."""

from __future__ import annotations

import asyncio
import time
from typing import Any

from octop.infra import enterprise_client


def collect(server: Any, user_id: int) -> list[dict[str, str]]:
    repos = server.services.repos
    rows: list[dict[str, str]] = []

    def add(kind: str, key: str, label: str) -> None:
        if not key or not label or len(rows) >= 500 or len(key) > 240 or not key.isprintable():
            return
        rows.append({"kind": kind, "key": key, "label": " ".join(label.split())[:140] or key[:140]})

    for agent in repos.agent_repo.list_by_user(user_id):
        if agent.is_shared:
            add("expert", agent.agent_id, agent.name)
    for kb in repos.knowledge_repo.list_visible(user_id):
        if kb.shared and kb.owner_user_id == user_id:
            add("knowledge_base", kb.id, kb.name)
    for package in repos.skill_package_repo.list_visible(user_id):
        if package.shared:
            add("skill_package", package.id, package.name)
    for channel in repos.connector_repo.list_by_user(user_id):
        if channel.shared:
            add("connector", channel.instance_id, channel.display_name)
    for bridge in repos.bridge_connection_repo.list_for_owner(user_id):
        if bridge.shared:
            add("bridge", bridge.connection_id, bridge.display_name)
    for storage in repos.storage_backend_repo.list_all():
        add("storage_backend", storage.name, storage.name)
    if server.plugin_manager:
        for plugin in server.plugin_manager.list_installed():
            add(
                "plugin",
                str(plugin.get("id") or ""),
                str(plugin.get("name") or plugin.get("id") or ""),
            )
    return rows


async def report(server: Any, user_id: int, enabled: bool) -> None:
    last = server.__dict__.setdefault("_inventory_report_at", {})
    if not enabled:
        last.pop(user_id, None)
        return
    if user_id in last and time.monotonic() - last[user_id] < 300:
        return
    items = await asyncio.to_thread(collect, server, user_id)
    await enterprise_client.request(
        server, user_id, "PUT", "/desktop/v1/resource-inventory", body={"items": items}, timeout=5
    )
    last[user_id] = time.monotonic()
