"""Enterprise control-plane LAN presence publisher tests."""

from __future__ import annotations

from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

from tests.support.companion import FakeSettings

from octop.infra import enterprise_client, enterprise_device
from octop.infra.control.mobile.companion import enterprise_presence
from octop.infra.control.mobile.companion.discovery import INSTALL_ID_KEY, PAIR_PATH
from octop.infra.control.mobile.companion.enterprise_presence import (
    EnterpriseLanPresence,
    build_presence_payload,
    verify_same_account_ticket,
)
from octop.infra.errors import ErrorCode, OctopError


def _fake_server(*, enterprise_url: str | None = "http://127.0.0.1:18000") -> Any:
    settings = FakeSettings()
    user_repo = SimpleNamespace(list=lambda: [SimpleNamespace(id=1), SimpleNamespace(id=2)])
    services = SimpleNamespace(
        config=SimpleNamespace(enterprise_backend_url=enterprise_url),
        settings_repo=settings,
        user_repo=user_repo,
        secret_repo=None,
    )
    server = SimpleNamespace(
        services=services,
        _enterprise_auth_sessions={
            1: {"cookies": "tb_sess=s1; tb_csrf=c1", "principal_type": "tenant_admin"},
            2: {"cookies": "tb_sess=s2; tb_csrf=c2", "principal_type": "platform_admin"},
        },
        _enterprise_device_identity={},
    )
    return server


def test_build_presence_payload_matches_lan_pairing_contract() -> None:
    settings = FakeSettings()
    payload = build_presence_payload(
        settings=settings,
        bind_host="0.0.0.0",
        port=54110,
        tls=False,
        lan_ip="192.168.145.170",
        hostname="studio.local",
    )
    assert payload == {
        "install_id": settings.data[INSTALL_ID_KEY],
        "name": "Octop @ studio",
        "kind": "octop",
        "host": "192.168.145.170",
        "port": 54110,
        "pair_path": PAIR_PATH,
        "tls": False,
    }


def test_build_presence_payload_returns_none_for_loopback_or_zero_port() -> None:
    settings = FakeSettings()
    assert (
        build_presence_payload(
            settings=settings,
            bind_host="127.0.0.1",
            port=54110,
            tls=False,
            lan_ip="192.168.145.170",
        )
        is None
    )
    assert (
        build_presence_payload(
            settings=settings,
            bind_host="0.0.0.0",
            port=0,
            tls=False,
            lan_ip="192.168.145.170",
        )
        is None
    )


async def test_publish_registers_device_publishes_and_withdraws_on_stop() -> None:
    server = _fake_server()
    calls: list[tuple[int, str, str, dict[str, Any] | None]] = []

    async def fake_request(
        _srv: Any,
        user_id: int,
        method: str,
        path: str,
        *,
        body: dict[str, Any] | None = None,
        timeout: float = 15.0,
    ) -> dict[str, Any]:
        calls.append((user_id, method, path, body))
        return {"ok": True}

    presence = EnterpriseLanPresence(
        server, enabled=True, bind_host="0.0.0.0", port=54110, tls=False, interval_s=60.0
    )
    with (
        patch.object(enterprise_presence, "lan_ipv4", return_value="192.168.145.170"),
        patch.object(enterprise_client, "request", side_effect=fake_request),
    ):
        count = await presence.publish_once()
        assert count == 1
        assert enterprise_device.is_registered(server, 1)
        assert [c[:3] for c in calls] == [
            (1, "POST", "/desktop/v1/device/register"),
            (1, "PUT", "/desktop/v1/lan-presence"),
        ]
        assert calls[1][3] is not None
        assert calls[1][3]["host"] == "192.168.145.170"
        assert calls[1][3]["port"] == 54110

        await presence.stop()
        assert calls[-1][:3] == (1, "DELETE", "/desktop/v1/lan-presence")


async def test_publish_retries_registration_on_409_device_required() -> None:
    server = _fake_server()
    # Mark already registered locally while control plane asks for re-registration.
    enterprise_device.identity(server, 1)
    enterprise_device.mark_registered(server, 1)

    seen: list[tuple[str, str]] = []
    first_put = [True]

    async def fake_request(
        _srv: Any,
        _user_id: int,
        method: str,
        path: str,
        *,
        body: dict[str, Any] | None = None,
        timeout: float = 15.0,
    ) -> dict[str, Any]:
        seen.append((method, path))
        if method == "PUT" and first_put[0]:
            first_put[0] = False
            raise OctopError(
                ErrorCode.FORBIDDEN,
                "device required",
                status=409,
                details={"reason": "device_required"},
            )
        return {"ok": True}

    presence = EnterpriseLanPresence(
        server, enabled=True, bind_host="0.0.0.0", port=54110, tls=False
    )
    with (
        patch.object(enterprise_presence, "lan_ipv4", return_value="192.168.145.170"),
        patch.object(enterprise_client, "request", side_effect=fake_request),
    ):
        assert await presence.publish_once() == 1

    assert seen == [
        ("PUT", "/desktop/v1/lan-presence"),
        ("POST", "/desktop/v1/device/register"),
        ("PUT", "/desktop/v1/lan-presence"),
    ]


async def test_publish_noop_without_enterprise_backend_or_when_disabled() -> None:
    server = _fake_server(enterprise_url=None)
    mock_req = AsyncMock()
    presence = EnterpriseLanPresence(
        server, enabled=True, bind_host="0.0.0.0", port=54110, tls=False
    )
    with patch.object(enterprise_client, "request", mock_req):
        assert await presence.publish_once() == 0
        await presence.start()
        await presence.stop()
    mock_req.assert_not_called()


async def test_verify_same_account_ticket_matches_tenant_user_and_ignores_platform_admin() -> None:
    server = _fake_server()
    called: list[tuple[int, str, dict[str, Any] | None]] = []

    async def fake_request(
        _srv: Any,
        user_id: int,
        method: str,
        path: str,
        *,
        body: dict[str, Any] | None = None,
        timeout: float = 15.0,
    ) -> dict[str, Any]:
        assert method == "POST"
        called.append((user_id, path, body))
        return {"valid": True}

    with patch.object(enterprise_client, "request", side_effect=fake_request):
        matched = await verify_same_account_ticket(
            server, ticket="pt_valid_123", phone_device_id="24094RAD4C-abc"
        )
    assert matched == 1
    assert called == [
        (
            1,
            "/desktop/v1/lan-presence/verify-ticket",
            {"ticket": "pt_valid_123", "phone_device_id": "24094RAD4C-abc"},
        )
    ]

    async def reject_request(*_a: Any, **_kw: Any) -> dict[str, Any]:
        raise OctopError(ErrorCode.FORBIDDEN, "invalid ticket", status=403)

    with patch.object(enterprise_client, "request", side_effect=reject_request):
        assert (
            await verify_same_account_ticket(
                server, ticket="pt_bad", phone_device_id="24094RAD4C-abc"
            )
            is None
        )
