"""Companion phones end to end: QR pairing, phone WebSocket, agent tool, VLM proxy."""

from __future__ import annotations

import asyncio
import json
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import replace
from typing import Any
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from langgraph.config import var_child_runnable_config
from starlette.websockets import WebSocketDisconnect

from octop.api.middleware.desktop_lan import DesktopLanMiddleware
from octop.infra.control.mobile.companion import vlm
from octop.infra.control.mobile.companion.tools import build_phone_tools
from octop.infra.server import OctopServer
from tests.support.auth import create_user, resolve_user_id, seed_openai_provider
from tests.support.companion import JPEG_B64, auth_frame, mirror_frame, progress_frame, result_frame
from tests.support.http import ASGIWebSocketSession, ws_connect

pytestmark = pytest.mark.slow

Env = tuple[httpx.AsyncClient, OctopServer, dict[str, str]]


@contextmanager
def _configurable(**kwargs: object) -> Iterator[None]:
    token = var_child_runnable_config.set({"configurable": kwargs})
    try:
        yield
    finally:
        var_child_runnable_config.reset(token)


async def _pair(client: httpx.AsyncClient, auth: dict[str, str]) -> str:
    r = await client.post("/api/mobile/companion/pairings", headers=auth)
    assert r.status_code == 200, r.text
    body = r.json()
    url = urlsplit(body["url"])
    assert url.path == "/api/mobile/companion/ws"
    assert body["expires_at"] > 0
    return parse_qs(url.query)["token"][0]


async def _phone_connect(
    app: Any, token: str, device_id: str = "Pixel-1"
) -> tuple[ASGIWebSocketSession, dict[str, Any]]:
    session = ASGIWebSocketSession(app, f"/api/mobile/companion/ws?token={token}")
    await session.connect()
    await session.send_json(auth_frame(device_id))
    # The real app sends skill.hello right after auth; the server ignores it.
    await session.send_json({"channel": "skill", "type": "skill.hello", "method": "skill.hello"})
    return session, await session.receive_json()


async def test_pair_connect_and_list(env: Env) -> None:
    client, _srv, auth = env
    token = await _pair(client, auth)
    app = client._octop_app  # type: ignore[attr-defined]
    phone, connected = await _phone_connect(app, token)
    try:
        assert connected["type"] == "connected"
        assert connected["serverSessionId"] == "Pixel-1"
        assert "vlm" not in connected  # no phone model configured yet

        devices = (await client.get("/api/mobile/companion/devices", headers=auth)).json()
        [device] = devices["devices"]
        assert device["online"] and device["model"] == "Pixel 9"

        missing = await client.get("/api/mobile/companion/devices/Pixel-1/snapshot", headers=auth)
        assert missing.status_code == 404
        await phone.send_json(mirror_frame())
        await asyncio.sleep(0.05)
        snap = await client.get("/api/mobile/companion/devices/Pixel-1/snapshot", headers=auth)
        assert snap.status_code == 200 and snap.json()["jpeg_base64"] == JPEG_B64
    finally:
        await phone.close()

    devices = (await client.get("/api/mobile/companion/devices", headers=auth)).json()
    assert devices["devices"][0]["online"] is False


async def test_successive_qrs_identify_two_independently_connected_phones(env: Env) -> None:
    client, _srv, auth = env
    app = client._octop_app  # type: ignore[attr-defined]
    endpoint = "/api/mobile/companion/pairings"
    first = (await client.post(endpoint, headers=auth)).json()
    async with ws_connect(app, first["url"]) as phone_a:
        await phone_a.send_json(auth_frame("phone-A"))
        assert (await phone_a.receive_json())["type"] == "connected"

        second = (await client.post(endpoint, headers=auth)).json()
        async with ws_connect(app, second["url"]) as phone_b:
            await phone_b.send_json(auth_frame("phone-B"))
            assert (await phone_b.receive_json())["type"] == "connected"

            devices = (await client.get("/api/mobile/companion/devices", headers=auth)).json()
            assert first["pairing_id"] != second["pairing_id"]
            assert {d["device_id"]: d["pairing_id"] for d in devices["devices"] if d["online"]} == {
                "phone-A": first["pairing_id"],
                "phone-B": second["pairing_id"],
            }


async def test_desktop_qr_pairs_over_lan_with_local_only_dashboard(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    client, srv, auth = env
    assert srv.services is not None
    lan_ip = "192.168.1.20"
    port = 51097
    monkeypatch.setattr(
        srv,
        "services",
        replace(srv.services, config=replace(srv.services.config, bind_host="0.0.0.0")),
    )
    monkeypatch.setattr("octop.api.routers.mobile.companion.lan_ipv4", lambda: lan_ip)
    app = DesktopLanMiddleware(client._octop_app)  # type: ignore[attr-defined]

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app, client=("127.0.0.1", 50000)),
        base_url=f"http://127.0.0.1:{port}",
    ) as desktop:
        res = await desktop.post("/api/mobile/companion/pairings", headers=auth)
        assert res.status_code == 200, res.text
        body = res.json()
        assert body["reachable_from_lan"] is True
        url = urlsplit(body["url"])
        assert (url.hostname, url.port) == (lan_ip, port)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app, client=("192.168.1.21", 50001)),
        base_url=f"http://{lan_ip}:{port}",
    ) as phone_http:
        assert (await phone_http.get("/api/setup/status")).status_code == 404
        assert (
            await phone_http.post("/api/mobile/companion/pairings", headers=auth)
        ).status_code == 404
        res = await phone_http.post("/api/mobile/companion/vlm/v1/chat/completions")
        assert res.status_code == 401  # Device key still required.

    class LanWebSocket(ASGIWebSocketSession):
        def _scope(self) -> dict[str, Any]:
            return {**super()._scope(), "client": ("192.168.1.21", 50002), "server": (lan_ip, port)}

    phone = LanWebSocket(app, body["url"])
    try:
        await phone.connect()
        await phone.send_json(auth_frame("Pixel-LAN"))
        assert (await phone.receive_json())["type"] == "connected"
    finally:
        await phone.close()

    mirror = LanWebSocket(app, "/api/mobile/companion/devices/Pixel-LAN/mirror")
    try:
        with pytest.raises(WebSocketDisconnect) as blocked:
            await mirror.connect()
        assert blocked.value.code == 1008
    finally:
        await mirror.close()


async def test_bad_keys_are_rejected(env: Env) -> None:
    client, _srv, auth = env
    app = client._octop_app  # type: ignore[attr-defined]
    async with ws_connect(app, "/api/mobile/companion/ws?token=bogus") as ws:
        await ws.send_json(auth_frame("Pixel-1"))
        err = await ws.receive_json()
        assert err == {
            "type": "error",
            "code": "AUTH_FAILED",
            "message": "unknown or expired pairing key",
        }
        with pytest.raises(WebSocketDisconnect) as exc:
            await ws.receive_json()
        assert exc.value.code == 4003

    token = await _pair(client, auth)
    first, _ = await _phone_connect(app, token, "Pixel-1")
    await first.close()
    async with ws_connect(app, f"/api/mobile/companion/ws?token={token}") as ws:
        await ws.send_json(auth_frame("Intruder-9"))
        assert (await ws.receive_json())["code"] == "AUTH_FAILED"


async def test_agent_tool_runs_task_on_connected_phone(env: Env) -> None:
    client, srv, auth = env
    token = await _pair(client, auth)
    app = client._octop_app  # type: ignore[attr-defined]
    phone, _connected = await _phone_connect(app, token)
    assert srv.app_runtime is not None and srv.services is not None
    hub = srv.app_runtime.companion_hub
    assert hub is not None
    tools = {t.name: t for t in build_phone_tools(hub, user_repo=srv.services.user_repo)}
    admin_id = await resolve_user_id(client, auth, "admin")

    async def phone_side() -> dict[str, Any]:
        execute = await phone.receive_json()
        assert execute["method"] == "agent.execute"
        task_id = execute["params"]["taskId"]
        await phone.send_json(progress_frame(task_id, 1))
        await phone.send_json(
            {
                "channel": "task",
                "id": f"resp_{task_id}",
                "result": {
                    "taskId": task_id,
                    "success": True,
                    "status": "completed",
                    "message": "Android 15",
                    "totalSteps": 4,
                    "duration": 31000,
                },
            }
        )
        return await phone.receive_json()

    try:
        side = asyncio.create_task(phone_side())
        with _configurable(user=str(admin_id), user_is_admin=True, locale="en"):
            listed = json.loads(await tools["phone_list_devices"].ainvoke({}))
            out = json.loads(
                await tools["phone_run_task"].ainvoke({"task": "打开设置，查看 Android 版本"})
            )
        ack = await asyncio.wait_for(side, 10)
        assert listed["devices"][0]["device_id"] == "Pixel-1"
        assert out["status"] == "completed" and out["message"] == "Android 15"
        assert out["steps"] == 4
        assert ack == {
            "channel": "task",
            "method": "agent.result_ack",
            "params": {"taskId": out["task_id"]},
        }
        url = "/api/mobile/companion/devices/Pixel-1/tasks"
        entries = (await client.get(url, headers=auth)).json()
        assert len(entries) == 1 and entries[0]["task_id"] == out["task_id"]
        assert entries[0]["state"] == "completed" and "Android 15" not in str(entries)
        detail = (await client.get(f"{url}/{out['task_id']}", headers=auth)).json()
        assert detail["terminal_ms"] and detail["steps"] == 4 and len(detail["trace"]) == 2
        assert (await client.get(url + "/missing", headers=auth)).status_code == 404
        assert (await client.get(url)).status_code in (401, 403)
        # The outcome is counted in the background; the baseline then shows it.
        for _ in range(50):
            stats = (await client.get("/api/mobile/companion/stats", headers=auth)).json()
            if stats["total"]:
                break
            await asyncio.sleep(0.05)
        assert stats["total"] == 1 and stats["success_rate"] == 1.0
        assert stats["by_status"] == {"completed": 1} and stats["by_failure_class"] == {}
        assert stats["devices"] == [
            {"device_id": "Pixel-1", "total": 1, "completed": 1, "success_rate": 1.0}
        ]
    finally:
        await phone.close()


async def test_model_choice_reaches_phone_and_proxy_forwards(env: Env) -> None:
    client, _srv, auth = env
    await seed_openai_provider(client, auth, api_key="sk-server", vision=True)
    token = await _pair(client, auth)
    app = client._octop_app  # type: ignore[attr-defined]
    phone, _connected = await _phone_connect(app, token)
    try:
        settings = (await client.get("/api/mobile/companion/settings", headers=auth)).json()
        assert settings["ready"] is False
        assert {"provider": "openai", "model": "gpt-4o", "vision": True} in settings["candidates"]

        bad = await client.put(
            "/api/mobile/companion/settings",
            headers=auth,
            json={"provider": "openai", "model": "nope"},
        )
        assert bad.status_code == 400
        r = await client.put(
            "/api/mobile/companion/settings",
            headers=auth,
            json={"provider": "openai", "model": "gpt-4o"},
        )
        assert r.status_code == 200 and r.json()["ready"] is True

        refreshed = await phone.receive_json()
        assert refreshed["type"] == "connected"
        assert refreshed["vlm"] == {
            "apiUrl": "http://testserver/api/mobile/companion/vlm/v1",
            "apiKey": token,
            "model": "gpt-4o",
            "reasoningEffort": "none",
        }
    finally:
        await phone.close()

    seen: dict[str, Any] = {}

    def upstream(request: httpx.Request) -> httpx.Response:
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return httpx.Response(200, json={"choices": [{"message": {"content": "CLICK"}}]})

    original = vlm.forward_chat_completion

    async def forward(target: Any, body: dict[str, Any]) -> Any:
        return await original(target, body, transport=httpx.MockTransport(upstream))

    proxy_path = "/api/mobile/companion/vlm/v1/chat/completions"
    with patch("octop.api.routers.mobile.companion.vlm.forward_chat_completion", forward):
        denied = await client.post(
            proxy_path, headers={"Authorization": "Bearer wrong"}, json={"messages": []}
        )
        ok = await client.post(
            proxy_path,
            headers={"Authorization": f"Bearer {token}"},
            json={"model": "step-3.7-flash", "messages": [{"role": "user", "content": "hi"}]},
        )
    assert denied.status_code == 401
    assert ok.status_code == 200, ok.text
    assert ok.json()["choices"][0]["message"]["content"] == "CLICK"
    assert seen["auth"] == "Bearer sk-server"
    assert seen["body"]["model"] == "gpt-4o"


async def test_settings_change_is_admin_only_and_devices_are_private(env: Env) -> None:
    client, _srv, auth = env
    await seed_openai_provider(client, auth)
    token = await _pair(client, auth)
    app = client._octop_app  # type: ignore[attr-defined]
    phone, _ = await _phone_connect(app, token)
    await phone.close()

    user_auth = await create_user(client, auth, username="bob", permissions=["mobile"])
    mine = (await client.get("/api/mobile/companion/devices", headers=user_auth)).json()
    assert mine["devices"] == []
    hidden = await client.get("/api/mobile/companion/devices/Pixel-1/snapshot", headers=user_auth)
    assert hidden.status_code == 404
    forbidden = await client.put(
        "/api/mobile/companion/settings",
        headers=user_auth,
        json={"provider": "openai", "model": "gpt-4o"},
    )
    assert forbidden.status_code == 403
    no_perm = await create_user(client, auth, username="carol")  # baseline: no "mobile"
    r = await client.get("/api/mobile/companion/devices", headers=no_perm)
    assert r.status_code == 403


async def test_unpair_disconnects_and_blocks_reconnect(env: Env) -> None:
    client, _srv, auth = env
    token = await _pair(client, auth)
    app = client._octop_app  # type: ignore[attr-defined]
    phone, _ = await _phone_connect(app, token)
    try:
        r = await client.delete("/api/mobile/companion/devices/Pixel-1", headers=auth)
        assert r.status_code == 204
        with pytest.raises(WebSocketDisconnect) as exc:
            await phone.receive_json()
        assert exc.value.code == 4003
    finally:
        await phone.close()
    assert (await client.get("/api/mobile/companion/devices", headers=auth)).json() == {
        "devices": []
    }
    async with ws_connect(app, f"/api/mobile/companion/ws?token={token}") as ws:
        await ws.send_json(auth_frame("Pixel-1"))
        assert (await ws.receive_json())["code"] == "AUTH_FAILED"


async def test_capabilities_advertise_companion(env: Env) -> None:
    client, _srv, auth = env
    caps = (await client.get("/api/settings/capabilities", headers=auth)).json()
    assert caps["mobile"]["companion"] is True


async def _next_raw(session: ASGIWebSocketSession) -> dict[str, Any]:
    return await session._next_event(5)  # noqa: SLF001 - binary frames need the raw event


async def test_live_mirror_relays_frames_and_actions(env: Env) -> None:
    from tests.support.companion import h264_frame
    from tests.support.http import ws_token

    client, _srv, auth = env
    token = await _pair(client, auth)
    app = client._octop_app  # type: ignore[attr-defined]
    phone, _ = await _phone_connect(app, token)
    viewer = ASGIWebSocketSession(
        app, f"/api/mobile/companion/devices/Pixel-1/mirror?token={ws_token(auth)}"
    )
    try:
        await viewer.connect()
        start = await phone.receive_json()
        assert start == {"channel": "mirror", "type": "start", "deviceId": "Pixel-1", "fps": 30}

        await phone.send_json(mirror_frame(current_app="com.android.settings"))
        assert (await viewer.receive_json())["currentApp"] == "com.android.settings"
        key = h264_frame(keyframe=True)
        await phone.send_bytes(key)
        assert (await _next_raw(viewer))["bytes"] == key

        await viewer.send_json({"type": "input_text", "text": "你好"})
        assert await phone.receive_json() == {
            "channel": "mirror",
            "type": "input_text",
            "deviceId": "Pixel-1",
            "params": {"type": "input_text", "text": "你好"},
        }
        touch = bytes([0x03]) + b"\x00" * 35
        await viewer.send_bytes(touch)
        assert (await _next_raw(phone))["bytes"] == touch
    finally:
        await viewer.close()
    # Closing the only viewer stops the phone's stream.
    assert (await phone.receive_json())["type"] == "stop"
    await phone.close()


async def test_live_mirror_requires_owner_and_valid_token(env: Env) -> None:
    from tests.support.http import ws_token

    client, _srv, auth = env
    token = await _pair(client, auth)
    app = client._octop_app  # type: ignore[attr-defined]
    phone, _ = await _phone_connect(app, token)
    bob = await create_user(client, auth, username="bob", permissions=["mobile"])
    try:
        for credential, code in (("bogus", 4001), (ws_token(bob), 4003)):
            session = ASGIWebSocketSession(
                app, f"/api/mobile/companion/devices/Pixel-1/mirror?token={credential}"
            )
            await session.connect()
            with pytest.raises(WebSocketDisconnect) as exc:
                await session.receive_json()
            assert exc.value.code == code
            await session.close()
    finally:
        await phone.close()


async def test_rename_device(env: Env) -> None:
    client, _srv, auth = env
    token = await _pair(client, auth)
    app = client._octop_app  # type: ignore[attr-defined]
    phone, _ = await _phone_connect(app, token)
    await phone.close()
    r = await client.patch(
        "/api/mobile/companion/devices/Pixel-1", headers=auth, json={"name": "测试机"}
    )
    assert r.status_code == 200 and r.json()["name"] == "测试机"
    devices = (await client.get("/api/mobile/companion/devices", headers=auth)).json()
    assert devices["devices"][0]["name"] == "测试机"
    missing = await client.patch(
        "/api/mobile/companion/devices/Ghost", headers=auth, json={"name": "x"}
    )
    assert missing.status_code == 404


async def test_enterprise_vision_follows_owner_grant_without_editing_global_settings(
    env: Env, monkeypatch: pytest.MonkeyPatch
) -> None:
    from octop.infra import enterprise_gateway as gateway

    client, server, admin = env
    member = await create_user(client, admin, username="phone-owner", permissions=["mobile"])
    uid = await resolve_user_id(client, admin, "phone-owner")
    app = client._octop_app  # type: ignore[attr-defined]
    route = "/api/mobile/companion/settings"
    models = [
        {"id": "video", "kind": "video", "capabilities": ["vision"]},
        {"id": "text", "kind": "chat", "capabilities": []},
        {"id": "other-vision", "kind": "chat", "capabilities": ["vision"]},
        {"id": "preferred", "kind": "chat", "capabilities": ["vision"], "is_default": True},
    ]
    policy = {"modules": {"mobile": "allow"}, "resources": {"model.phone.enabled": True}}

    async def upstream(
        _server: Any, owner: int, method: str, path: str, **_: Any
    ) -> dict[str, Any]:
        assert owner == uid
        if path == "/desktop/v1/policy":
            assert method == "GET"
            return policy
        assert path == gateway.TOKEN_PATH and method == "POST"
        return {
            "gateway_url": "https://example.invalid",
            "access_token": "fixture",
            "models": models,
        }

    monkeypatch.setattr(gateway.enterprise_client, "request", upstream)
    forwarded = []
    image = "data:image/jpeg;base64," + JPEG_B64

    def respond(request: httpx.Request) -> httpx.Response:
        data = json.loads(request.content)
        assert request.url.path.endswith("/enterprise/gateway/v1/chat/completions")
        assert data["messages"][0]["content"][0]["image_url"]["url"] == image
        forwarded.append(data["model"])
        return httpx.Response(200, json={"choices": []})

    real_forward = vlm.forward_chat_completion

    async def forward(target: vlm.VlmTarget, body: dict[str, Any]) -> Any:
        return await real_forward(target, body, transport=httpx.MockTransport(respond))

    monkeypatch.setattr(vlm, "forward_chat_completion", forward)
    sessions = []
    device_keys = []

    async def request_image(index: int) -> int:
        response = await client.post(
            f"{vlm.PROXY_PATH}/chat/completions",
            headers={"Authorization": "Bearer " + device_keys[index]},
            json={
                "model": "ignored-phone-choice",
                "messages": [
                    {
                        "role": "user",
                        "content": [{"type": "image_url", "image_url": {"url": image}}],
                    }
                ],
            },
        )
        return response.status_code

    try:
        for i, owner in enumerate([member, member, admin]):
            device_keys.append(await _pair(client, owner))
            phone, hello = await _phone_connect(app, device_keys[-1], f"handset-{i}")
            assert "vlm" not in hello
            sessions.append(phone)
        await gateway.sync_provider(server, uid, policy=policy)
        for phone in sessions[:2]:
            payload = await phone.receive_json(timeout=4)
            assert payload["vlm"]["model"] == "preferred"
            assert payload["vlm"]["apiUrl"].endswith(vlm.PROXY_PATH)
        assert "vlm" not in await sessions[2].receive_json(timeout=4)
        assert await request_image(0) == 200
        assert await request_image(1) == 200
        assert await request_image(2) == 503
        assert forwarded == ["preferred", "preferred"]
        result = (await client.get(route, headers=member)).json()
        assert result["ready"] and result["automatic"] and result["model"] == "preferred"
        assert not vlm.load_settings(server.services.settings_repo).configured
        other = (await client.get(route, headers=admin)).json()
        assert not other["ready"] and all(
            c["provider"] != "enterprise" for c in other["candidates"]
        )
        denied = await client.put(
            route, headers=member, json={"provider": "enterprise", "model": "other-vision"}
        )
        assert denied.status_code == 403
        devices = (await client.get("/api/mobile/companion/devices", headers=member)).json()[
            "devices"
        ]
        assert len(devices) == 2 and all(device["vlm_ready"] for device in devices)
        # A removed default can never pin the old alias. Re-synchronize without the dashboard.
        models.pop()
        object.__setattr__(
            server.services.config, "enterprise_backend_url", "https://example.invalid"
        )
        await gateway.refresh_managed_owner(server, uid)
        for phone in sessions[:2]:
            assert (await phone.receive_json(timeout=4))["vlm"]["model"] == "other-vision"
        assert await request_image(1) == 200
        assert forwarded[-1] == "other-vision"
        policy["resources"]["model.phone.enabled"] = False
        await gateway.sync_provider(server, uid, policy=policy)
        for phone in sessions[:2]:
            assert "vlm" not in await phone.receive_json(timeout=4)
        assert not (await client.get(route, headers=member)).json()["ready"]
        assert await request_image(1) == 503
        assert len(forwarded) == 3
        assert all(
            not device["vlm_ready"]
            for device in (
                await client.get("/api/mobile/companion/devices", headers=member)
            ).json()["devices"]
        )
    finally:
        for phone in sessions:
            await phone.close()


async def test_history_snapshot_is_bound_to_original_receipt_and_never_cached(env: Env) -> None:
    client, server, admin = env
    key = await _pair(client, admin)
    app = client._octop_app  # type: ignore[attr-defined]
    phone, _ = await _phone_connect(app, key)
    path = "/api/mobile/companion/devices/Pixel-1/tasks"
    try:
        await phone.send_json(
            result_frame(
                "saved",
                message="do not include task text",
                extra={"runtime": {"coverage": "partial", "apiKey": "ignore this"}},
            )
        )
        assert (await phone.receive_json())["method"] == "agent.result_ack"
    finally:
        await phone.close()
    other = await create_user(client, admin, username="phone-auditor", permissions=["mobile"])
    unprivileged = await create_user(client, admin, username="no-phone-access")
    for url in (path, path + "/saved", path + "/saved/snapshot"):
        response = await client.get(url, headers=admin)
        assert response.status_code == 200 and "no-store" in response.headers["cache-control"]
        assert "do not include" not in response.text and "ignore this" not in response.text
        if url.endswith("snapshot"):
            assert response.json() == {"jpeg_base64": JPEG_B64}
        if url.endswith("saved"):
            assert response.json()["summary"] == {"coverage": "partial"}
        assert (await client.get(url, headers=other)).status_code == 404
        assert (await client.get(url, headers=unprivileged)).status_code == 403
    schema = app.openapi()["paths"]
    assert "/api/mobile/companion/devices/{device_id}/tasks/{task_id}" in schema
    assert server.app_runtime and server.app_runtime.companion_hub
    assert await server.app_runtime.companion_hub.unpair("Pixel-1")
    assert (await client.get(path + "/saved/snapshot", headers=admin)).status_code == 404
