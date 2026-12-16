"""Phone-side VLM: model choice, candidates, payload and the proxy forwarder."""

from __future__ import annotations

import json
from types import SimpleNamespace
from typing import Any

import httpx
from tests.support.companion import FakeSettings

from octop.infra.control.mobile.companion import vlm


def _provider(
    name: str,
    *,
    kind: str = "openai",
    enabled: int = 1,
    api_key: str | None = "sk-up",
    models: list[dict[str, Any]] | None = None,
) -> SimpleNamespace:
    entries = models if models is not None else [{"id": "gpt-4o"}, {"id": "text-only"}]
    return SimpleNamespace(
        name=name,
        kind=kind,
        enabled=enabled,
        base_url="https://up.example/v1/",
        api_key=api_key,
        get_models=lambda: entries,
    )


class _Providers:
    def __init__(self, *rows: SimpleNamespace) -> None:
        self.rows = list(rows)

    def get_by_name(self, name: str) -> SimpleNamespace | None:
        return next((r for r in self.rows if r.name == name), None)

    def list_all(self) -> list[SimpleNamespace]:
        return self.rows


def test_settings_round_trip_and_defaults() -> None:
    settings = FakeSettings()
    assert not vlm.load_settings(settings).configured
    vlm.save_settings(settings, vlm.VlmSettings("step", "step-3.7-flash", 8192))
    loaded = vlm.load_settings(settings)
    assert (loaded.provider, loaded.model, loaded.max_tokens) == ("step", "step-3.7-flash", 8192)
    settings.data[vlm.SETTINGS_KEY] = "[]"
    assert not vlm.load_settings(settings).configured


def test_candidates_only_usable_openai_providers_vision_first() -> None:
    providers = _Providers(
        _provider("b-openai"),
        _provider("claude", kind="anthropic"),
        _provider("off", enabled=0),
        _provider("keyless", api_key=None),
    )
    candidates = vlm.list_candidates(providers)
    assert [(c.provider, c.model, c.vision) for c in candidates] == [
        ("b-openai", "gpt-4o", True),
        ("b-openai", "text-only", False),
    ]


def test_resolve_target_requires_configured_usable_provider() -> None:
    settings = FakeSettings()
    providers = _Providers(_provider("p"))
    assert vlm.resolve_target(settings, providers) is None
    vlm.save_settings(settings, vlm.VlmSettings("p", "gpt-4o"))
    target = vlm.resolve_target(settings, providers)
    assert target is not None
    assert target.base_url == "https://up.example/v1" and target.model == "gpt-4o"
    providers.rows[0].enabled = 0
    assert vlm.resolve_target(settings, providers) is None


def test_resolve_target_rejects_non_vision_model() -> None:
    settings = FakeSettings()
    providers = _Providers(_provider("p", models=[{"id": "text-only"}]))
    vlm.save_settings(settings, vlm.VlmSettings("p", "text-only"))
    assert vlm.resolve_target(settings, providers) is None


def test_phone_payload_points_at_proxy_with_device_key() -> None:
    assert vlm.phone_vlm_payload("http://h:8088", "dev-key", None) is None
    target = vlm.VlmTarget("https://up/v1", "sk-up", "gpt-4o", max_tokens=4096)
    payload = vlm.phone_vlm_payload("http://h:8088/", "dev-key", target)
    assert payload == {
        "apiUrl": "http://h:8088/api/mobile/companion/vlm/v1",
        "apiKey": "dev-key",
        "model": "gpt-4o",
        "reasoningEffort": "none",
        "maxTokens": 4096,
    }
    assert "sk-up" not in json.dumps(payload)


async def test_forward_pins_model_and_uses_server_key() -> None:
    seen: dict[str, Any] = {}

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["auth"] = request.headers["authorization"]
        seen["body"] = json.loads(request.content)
        return httpx.Response(
            200,
            headers={"content-type": "text/event-stream; charset=utf-8"},
            content=b'data: {"choices":[]}\n\ndata: [DONE]\n\n',
        )

    target = vlm.VlmTarget("https://up/v1", "sk-up", "gpt-4o", max_tokens=2048)
    upstream = await vlm.forward_chat_completion(
        target,
        {"model": "step-3.7-flash", "stream": True, "max_tokens": 32768, "messages": []},
        transport=httpx.MockTransport(handler),
    )
    body = b"".join([chunk async for chunk in upstream.body])
    assert upstream.status_code == 200 and upstream.media_type == "text/event-stream"
    assert body.endswith(b"[DONE]\n\n")
    assert seen["url"] == "https://up/v1/chat/completions"
    assert seen["auth"] == "Bearer sk-up"
    assert seen["body"]["model"] == "gpt-4o"
    assert seen["body"]["max_tokens"] == 2048
    assert seen["body"]["stream"] is True


async def _no_sleep(waits: list[float]) -> Any:
    async def sleep(seconds: float) -> None:
        waits.append(seconds)

    return sleep


async def test_forward_retries_a_busy_provider_and_then_answers() -> None:
    calls: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        calls.append(1)
        if len(calls) < 3:
            return httpx.Response(429, headers={"retry-after": "4"}, json={"error": {}})
        return httpx.Response(200, json={"choices": []})

    waits: list[float] = []
    target = vlm.VlmTarget("https://up/v1", "sk-up", "gpt-4o")
    upstream = await vlm.forward_chat_completion(
        target,
        {"messages": []},
        transport=httpx.MockTransport(handler),
        sleep=await _no_sleep(waits),
    )
    body = b"".join([chunk async for chunk in upstream.body])
    assert upstream.status_code == 200 and json.loads(body) == {"choices": []}
    assert len(calls) == 3
    # Retry-After is honoured, spread by at most half its length.
    assert len(waits) == 2 and all(4.0 <= w < 6.0 for w in waits)


async def test_forward_gives_the_last_error_back_once_retries_run_out() -> None:
    calls: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(503, json={"error": {"message": "model_not_found"}})

    waits: list[float] = []
    target = vlm.VlmTarget("https://up/v1", "sk-up", "gpt-4o")
    upstream = await vlm.forward_chat_completion(
        target,
        {"messages": []},
        transport=httpx.MockTransport(handler),
        sleep=await _no_sleep(waits),
    )
    body = b"".join([chunk async for chunk in upstream.body])
    assert upstream.status_code == 503
    assert json.loads(body)["error"]["message"] == "model_not_found"
    assert len(calls) == vlm.MAX_ATTEMPTS
    # The phone's read timeout is 120 s: the waits must leave it room.
    assert sum(waits) <= vlm.RETRY_BUDGET_S


async def test_forward_does_not_retry_a_request_the_provider_rejected() -> None:
    calls: list[int] = []

    def handler(_request: httpx.Request) -> httpx.Response:
        calls.append(1)
        return httpx.Response(400, json={"error": {"message": "bad image"}})

    waits: list[float] = []
    target = vlm.VlmTarget("https://up/v1", "sk-up", "gpt-4o")
    upstream = await vlm.forward_chat_completion(
        target,
        {"messages": []},
        transport=httpx.MockTransport(handler),
        sleep=await _no_sleep(waits),
    )
    body = b"".join([chunk async for chunk in upstream.body])
    assert upstream.status_code == 400 and json.loads(body)["error"]["message"] == "bad image"
    assert len(calls) == 1 and waits == []


async def test_forward_retries_a_connection_that_would_not_open() -> None:
    calls: list[int] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(1)
        if len(calls) == 1:
            raise httpx.ConnectError("refused", request=request)
        return httpx.Response(200, json={"ok": True})

    waits: list[float] = []
    target = vlm.VlmTarget("https://up/v1", "sk-up", "gpt-4o")
    upstream = await vlm.forward_chat_completion(
        target,
        {"messages": []},
        transport=httpx.MockTransport(handler),
        sleep=await _no_sleep(waits),
    )
    assert upstream.status_code == 200
    assert b"".join([chunk async for chunk in upstream.body]) == b'{"ok":true}'
    assert len(calls) == 2 and len(waits) == 1


def test_retry_delay_backs_off_and_caps_retry_after() -> None:
    assert vlm.retry_delay_s(1, None, jitter=0.0) == 2.0
    assert vlm.retry_delay_s(3, None, jitter=0.0) == 8.0
    assert vlm.retry_delay_s(1, "7", jitter=0.0) == 7.0
    assert vlm.retry_delay_s(1, "3600", jitter=0.0) == 20.0
    assert vlm.retry_delay_s(2, "soon", jitter=0.0) == 4.0
    assert vlm.retry_delay_s(1, None, jitter=0.999) < 3.0


def test_enterprise_automatic_selection_requires_managed_owner_and_respects_admin_override() -> (
    None
):
    settings = FakeSettings()
    enterprise = _provider(
        "enterprise",
        models=[
            {"id": "text", "input": ["text"]},
            {"id": "disabled", "enabled": False, "input": ["text", "image"]},
            {"id": "cloud", "input": ["text", "image"]},
        ],
    )
    providers = _Providers(enterprise, _provider("personal"))
    assert vlm.resolve_target(settings, providers, user_id=7) is None
    enterprise.extra_json = json.dumps(
        {"integration": "enterprise_gateway", "user_id": 7, "phone_enabled": True}
    )
    assert vlm.resolve_target(settings, providers, user_id=8) is None
    assert vlm.resolve_target(settings, providers, user_id=None) is None
    chosen, target = vlm.resolve_selection(settings, providers, user_id=7)
    assert target and target.model == "cloud" and chosen.automatic
    vlm.save_settings(settings, vlm.VlmSettings("personal", "gpt-4o", 1234))
    chosen, target = vlm.resolve_selection(settings, providers, user_id=7)
    assert (
        target and target.model == "gpt-4o" and not chosen.automatic and target.max_tokens == 1234
    )
    vlm.save_settings(settings, vlm.VlmSettings("enterprise", "cloud"))
    assert vlm.resolve_target(settings, providers, user_id=8) is None
