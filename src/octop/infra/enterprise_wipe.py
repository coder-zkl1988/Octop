"""Apply server-confirmed device actions, never commands supplied by the renderer.

A destructive cleanup is restricted to the local profile that this enterprise
created on this device. Legacy, shared or external stores must be handled by
an administrator. Never acknowledge an incomplete cleanup.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import re
from typing import Any
from urllib.parse import urlsplit

from octop.infra import cloud_files, enterprise_client, enterprise_device, enterprise_gateway
from octop.infra.enterprise_access import key_for, store_access
from octop.infra.errors import ErrorCode, OctopError

logger = logging.getLogger(__name__)
_locks: dict[int, asyncio.Lock] = {}


def mark_owned(server: Any, user_id: int, email: str) -> None:
    repo = getattr(server.services, "settings_repo", None)
    if repo and os.getenv("OCTOP_DESKTOP_SHELL") == "1":
        url = str(server.services.config.enterprise_backend_url).rstrip("/")
        repo.set(f"enterprise.profile.{user_id}", url + "|" + email.lower())


def _owned(server: Any, user_id: int, user: Any) -> bool:
    url = str(server.services.config.enterprise_backend_url).rstrip("/")
    parsed = urlsplit(url)
    if parsed.scheme != "https" and parsed.hostname not in {"127.0.0.1", "localhost", "::1"}:
        return False
    return bool(
        os.getenv("OCTOP_DESKTOP_SHELL") == "1"
        and server.services.config.database.is_sqlite
        and user
        and not user.is_admin
        and server.services.settings_repo.get(f"enterprise.profile.{user_id}")
        == url + "|" + user.username.lower()
    )


async def _purge(server: Any, user_id: int, user: Any) -> None:
    from octop.infra.knowledge.service import KnowledgeService

    repo = server.services.settings_repo
    # The built-in deletion lifecycle stops agents and only removes application-
    # allocated directories. Never follow paths supplied in a command.
    owned = server.services.agent_repo.list_by_user(user_id)
    for agent in owned:
        if agent.is_shared:
            raise OctopError(ErrorCode.FORBIDDEN, "shared_data_requires_operator")
        from octop.infra.local_data import expert_config

        backend = expert_config(agent).get("backend") or {}
        if not isinstance(backend, dict) or backend.get("type", "local_shell") not in {
            "local_shell",
            "filesystem",
        }:
            raise OctopError(ErrorCode.FORBIDDEN, "remote_data_requires_operator")
    bases = [b for b in server.services.knowledge_repo.list_all() if b.owner_user_id == user_id]
    if any(b.shared for b in bases):
        raise OctopError(ErrorCode.FORBIDDEN, "shared_data_requires_operator")
    registry = server.app_runtime.agent_registry
    registry.assert_agents_deletable([a.agent_id for a in owned])
    for base in bases:
        KnowledgeService(server.services).delete_base(base.id, actor_user_id=user_id, is_admin=True)
    await server.user_manager.remove(user.username, agent_manager=registry)
    for key in [
        f"enterprise:model-preferences:{user_id}",
        f"cloud_files.{user_id}",
        f"{cloud_files.STATUS_KEY}.{user_id}",
        f"enterprise.memory_sharing.allowed.{user_id}",
        key_for(user_id),
        f"enterprise.profile.{user_id}",
    ]:
        repo.delete(key)
    cache = server.services.paths.root / "cloud-files"
    if not cache.is_symlink():
        (cache / f"hashes-{int(user_id)}.json").unlink(missing_ok=True)


_PENDING = "enterprise.wipe.pending_receipts"


def _pending(server: Any) -> dict[str, Any]:
    try:
        raw = json.loads(server.services.settings_repo.get(_PENDING) or "{}")
    except (TypeError, ValueError):
        return {}
    return raw if isinstance(raw, dict) else {}


async def _ack(server: Any, user_id: int, did: str, job_id: str) -> None:
    """An acknowledgement is idempotent. Never run profile deletion from the retry queue."""
    if not re.fullmatch("wipe_[a-f0-9]+", job_id):
        return
    if enterprise_device.identity(server, user_id)["device_id"] != did:
        return
    session = enterprise_client.session_entry(server, user_id)
    await enterprise_client.request(
        server, user_id, "POST", f"/desktop/v1/wipe/{job_id}:complete", body={}
    )
    remaining = _pending(server)
    remaining.pop(job_id, None)
    server.services.settings_repo.set(_PENDING, json.dumps(remaining))
    if enterprise_client.discard_session(server, user_id, session, session["cookies"]):
        enterprise_device.reset_identity(server, user_id)


async def retry_receipts(server: Any) -> None:
    for job, item in _pending(server).items():
        if not isinstance(item, dict) or type(item.get("user_id")) is not int:
            continue
        uid = item["user_id"]
        if server.user_manager.get_by_id(uid) is not None or not enterprise_device.is_registered(
            server, uid
        ):
            continue
        async with _locks.setdefault(uid, asyncio.Lock()):
            try:
                await _ack(server, uid, str(item.get("device_id", "")), job)
            except OctopError:
                logger.debug("Waiting for a connection to acknowledge enterprise cleanup")


async def check(server: Any, user_id: int) -> str:
    """Pull the command over the already registered member session, including on reconnect."""
    async with _locks.setdefault(user_id, asyncio.Lock()):
        if not enterprise_device.is_registered(server, user_id):
            return "unknown"
        session = enterprise_client.session_entry(server, user_id)
        did = enterprise_device.identity(server, user_id)["device_id"]
        command = await enterprise_client.request(
            server, user_id, "GET", "/desktop/v1/device/command"
        )
        if command.get("device_id") != did:
            raise OctopError(ErrorCode.FORBIDDEN, "device mismatch")
        status = str(command.get("status", "unknown"))
        if status not in {"wiping", "wiped", "logged_out", "revoked"}:
            return status
        if enterprise_client.session_entry(server, user_id) is not session:
            return "changed"
        user = server.user_manager.get_by_id(user_id)
        if user is None or user.is_admin:
            return "unmanaged"
        user.permissions = []
        server.services.user_repo.set_permissions(user_id, [])
        store_access(
            server.services.settings_repo,
            user_id,
            {"desktop": {"schema": 2, "permissions": [], "revoked": True}},
        )
        from octop.infra import enterprise_channels

        await enterprise_channels.reconcile(server, user_id, clear=True)
        await enterprise_gateway.remove_provider(server, user_id)
        if status == "wiping":
            job = command.get("wipe") or {}
            job_id = str(job.get("job_id", ""))
            if not re.fullmatch("wipe_[a-f0-9]+", job_id) or job.get("state") not in {
                "uploading",
                "command_sent",
                "key_destroyed",
            }:
                return "pending"
            if not _owned(server, user_id, user):
                return "unmanaged"
            if job.get("upload_first"):
                scope = enterprise_client.wipe_upload.set(job_id)
                try:
                    summary = await cloud_files.sync_all(server, user_id, strict=True)
                    if (
                        summary.get("verified") is not True
                        or summary.get("pending")
                        or summary.get("skipped")
                        or summary.get("errors")
                    ):
                        return "pending"
                except (OSError, OctopError, ValueError):
                    logger.warning("Waiting for enterprise file upload confirmation")
                    return "pending"
                finally:
                    enterprise_client.wipe_upload.reset(scope)
                # A long upload can outlive the administrator's original command.
                latest = await enterprise_client.request(
                    server, user_id, "GET", "/desktop/v1/device/command"
                )
                active = latest.get("wipe") or {}
                if (
                    latest.get("device_id") != did
                    or latest.get("status") != "wiping"
                    or active.get("job_id") != job_id
                    or not active.get("upload_first")
                    or active.get("state") not in {"uploading", "command_sent", "key_destroyed"}
                ):
                    return "changed"
            if (
                enterprise_client.session_entry(server, user_id) is not session
                or enterprise_device.identity(server, user_id)["device_id"] != did
            ):
                return "changed"
            await _purge(server, user_id, user)
            remaining = _pending(server)
            remaining[job_id] = {"user_id": user_id, "device_id": did}
            server.services.settings_repo.set(_PENDING, json.dumps(remaining))
            await _ack(server, user_id, did, job_id)
            return status
        if enterprise_client.discard_session(server, user_id, session, session["cookies"]):
            enterprise_device.reset_identity(server, user_id)
        return status
