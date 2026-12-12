"""Publish Octop's LAN pairing address to tabby-enterprise for multicast-blocked networks.

Mirrors :mod:`.discovery` (mDNS): only the LAN-reachable IP, port, display name,
install ID and pairing path are reported — never a device key or user secret.
Failures (offline control plane, expired session, older control plane without
``/desktop/v1/lan-presence``) are logged and ignored so QR pairing and mDNS keep
working unaffected.
"""

from __future__ import annotations

import asyncio
import logging
from contextlib import suppress
from typing import Any

from octop.infra import enterprise_client, enterprise_device
from octop.infra.control.mobile.companion.discovery import (
    PAIR_PATH,
    advertise_address,
    display_name,
    install_id,
)
from octop.infra.control.mobile.companion.pairing import SettingsStore
from octop.infra.control.mobile.companion.urls import lan_ipv4
from octop.infra.errors import OctopError

logger = logging.getLogger(__name__)

REFRESH_INTERVAL_S = 30.0
_PUBLISH_TIMEOUT_S = 8.0
_WITHDRAW_TIMEOUT_S = 3.0


def build_presence_payload(
    *,
    settings: SettingsStore,
    bind_host: str,
    port: int,
    tls: bool,
    lan_ip: str | None = None,
    hostname: str | None = None,
) -> dict[str, Any] | None:
    """Build the control-plane LAN presence body, or ``None`` when not LAN-reachable."""
    if port <= 0:
        return None
    resolved_ip = lan_ip if lan_ip is not None else lan_ipv4()
    address = advertise_address(bind_host, resolved_ip)
    if address is None:
        return None
    return {
        "install_id": install_id(settings),
        "name": display_name(hostname),
        "kind": "octop",
        "host": address,
        "port": port,
        "pair_path": PAIR_PATH,
        "tls": tls,
    }


def _candidate_enterprise_user_ids(server: Any) -> list[int]:
    ids: set[int] = set()
    raw_sessions = getattr(server, "_enterprise_auth_sessions", None)
    if isinstance(raw_sessions, dict):
        for uid in raw_sessions:
            with suppress(TypeError, ValueError):
                ids.add(int(uid))
    services = getattr(server, "services", None)
    user_repo = getattr(services, "user_repo", None)
    if user_repo is not None:
        with suppress(Exception):
            for row in user_repo.list():
                ids.add(int(row.id))
    return sorted(ids)


def _has_tenant_enterprise_session(server: Any, user_id: int) -> bool:
    try:
        entry = enterprise_client.session_entry(server, user_id)
    except OctopError:
        return False
    # Only tenant members can register desktop devices and verify desktop pairing tickets.
    return entry.get("principal_type") != "platform_admin"


async def verify_same_account_ticket(
    server: Any,
    *,
    ticket: str,
    phone_device_id: str,
) -> int | None:
    """Verify a one-time enterprise pair ticket with tabby-enterprise.

    Returns the matching local Octop ``user_id`` when the control plane confirms
    the ticket was issued by the same enterprise member for this desktop device
    and ``phone_device_id``; returns ``None`` otherwise (caller falls back to
    manual 6-digit approval).
    """
    raw_ticket = ticket.strip()
    raw_phone = phone_device_id.strip()
    if not raw_ticket or not raw_phone:
        return None
    services = getattr(server, "services", None)
    config = getattr(services, "config", None)
    if not getattr(config, "enterprise_backend_url", None):
        return None
    for user_id in await asyncio.to_thread(_candidate_enterprise_user_ids, server):
        if not _has_tenant_enterprise_session(server, user_id):
            continue
        try:
            result = await enterprise_client.request(
                server,
                user_id,
                "POST",
                "/desktop/v1/lan-presence/verify-ticket",
                body={"ticket": raw_ticket, "phone_device_id": raw_phone},
                timeout=_PUBLISH_TIMEOUT_S,
            )
        except OctopError as exc:
            logger.debug(
                "Enterprise pair ticket check did not match user %s (HTTP %s: %s)",
                user_id,
                exc.status,
                exc.message,
            )
            continue
        except Exception:  # noqa: BLE001 - fall back to manual approval
            logger.debug("Enterprise pair ticket verify failed for user %s", user_id, exc_info=True)
            continue
        if result.get("valid") is True:
            return user_id
    return None


class EnterpriseLanPresence:
    """Periodically publishes this desktop's LAN pairing endpoint to tabby-enterprise."""

    def __init__(
        self,
        server: Any,
        *,
        enabled: bool,
        bind_host: str,
        port: int,
        tls: bool,
        interval_s: float = REFRESH_INTERVAL_S,
    ) -> None:
        self._server = server
        self._enabled = enabled
        self._bind_host = bind_host
        self._port = port
        self._tls = tls
        self._interval_s = interval_s
        self._wake = asyncio.Event()
        self._task: asyncio.Task[None] | None = None
        self._stopping = False
        self._published_users: set[int] = set()

    def _enterprise_configured(self) -> bool:
        if not self._enabled or self._port <= 0:
            return False
        services = getattr(self._server, "services", None)
        config = getattr(services, "config", None)
        return bool(getattr(config, "enterprise_backend_url", None))

    def _candidate_user_ids(self) -> list[int]:
        return _candidate_enterprise_user_ids(self._server)

    def _has_enterprise_session(self, user_id: int) -> bool:
        return _has_tenant_enterprise_session(self._server, user_id)

    async def current_payload(self) -> dict[str, Any] | None:
        """Compute the current LAN presence payload (or ``None`` if disabled/loopback)."""
        if not self._enterprise_configured():
            return None
        services = getattr(self._server, "services", None)
        settings = getattr(services, "settings_repo", None)
        if settings is None:
            return None
        return await asyncio.to_thread(
            build_presence_payload,
            settings=settings,
            bind_host=self._bind_host,
            port=self._port,
            tls=self._tls,
        )

    async def _register_device(self, user_id: int) -> None:
        await enterprise_client.request(
            self._server,
            user_id,
            "POST",
            "/desktop/v1/device/register",
            body=enterprise_device.registration_body(self._server, user_id),
            timeout=_PUBLISH_TIMEOUT_S,
        )
        enterprise_device.mark_registered(self._server, user_id)

    async def _publish_for_user(self, user_id: int, payload: dict[str, Any]) -> bool:
        if not self._has_enterprise_session(user_id):
            return False
        try:
            if not enterprise_device.is_registered(self._server, user_id):
                await self._register_device(user_id)
            try:
                await enterprise_client.request(
                    self._server,
                    user_id,
                    "PUT",
                    "/desktop/v1/lan-presence",
                    body=payload,
                    timeout=_PUBLISH_TIMEOUT_S,
                )
            except OctopError as exc:
                if exc.status == 409 and exc.details.get("reason") == "device_required":
                    await self._register_device(user_id)
                    await enterprise_client.request(
                        self._server,
                        user_id,
                        "PUT",
                        "/desktop/v1/lan-presence",
                        body=payload,
                        timeout=_PUBLISH_TIMEOUT_S,
                    )
                else:
                    raise
        except OctopError as exc:
            logger.debug(
                "Enterprise LAN presence skipped for user %s (HTTP %s: %s)",
                user_id,
                exc.status,
                exc.message,
            )
            return False
        except Exception:  # noqa: BLE001 - best-effort discovery channel
            logger.debug(
                "Enterprise LAN presence publish failed for user %s", user_id, exc_info=True
            )
            return False
        self._published_users.add(user_id)
        return True

    async def publish_once(self) -> int:
        """Publish presence for every local user with an active enterprise session."""
        payload = await self.current_payload()
        if payload is None:
            return 0
        published = 0
        for user_id in await asyncio.to_thread(self._candidate_user_ids):
            if await self._publish_for_user(user_id, payload):
                published += 1
        return published

    async def withdraw_user(self, user_id: int) -> None:
        """Best-effort withdrawal of one user's desktop LAN presence."""
        self._published_users.discard(user_id)
        if not self._enterprise_configured() or not self._has_enterprise_session(user_id):
            return
        try:
            await enterprise_client.request(
                self._server,
                user_id,
                "DELETE",
                "/desktop/v1/lan-presence",
                timeout=_WITHDRAW_TIMEOUT_S,
            )
        except Exception:  # noqa: BLE001 - best-effort cleanup
            logger.debug(
                "Enterprise LAN presence withdraw failed for user %s", user_id, exc_info=True
            )

    def notify(self) -> None:
        """Wake the background publisher immediately (e.g. right after enterprise login)."""
        self._wake.set()

    async def _loop(self) -> None:
        while not self._stopping:
            self._wake.clear()
            await self.publish_once()
            with suppress(TimeoutError):
                await asyncio.wait_for(self._wake.wait(), timeout=self._interval_s)

    async def start(self) -> None:
        if not self._enterprise_configured() or self._task is not None:
            return
        self._stopping = False
        self._task = asyncio.create_task(self._loop(), name="enterprise-lan-presence")
        logger.info("Enterprise LAN presence publisher started (interval=%ss)", self._interval_s)

    async def stop(self) -> None:
        self._stopping = True
        self._wake.set()
        task, self._task = self._task, None
        if task is not None:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
        for user_id in list(self._published_users):
            await self.withdraw_user(user_id)
