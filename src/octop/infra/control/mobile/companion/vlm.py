"""Vision model the phone-side agent uses, served through an Octop proxy.

The phone needs an OpenAI-compatible ``/chat/completions`` endpoint that takes
images. Instead of handing it a provider key, Octop gives it
``apiUrl = <octop>/api/mobile/companion/vlm/v1`` with the device key as the
bearer, and forwards each request with the server-side provider credentials.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import random
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Protocol

import httpx

from octop.infra import enterprise_gateway
from octop.infra.agents.providers import KIND_TO_PROTOCOL
from octop.infra.agents.providers.model_flags import is_chat_eligible_model, is_vision_model

SETTINGS_KEY = "mobile.companion.vlm"
PROXY_PATH = "/api/mobile/companion/vlm/v1"
_UPSTREAM_TIMEOUT = httpx.Timeout(connect=30.0, read=180.0, write=60.0, pool=30.0)

logger = logging.getLogger(__name__)

# A busy or briefly unavailable provider is retried here, where one wait covers
# it, rather than on the phone: its own retries add up to 30 s and then end the
# whole task as an error. The waits must stay well inside the phone's 120 s read
# timeout, hence the cap on their sum.
RETRY_STATUSES = frozenset({429, 500, 502, 503, 504})
MAX_ATTEMPTS = 4
_RETRY_BASE_S = 2.0
_RETRY_AFTER_CAP_S = 20.0
RETRY_BUDGET_S = 45.0


class SettingsStore(Protocol):
    def get(self, key: str) -> str | None: ...

    def set(self, key: str, value: str) -> None: ...


class ProviderLookup(Protocol):
    def get_by_name(self, name: str) -> Any: ...

    def list_all(self) -> list[Any]: ...


@dataclass(frozen=True)
class VlmSettings:
    provider: str = ""
    model: str = ""
    max_tokens: int | None = None
    automatic: bool = False

    @property
    def configured(self) -> bool:
        return bool(self.provider and self.model)


@dataclass(frozen=True)
class VlmTarget:
    base_url: str
    api_key: str
    model: str
    max_tokens: int | None = None


@dataclass(frozen=True)
class VlmCandidate:
    provider: str
    model: str
    vision: bool


def load_settings(settings: SettingsStore) -> VlmSettings:
    raw = settings.get(SETTINGS_KEY)
    if not raw:
        return VlmSettings()
    try:
        data = json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        return VlmSettings()
    if not isinstance(data, dict):
        return VlmSettings()
    max_tokens = data.get("max_tokens")
    return VlmSettings(
        provider=str(data.get("provider") or "").strip(),
        model=str(data.get("model") or "").strip(),
        max_tokens=max_tokens if isinstance(max_tokens, int) and max_tokens > 0 else None,
    )


def save_settings(settings: SettingsStore, value: VlmSettings) -> None:
    settings.set(
        SETTINGS_KEY,
        json.dumps(
            {"provider": value.provider, "model": value.model, "max_tokens": value.max_tokens}
        ),
    )


def _openai_compatible(row: Any) -> bool:
    return bool(
        row is not None
        and row.enabled
        and row.base_url
        and row.api_key
        and KIND_TO_PROTOCOL.get(str(row.kind), "openai") == "openai"
    )


def _candidates(row: Any, user_id: int | None) -> list[VlmCandidate]:
    if not _openai_compatible(row) or not enterprise_gateway.phone_allowed(row, user_id):
        return []
    return [
        VlmCandidate(row.name, str(model["id"]).strip(), is_vision_model(model))
        for model in row.get_models()
        if is_chat_eligible_model(
            model,
            provider_name=row.name,
            provider_api_key=row.api_key,
        )
    ]


def list_candidates(
    providers: ProviderLookup,
    *,
    user_id: int | None = None,
) -> list[VlmCandidate]:
    """Only the managed provider's owner may see its cloud aliases."""
    out = [candidate for row in providers.list_all() for candidate in _candidates(row, user_id)]
    out.sort(key=lambda c: (not c.vision, c.provider, c.model))
    return out


def resolve_selection(
    settings: SettingsStore,
    providers: ProviderLookup,
    *,
    user_id: int | None = None,
) -> tuple[VlmSettings, VlmTarget | None]:
    """Respect the administrator choice and derive the cloud default without saving it."""
    chosen = load_settings(settings)
    row = (
        providers.get_by_name(chosen.provider)
        if chosen.configured
        else enterprise_gateway.managed_row(providers)
    )
    if row is None:
        return chosen, None
    if not enterprise_gateway.phone_allowed(row, user_id):
        return VlmSettings(), None
    from octop.infra.enterprise_access import load_access

    access = load_access(settings, user_id)
    if access and not access.has("model_phone"):
        return VlmSettings(), None
    vision = [
        c.model
        for c in _candidates(row, user_id)
        if c.vision and (not access or access.resource("model", f"{row.name}/{c.model}"))
    ]
    if chosen.model not in vision:
        if (
            not vision
            or row.name != enterprise_gateway.PROVIDER_NAME
            or enterprise_gateway.managed_row(providers) is None
        ):
            return chosen, None
        # Grant order puts the tenant default before other chat models.
        chosen = VlmSettings(provider=row.name, model=vision[0], automatic=True)
    return chosen, VlmTarget(
        base_url=str(row.base_url).rstrip("/"),
        api_key=str(row.api_key),
        model=chosen.model,
        max_tokens=chosen.max_tokens,
    )


def resolve_target(
    settings: SettingsStore,
    providers: ProviderLookup,
    *,
    user_id: int | None = None,
) -> VlmTarget | None:
    return resolve_selection(settings, providers, user_id=user_id)[1]


def phone_vlm_payload(
    public_base_url: str, device_key: str, target: VlmTarget | None
) -> dict[str, Any] | None:
    """``connected.vlm`` for a phone; ``None`` leaves the phone without a model."""
    if target is None:
        return None
    payload: dict[str, Any] = {
        "apiUrl": f"{public_base_url.rstrip('/')}{PROXY_PATH}",
        "apiKey": device_key,
        "model": target.model,
        # "none" keeps the StepFun-specific reasoning_effort out of requests.
        "reasoningEffort": "none",
    }
    if target.max_tokens:
        payload["maxTokens"] = target.max_tokens
    return payload


@dataclass
class UpstreamResponse:
    status_code: int
    media_type: str
    body: AsyncIterator[bytes]


def retry_delay_s(attempt: int, retry_after: str | None, *, jitter: float) -> float:
    """Wait before retry number *attempt* (1-based); *jitter* is in ``[0, 1)``.

    The provider's ``Retry-After`` (seconds) wins when present. Either way the
    wait is spread by up to half its length, so phones that were turned away
    together do not come back together.
    """
    base = _RETRY_BASE_S * 2.0 ** (attempt - 1)
    if retry_after is not None:
        with contextlib.suppress(ValueError):
            base = min(max(float(retry_after), 0.0), _RETRY_AFTER_CAP_S)
    return base * (1 + jitter / 2)


async def forward_chat_completion(
    target: VlmTarget,
    body: dict[str, Any],
    *,
    transport: httpx.AsyncBaseTransport | None = None,
    sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
) -> UpstreamResponse:
    """POST *body* to the provider; the model (and token cap) are pinned server-side.

    A response in :data:`RETRY_STATUSES`, or a connection that could not be
    opened, is retried up to :data:`MAX_ATTEMPTS` times within
    :data:`RETRY_BUDGET_S` of waiting. The last answer is passed through as is.
    """
    payload = {**body, "model": target.model}
    if target.max_tokens:
        payload["max_tokens"] = target.max_tokens
    started = time.monotonic()
    waited = 0.0
    attempt = 0
    while True:
        attempt += 1
        client = httpx.AsyncClient(timeout=_UPSTREAM_TIMEOUT, transport=transport)
        request = client.build_request(
            "POST",
            f"{target.base_url}/chat/completions",
            headers={"Authorization": f"Bearer {target.api_key}"},
            json=payload,
        )
        resp: httpx.Response | None = None
        failure: httpx.HTTPError | None = None
        try:
            resp = await client.send(request, stream=True)
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            await client.aclose()
            failure = exc
        except BaseException:
            await client.aclose()
            raise
        retry_after = resp.headers.get("retry-after") if resp is not None else None
        retryable = resp is None or resp.status_code in RETRY_STATUSES
        delay = retry_delay_s(attempt, retry_after, jitter=random.random())
        if not retryable or attempt >= MAX_ATTEMPTS or waited + delay > RETRY_BUDGET_S:
            break
        if resp is not None:
            await resp.aclose()
            await client.aclose()
        waited += delay
        await sleep(delay)

    status = resp.status_code if resp is not None else None
    log = logger.warning if attempt > 1 or retryable else logger.debug
    log(
        "companion vlm upstream: status=%s attempts=%d waited=%.1fs headers_after=%.1fs",
        status if status is not None else type(failure).__name__,
        attempt,
        waited,
        time.monotonic() - started,
    )
    if resp is None:
        assert failure is not None
        raise failure
    answered = resp

    async def _body() -> AsyncIterator[bytes]:
        try:
            async for chunk in answered.aiter_bytes():
                yield chunk
        finally:
            await answered.aclose()
            await client.aclose()

    media_type = answered.headers.get("content-type", "application/json").split(";", 1)[0]
    return UpstreamResponse(answered.status_code, media_type, _body())
