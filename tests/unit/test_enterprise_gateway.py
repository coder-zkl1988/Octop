from __future__ import annotations

import asyncio
import json
import time
from types import SimpleNamespace
from typing import Any

import httpx
import pytest

from octop.infra import enterprise_gateway as eg
from octop.infra.errors import ErrorCode, OctopError


class FakeRepo:
    """In-memory stand-in for ProviderRepo with the calls the module uses."""

    def __init__(self) -> None:
        self.rows: dict[int, SimpleNamespace] = {}
        self._next = 1

    def get_by_name(self, name: str) -> SimpleNamespace | None:
        return next((row for row in self.rows.values() if row.name == name), None)

    def create(self, **fields: Any) -> int:
        row_id = self._next
        self._next += 1
        self.rows[row_id] = SimpleNamespace(id=row_id, enabled=True, **fields)
        return row_id

    def update(self, provider_id: int, **fields: Any) -> None:
        row = self.rows[provider_id]
        for key, value in fields.items():
            setattr(row, key, value)

    def delete(self, provider_id: int) -> None:
        self.rows.pop(provider_id, None)


CONFIG = SimpleNamespace(bind_host="0.0.0.0", port=61077)
MODELS = (
    {"id": "tabby-fast", "name": "Fast", "is_default": False},
    {"id": "tabby-default", "name": "Default", "is_default": True},
)


def _server(repo: FakeRepo | None = None) -> SimpleNamespace:
    changed: list[str] = []

    class Registry:
        async def on_provider_changed(
            self, *, provider_name: str | None = None, defer_reload: bool = False
        ) -> None:
            changed.append(str(provider_name))

    return SimpleNamespace(
        services=SimpleNamespace(provider_repo=repo or FakeRepo(), config=CONFIG),
        app_runtime=SimpleNamespace(agent_registry=Registry()),
        changed=changed,
    )


def _token_payload(token: str = "tok-1", ttl: int = 900) -> dict[str, Any]:
    return {
        "access_token": token,
        "expires_in": ttl,
        "gateway_url": "http://gw.test/",
        "models": [
            {"id": "tabby-fast", "name": "Fast"},
            {"id": "tabby-default", "name": "Default", "is_default": True},
        ],
    }


# -- provider row -----------------------------------------------------------


def test_local_base_url_is_loopback_on_this_launchs_port() -> None:
    assert eg.local_base_url(CONFIG) == (
        "http://127.0.0.1:61077/api/internal/enterprise/gateway/v1"
    )


def test_upsert_creates_a_managed_row_with_default_model_first() -> None:
    repo = FakeRepo()
    assert eg.upsert_provider(repo, CONFIG, 7, MODELS) is True
    row = eg.managed_row(repo)
    assert row is not None and row.kind == "openai" and row.api_key
    assert [m["id"] for m in json.loads(row.models_json)] == ["tabby-default", "tabby-fast"]
    assert eg.owner_user_id(row) == 7
    assert eg.upsert_provider(repo, CONFIG, 7, MODELS) is False, "unchanged models are a no-op"


def test_upsert_keeps_the_local_key_and_follows_model_changes() -> None:
    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    key = eg.managed_row(repo).api_key
    assert eg.upsert_provider(repo, CONFIG, 7, MODELS[:1]) is True
    row = eg.managed_row(repo)
    assert row.api_key == key
    assert [m["id"] for m in json.loads(row.models_json)] == ["tabby-fast"]


def test_no_cloud_models_removes_the_row() -> None:
    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    assert eg.upsert_provider(repo, CONFIG, 7, ()) is True
    assert repo.get_by_name("enterprise") is None


def test_a_users_own_provider_named_enterprise_is_never_touched() -> None:
    repo = FakeRepo()
    repo.create(
        name="enterprise",
        kind="openai",
        base_url="https://mine",
        api_key="k",
        extra_json=None,
        models_json="[]",
        note=None,
    )
    assert eg.upsert_provider(repo, CONFIG, 7, MODELS) is False
    assert eg.managed_row(repo) is None
    assert repo.get_by_name("enterprise").base_url == "https://mine"


def test_refresh_address_follows_a_new_port() -> None:
    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    moved = SimpleNamespace(bind_host="127.0.0.1", port=50001)
    assert eg.refresh_address(repo, moved) is True
    assert eg.managed_row(repo).base_url.startswith("http://127.0.0.1:50001/")
    assert eg.refresh_address(repo, moved) is False


# -- tokens -----------------------------------------------------------------


def test_grant_is_cached_until_close_to_expiry(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[str] = []

    async def request(server, user_id, method, path, **kwargs):
        calls.append(path)
        return _token_payload(f"tok-{len(calls)}")

    monkeypatch.setattr(eg.enterprise_client, "request", request)
    server = _server()

    async def run() -> None:
        first = await eg.grant_for(server, 7)
        assert first.token == "tok-1" and first.gateway_url == "http://gw.test"
        assert (await eg.grant_for(server, 7)).token == "tok-1"
        eg._cache(server)[7] = eg.GatewayGrant("old", "http://gw.test", (), time.time() + 60)
        assert (await eg.grant_for(server, 7)).token == "tok-2"

    asyncio.run(run())
    assert calls == [eg.TOKEN_PATH, eg.TOKEN_PATH]


def test_concurrent_requests_mint_one_token(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    async def request(*args, **kwargs):
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.01)
        return _token_payload()

    monkeypatch.setattr(eg.enterprise_client, "request", request)
    server = _server()

    async def run() -> None:
        await asyncio.gather(*(eg.grant_for(server, 7) for _ in range(5)))

    asyncio.run(run())
    assert calls == 1


def test_sync_provider_writes_the_row_and_reloads_agents(monkeypatch: pytest.MonkeyPatch) -> None:
    async def request(*args, **kwargs):
        return _token_payload()

    monkeypatch.setattr(eg.enterprise_client, "request", request)
    server = _server()
    asyncio.run(eg.sync_provider(server, 7))
    assert eg.managed_row(server.services.provider_repo) is not None
    assert server.changed == ["enterprise"]


def test_sync_provider_survives_an_expired_session(monkeypatch: pytest.MonkeyPatch) -> None:
    async def request(*args, **kwargs):
        raise OctopError(ErrorCode.TOKEN_EXPIRED, "enterprise session expired", status=401)

    monkeypatch.setattr(eg.enterprise_client, "request", request)
    server = _server()
    asyncio.run(eg.sync_provider(server, 7))
    assert server.changed == []


def test_remove_provider_only_removes_the_signed_out_members_row() -> None:
    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    server = _server(repo)
    asyncio.run(eg.remove_provider(server, 8))
    assert eg.managed_row(repo) is not None
    asyncio.run(eg.remove_provider(server, 7))
    assert eg.managed_row(repo) is None
    assert server.changed == ["enterprise"]


# -- forwarding -------------------------------------------------------------


def test_forward_streams_with_a_bearer_token_and_retries_once_on_401(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tokens = iter(["stale", "fresh"])

    async def request(*args, **kwargs):
        return _token_payload(next(tokens))

    monkeypatch.setattr(eg.enterprise_client, "request", request)
    seen: list[tuple[str, str, bytes, str | None]] = []

    def handler(req: httpx.Request) -> httpx.Response:
        seen.append(
            (
                str(req.url),
                req.headers["authorization"],
                req.content,
                req.headers.get("x-tabby-thread-id"),
            )
        )
        if req.headers["authorization"] == "Bearer stale":
            return httpx.Response(401, json={"error": {"code": "token_expired"}})
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream; charset=utf-8"},
            content=b'data: {"x":1}\n\ndata: [DONE]\n\n',
        )

    server = _server()

    async def run() -> bytes:
        result = await eg.forward(
            server,
            7,
            "/v1/chat/completions",
            content=b'{"model":"tabby-default","stream":true}',
            headers={"X-Tabby-Thread-Id": "t-1"},
            transport=httpx.MockTransport(handler),
        )
        assert result.status_code == 200 and result.media_type == "text/event-stream"
        return b"".join([chunk async for chunk in result.body])

    body = asyncio.run(run())
    assert body.endswith(b"data: [DONE]\n\n")
    assert [item[1] for item in seen] == ["Bearer stale", "Bearer fresh"]
    assert seen[-1][0] == "http://gw.test/v1/chat/completions"
    assert seen[-1][2] == b'{"model":"tabby-default","stream":true}'
    assert seen[-1][3] == "t-1"


def test_forward_passes_gateway_errors_through(monkeypatch: pytest.MonkeyPatch) -> None:
    async def request(*args, **kwargs):
        return _token_payload()

    monkeypatch.setattr(eg.enterprise_client, "request", request)

    def handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(402, json={"error": {"code": "insufficient_balance"}})

    async def run() -> tuple[int, bytes]:
        result = await eg.forward(
            _server(),
            7,
            "/v1/chat/completions",
            content=b"{}",
            transport=httpx.MockTransport(handler),
        )
        return result.status_code, b"".join([c async for c in result.body])

    status, body = asyncio.run(run())
    assert status == 402 and b"insufficient_balance" in body


# -- loopback route -----------------------------------------------------------


def _route_request(authorization: str | None, body: bytes = b"{}") -> Any:
    from starlette.requests import Request

    headers = [(b"x-tabby-thread-id", b"t-9")]
    if authorization:
        headers.append((b"authorization", authorization.encode()))

    async def receive() -> dict[str, Any]:
        return {"type": "http.request", "body": body, "more_body": False}

    scope = {"type": "http", "method": "POST", "path": "/", "headers": headers}
    return Request(scope, receive)


def test_route_rejects_a_wrong_local_key() -> None:
    from octop.api.routers.enterprise_internal import enterprise_gateway_chat

    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    server = _server(repo)

    async def run() -> int:
        response = await enterprise_gateway_chat(
            _route_request("Bearer wrong"), authorization="Bearer wrong", server=server
        )
        return response.status_code

    assert asyncio.run(run()) == 401


def test_route_forwards_as_the_rows_owner(monkeypatch: pytest.MonkeyPatch) -> None:
    from octop.api.routers.enterprise_internal import enterprise_gateway_chat

    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    key = eg.managed_row(repo).api_key
    calls: list[tuple[int, str, dict[str, str]]] = []

    async def forward(server, user_id, path, *, method, content, headers):
        calls.append((user_id, path, headers))

        async def body():
            yield b'{"ok":true}'

        return eg.Forwarded(200, "application/json", body())

    monkeypatch.setattr(eg, "forward", forward)

    async def run() -> int:
        auth = f"Bearer {key}"
        response = await enterprise_gateway_chat(
            _route_request(auth), authorization=auth, server=_server(repo)
        )
        return response.status_code

    assert asyncio.run(run()) == 200
    assert calls == [(7, "/v1/chat/completions", {"X-Tabby-Thread-Id": "t-9"})]


def test_route_explains_an_expired_enterprise_session(monkeypatch: pytest.MonkeyPatch) -> None:
    from octop.api.routers.enterprise_internal import enterprise_gateway_chat

    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    key = eg.managed_row(repo).api_key

    async def forward(*args, **kwargs):
        raise OctopError(ErrorCode.TOKEN_EXPIRED, "enterprise session expired", status=401)

    monkeypatch.setattr(eg, "forward", forward)

    async def run() -> tuple[int, dict[str, Any]]:
        auth = f"Bearer {key}"
        response = await enterprise_gateway_chat(
            _route_request(auth), authorization=auth, server=_server(repo)
        )
        return response.status_code, json.loads(response.body)

    status, body = asyncio.run(run())
    assert status == 401
    assert body["error"]["code"] == "enterprise_session_expired"


# -- sign-out -----------------------------------------------------------------


def test_sign_out_cancels_an_in_flight_sync_so_the_row_stays_gone(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    started = asyncio.Event()

    async def request(*args, **kwargs):
        started.set()
        await asyncio.sleep(10)  # control plane still answering at sign-out
        return _token_payload()

    monkeypatch.setattr(eg.enterprise_client, "request", request)
    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    server = _server(repo)

    async def run() -> None:
        eg.schedule_sync(server, 7)
        await started.wait()
        await eg.remove_provider(server, 7)
        await asyncio.sleep(0)

    asyncio.run(run())
    assert eg.managed_row(repo) is None
    assert not eg._sync_tasks(server)
    assert server.changed == ["enterprise"]


def test_schedule_sync_runs_one_task_per_member(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    async def request(*args, **kwargs):
        nonlocal calls
        calls += 1
        await asyncio.sleep(0.01)
        return _token_payload()

    monkeypatch.setattr(eg.enterprise_client, "request", request)
    server = _server()

    async def run() -> None:
        for _ in range(3):
            eg.schedule_sync(server, 7)
        await eg._sync_tasks(server)[7]

    asyncio.run(run())
    assert calls == 1


def test_logout_endpoint_removes_the_members_cloud_models() -> None:
    from octop.api.routers.auth import logout

    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    server = _server(repo)
    audit: list[str] = []
    server.services.audit_repo = SimpleNamespace(write=lambda **kw: audit.append(kw["action"]))
    user = SimpleNamespace(id=7, username="member@example.test")

    response = asyncio.run(logout(user=user, server=server))
    assert response.status_code == 204
    assert eg.managed_row(repo) is None
    assert audit == ["auth.logout"]


def test_logout_succeeds_even_if_removal_fails(monkeypatch: pytest.MonkeyPatch) -> None:
    from octop.api.routers.auth import logout

    async def broken(*args, **kwargs):
        raise RuntimeError("db locked")

    monkeypatch.setattr(eg, "remove_provider", broken)
    server = _server()
    server.services.audit_repo = SimpleNamespace(write=lambda **kw: None)
    response = asyncio.run(logout(user=SimpleNamespace(id=7, username="u"), server=server))
    assert response.status_code == 204


@pytest.mark.asyncio
async def test_logout_clears_only_its_session_and_defers_agent_reload() -> None:
    from octop.api.routers.auth import logout

    server = _server()
    eg.upsert_provider(server.services.provider_repo, CONFIG, 7, MODELS)
    persisted = {"enterprise:session:7": b'{"cookies":"example"}', "enterprise:session:8": b"{}"}
    server.services.secret_repo = SimpleNamespace(get=persisted.get, delete=persisted.pop)
    server.services.audit_repo = SimpleNamespace(write=lambda **kw: None)
    server._enterprise_auth_sessions = {8: {"cookies": "other"}}
    notifications = []

    async def changed(*, provider_name: str, defer_reload: bool = False) -> None:
        notifications.append((provider_name, defer_reload))

    async def withdraw(uid: int) -> None:
        assert eg.enterprise_client.session_entry(server, uid)["cookies"] == "example"

    server.enterprise_lan_presence = SimpleNamespace(withdraw_user=withdraw)
    server.app_runtime.agent_registry.on_provider_changed = changed
    response = await logout(user=SimpleNamespace(id=7, username="member"), server=server)
    assert response.status_code == 204
    assert notifications == [("enterprise", True)]
    assert set(server._enterprise_auth_sessions) == {8}
    assert set(persisted) == {"enterprise:session:8"}
    with pytest.raises(OctopError) as exc:
        eg.enterprise_client.session_entry(server, 7)
    assert exc.value.code == ErrorCode.TOKEN_EXPIRED


@pytest.mark.asyncio
async def test_slow_logout_cannot_remove_the_next_login() -> None:
    from octop.api.routers.auth import logout

    server = _server()
    server.services.audit_repo = SimpleNamespace(write=lambda **kw: None)
    server._enterprise_auth_sessions = {7: {"cookies": "previous"}}
    eg.upsert_provider(server.services.provider_repo, CONFIG, 7, MODELS)

    async def withdraw(uid: int) -> None:
        server._enterprise_auth_sessions[uid] = {"cookies": "new"}

    server.enterprise_lan_presence = SimpleNamespace(withdraw_user=withdraw)
    response = await logout(user=SimpleNamespace(id=7, username="member"), server=server)
    assert response.status_code == 204
    assert response.headers.get("X-Octop-Keep-Desktop-Policy") == "1"
    assert eg.enterprise_client.session_entry(server, 7)["cookies"] == "new"
    assert eg.managed_row(server.services.provider_repo) is not None


def test_logout_of_another_local_user_keeps_the_members_row() -> None:
    from octop.api.routers.auth import logout

    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    server = _server(repo)
    server.services.audit_repo = SimpleNamespace(write=lambda **kw: None)
    eg.enterprise_client.set_foreground(server, 7)
    response = asyncio.run(logout(user=SimpleNamespace(id=8, username="other"), server=server))
    assert response.headers.get("X-Octop-Keep-Desktop-Policy") == "1"
    assert eg.managed_row(repo) is not None


def test_multi_kind_sync_isolates_chat_wires_knowledge_and_voice(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from octop.infra.agents.providers.resolved import list_resolved_models
    from octop.infra.knowledge.model_options import remote_models

    payload = {
        "access_token": "tok-multi",
        "expires_in": 900,
        "gateway_url": "http://gw.test/",
        "models": [
            {
                "id": "tabby-4o",
                "name": "GPT-4o",
                "kind": "chat",
                "capabilities": ["vision"],
                "is_default": True,
            },
            {"id": "tabby-embed", "name": "Embed", "kind": "embedding"},
            {"id": "tabby-rerank", "name": "Rerank", "kind": "rerank"},
            {"id": "tabby-img", "name": "Image", "kind": "image"},
            {"id": "tabby-vid", "name": "Video", "kind": "video"},
            {"id": "tabby-tts", "name": "TTS", "kind": "tts"},
            {"id": "tabby-stt", "name": "STT", "kind": "stt"},
            {"id": "tabby-search", "name": "Search", "kind": "search"},
        ],
    }

    async def request(*args: Any, **kwargs: Any) -> dict[str, Any]:
        return payload

    monkeypatch.setattr(eg.enterprise_client, "request", request)
    repo = FakeRepo()
    voice_repo = FakeRepo()
    server = _server(repo)
    server.services.voice_provider_repo = voice_repo

    asyncio.run(eg.sync_provider(server, 7))
    row = eg.managed_row(repo)
    assert row is not None
    row.get_models = lambda: json.loads(row.models_json)

    # Chat picker ONLY receives chat models, with vision input preserved!
    resolved = list_resolved_models([row])
    assert [m["model"] for m in resolved] == ["tabby-4o"]
    assert resolved[0]["input"] == ["text", "image"]

    # Knowledge base sees embedding & rerank models automatically!
    assert [m["id"] for m in remote_models(row, "embedding")] == ["tabby-embed"]
    assert [m["id"] for m in remote_models(row, "rerank")] == ["tabby-rerank"]

    # Managed voice provider is created with both TTS & STT aliases.
    vrow = eg.managed_voice_row(voice_repo)
    assert vrow is not None
    assert vrow.kind == "openai"
    assert vrow.capability == "both"
    assert vrow.base_url == eg.local_base_url(CONFIG)
    vextra = json.loads(vrow.extra_json)
    assert vextra["tts_model"] == "tabby-tts"
    assert vextra["stt_model"] == "tabby-stt"

    # Removing enterprise removes BOTH managed rows.
    asyncio.run(eg.remove_provider(server, 7))
    assert eg.managed_row(repo) is None
    assert eg.managed_voice_row(voice_repo) is None


def test_grant_falls_back_to_legacy_chat_token_on_404(monkeypatch: pytest.MonkeyPatch) -> None:
    paths: list[str] = []

    async def request(
        _server: Any, _user_id: int, _method: str, path: str, **_kw: Any
    ) -> dict[str, Any]:
        paths.append(path)
        if path == eg.TOKEN_PATH:
            raise OctopError(ErrorCode.NOT_FOUND, "not found", status=404)
        return _token_payload("tok-legacy")

    monkeypatch.setattr(eg.enterprise_client, "request", request)
    grant = asyncio.run(eg.grant_for(_server(), 7))
    assert grant.token == "tok-legacy"
    assert paths == [eg.TOKEN_PATH, eg.LEGACY_TOKEN_PATH]


def test_voice_ssrf_guard_allows_only_trusted_enterprise_loopback() -> None:
    from octop.infra.db.repos.voice_providers import VoiceProviderRow
    from octop.infra.voice.adapters import _guard_voice_base_url, _is_trusted_enterprise_proxy

    trusted = VoiceProviderRow(
        id=1,
        name="enterprise",
        kind="openai",
        capability="both",
        base_url="http://127.0.0.1:61077/api/internal/enterprise/gateway/v1",
        api_key="local-secret",
        extra_json=json.dumps({"integration": "enterprise_gateway", "tts_model": "tabby-tts"}),
        note=None,
        enabled=1,
        created_at=0,
        updated_at=0,
    )
    assert _is_trusted_enterprise_proxy(trusted, trusted.base_url or "") is True
    asyncio.run(_guard_voice_base_url(trusted.base_url or "", row=trusted))

    untrusted = VoiceProviderRow(
        id=2,
        name="custom",
        kind="openai",
        capability="both",
        base_url="http://127.0.0.1:61077/api/internal/enterprise/gateway/v1",
        api_key="k",
        extra_json=json.dumps({}),
        note=None,
        enabled=1,
        created_at=0,
        updated_at=0,
    )
    assert _is_trusted_enterprise_proxy(untrusted, untrusted.base_url or "") is False
    with pytest.raises(ValueError):
        asyncio.run(_guard_voice_base_url(untrusted.base_url or "", row=untrusted))

    wrong_path = VoiceProviderRow(
        id=3,
        name="enterprise",
        kind="openai",
        capability="both",
        base_url="http://127.0.0.1:61077/evil",
        api_key="k",
        extra_json=json.dumps({"integration": "enterprise_gateway"}),
        note=None,
        enabled=1,
        created_at=0,
        updated_at=0,
    )
    assert _is_trusted_enterprise_proxy(wrong_path, wrong_path.base_url or "") is False


def test_internal_proxy_routes_forward_embeddings_images_audio_video(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from starlette.requests import Request

    from octop.api.routers.enterprise_internal import (
        enterprise_gateway_audio_speech,
        enterprise_gateway_audio_transcriptions,
        enterprise_gateway_embeddings,
        enterprise_gateway_images,
        enterprise_gateway_video_create,
        enterprise_gateway_video_get,
    )

    repo = FakeRepo()
    eg.upsert_provider(repo, CONFIG, 7, MODELS)
    local_key = eg.managed_row(repo).api_key
    server = _server(repo)
    forwarded: list[tuple[str, str, str | None, bytes | None]] = []

    async def fake_forward(
        _server: Any,
        _user_id: int,
        path: str,
        *,
        method: str = "POST",
        content: bytes | None = None,
        headers: dict[str, str] | None = None,
    ) -> eg.Forwarded:
        ct = (headers or {}).get("Content-Type")
        forwarded.append((method, path, ct, content))

        async def body():
            yield b'{"ok":true}'

        return eg.Forwarded(status_code=200, media_type="application/json", body=body())

    monkeypatch.setattr(eg, "forward", fake_forward)

    def make_req(method: str, body: bytes, content_type: str = "application/json") -> Request:
        async def receive() -> dict[str, Any]:
            return {"type": "http.request", "body": body, "more_body": False}

        scope = {
            "type": "http",
            "method": method,
            "path": "/test",
            "headers": [(b"content-type", content_type.encode())],
        }
        return Request(scope, receive)

    auth = f"Bearer {local_key}"
    asyncio.run(
        enterprise_gateway_embeddings(make_req("POST", b'{"model":"tabby-embed"}'), auth, server)
    )
    asyncio.run(enterprise_gateway_images(make_req("POST", b'{"model":"tabby-img"}'), auth, server))
    asyncio.run(
        enterprise_gateway_audio_speech(make_req("POST", b'{"model":"tabby-tts"}'), auth, server)
    )
    asyncio.run(
        enterprise_gateway_audio_transcriptions(
            make_req("POST", b"--b\r\n", "multipart/form-data; boundary=b"), auth, server
        )
    )
    asyncio.run(
        enterprise_gateway_video_create(make_req("POST", b'{"model":"tabby-vid"}'), auth, server)
    )
    asyncio.run(enterprise_gateway_video_get("vid_123", make_req("GET", b""), auth, server))

    assert [(m, p, ct) for m, p, ct, _ in forwarded] == [
        ("POST", "/v1/embeddings", None),
        ("POST", "/v1/images/generations", None),
        ("POST", "/v1/audio/speech", None),
        ("POST", "/v1/audio/transcriptions", "multipart/form-data; boundary=b"),
        ("POST", "/v1/videos/generations", None),
        ("GET", "/v1/videos/generations/vid_123", None),
    ]


def test_active_enterprise_voice_resets_to_browser_on_capability_drop_and_logout() -> None:
    class FakeSettings:
        def __init__(self) -> None:
            self.data: dict[str, str] = {
                "active_stt_provider": "enterprise",
                "active_tts_provider": "enterprise",
            }

        def get(self, key: str) -> str | None:
            return self.data.get(key)

        def set(self, key: str, value: str) -> None:
            self.data[key] = value

    repo = FakeRepo()
    voice_repo = FakeRepo()
    settings = FakeSettings()
    models = (
        {"id": "tabby-4o", "name": "GPT-4o", "kind": "chat"},
        {"id": "tabby-tts", "name": "TTS", "kind": "tts"},
        {"id": "tabby-stt", "name": "STT", "kind": "stt"},
    )
    eg.upsert_provider(repo, CONFIG, 7, models)
    eg.upsert_voice_provider(voice_repo, repo, CONFIG, 7, models, settings_repo=settings)
    assert settings.get("active_stt_provider") == "enterprise"
    assert settings.get("active_tts_provider") == "enterprise"

    # Drop STT alias -> only active_stt_provider resets to browser; TTS stays enterprise!
    tts_only = (
        {"id": "tabby-4o", "name": "GPT-4o", "kind": "chat"},
        {"id": "tabby-tts", "name": "TTS", "kind": "tts"},
    )
    eg.upsert_voice_provider(voice_repo, repo, CONFIG, 7, tts_only, settings_repo=settings)
    assert settings.get("active_stt_provider") == "browser"
    assert settings.get("active_tts_provider") == "enterprise"

    # Sign out -> active_tts_provider also resets to browser!
    server = _server(repo)
    server.services.voice_provider_repo = voice_repo
    server.services.settings_repo = settings
    asyncio.run(eg.remove_provider(server, 7))
    assert eg.managed_voice_row(voice_repo) is None
    assert settings.get("active_tts_provider") == "browser"


def test_vlm_and_probe_skip_non_chat_enterprise_models() -> None:
    from octop.infra.agents.providers.model_flags import is_vision_model
    from octop.infra.agents.providers.probe import _probe_model_id
    from octop.infra.control.mobile.companion.vlm import list_candidates

    # An image-generation alias containing "-image" must NOT be flagged as a vision chat model.
    assert is_vision_model({"id": "tabby-gpt-image", "task": "image"}) is False
    assert is_vision_model({"id": "tabby-4o", "task": "chat", "input": ["text", "image"]}) is True

    # Phone VLM candidate list must exclude image/video/tts/stt/embedding/rerank aliases.
    multi_models = [
        {"id": "tabby-gpt-image", "task": "image", "enabled": True},
        {"id": "tabby-embed", "task": "embedding", "embedding": True, "enabled": True},
        {"id": "tabby-tts", "task": "tts", "enabled": True},
        {"id": "tabby-4o", "task": "chat", "input": ["text", "image"], "enabled": True},
    ]
    provider = SimpleNamespace(
        name="enterprise",
        kind="openai",
        enabled=True,
        base_url="http://127.0.0.1:8000/api/internal/enterprise/gateway/v1",
        api_key="local-secret",
        get_models=lambda: multi_models,
    )
    lookup = SimpleNamespace(list_all=lambda: [provider], get_by_name=lambda n: provider)
    candidates = list_candidates(lookup)
    assert [(c.model, c.vision) for c in candidates] == [("tabby-4o", True)]

    # Provider connectivity probe picks the chat model first even when non-chat models precede it.
    assert _probe_model_id(provider, None) == "tabby-4o"

    # When a provider only has embedding + image models, probe prefers the embedding model.
    non_chat_provider = SimpleNamespace(
        name="enterprise",
        kind="openai",
        enabled=True,
        base_url="http://127.0.0.1:8000/api/internal/enterprise/gateway/v1",
        api_key="local-secret",
        get_models=lambda: multi_models[:2],
    )
    assert _probe_model_id(non_chat_provider, None) == "tabby-embed"
