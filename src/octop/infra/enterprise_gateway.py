"""Enterprise cloud chat models, served through the Tabby model gateway.

A signed-in enterprise member gets one managed provider, ``enterprise``, whose
models are the cloud aliases the tenant lets them use (``tabby-default`` …).
Its ``base_url`` is a loopback route on this sidecar
(``/api/internal/enterprise/gateway/v1``) and its ``api_key`` a local secret,
so the harness talks to it like any OpenAI-compatible provider.

The route swaps that secret for a gateway access token before forwarding.
Gateway tokens live 15 minutes; minting them here, per request, keeps the
harness's cached model clients from ever holding an expired key. Billing,
quotas and admission all stay in the gateway.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import secrets
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

import httpx

from octop.infra import enterprise_client
from octop.infra.enterprise_policy import enterprise_policy_permissions
from octop.infra.errors import ErrorCode, OctopError

logger = logging.getLogger(__name__)

PROVIDER_NAME = "enterprise"
INTEGRATION = "enterprise_gateway"
PROXY_PREFIX = "/api/internal/enterprise/gateway/v1"
TOKEN_PATH = "/desktop/v1/models/token"
LEGACY_TOKEN_PATH = "/desktop/v1/models/chat/token"
# Refresh this long before the gateway would reject the token.
_REFRESH_MARGIN_S = 120.0
_UPSTREAM_TIMEOUT = httpx.Timeout(connect=10.0, read=600.0, write=60.0, pool=10.0)
_CACHE_ATTR = "_enterprise_gateway_tokens"
_LOCK_ATTR = "_enterprise_gateway_locks"


@dataclass(frozen=True)
class GatewayGrant:
    """A gateway access token and what it covers."""

    token: str
    gateway_url: str
    models: tuple[dict[str, Any], ...]
    expires_at: float

    def fresh(self, now: float) -> bool:
        return self.expires_at - _REFRESH_MARGIN_S > now


def _cache(server: Any) -> dict[int, GatewayGrant]:
    cache = getattr(server, _CACHE_ATTR, None)
    if cache is None:
        cache = {}
        setattr(server, _CACHE_ATTR, cache)
    return cache


def _lock(server: Any, user_id: int) -> asyncio.Lock:
    locks = getattr(server, _LOCK_ATTR, None)
    if locks is None:
        locks = {}
        setattr(server, _LOCK_ATTR, locks)
    lock = locks.get(user_id)
    if lock is None:
        lock = locks[user_id] = asyncio.Lock()
    return lock


def _parse_grant(payload: dict[str, Any], now: float) -> GatewayGrant:
    token = payload.get("access_token")
    url = payload.get("gateway_url")
    if not isinstance(token, str) or not token or not isinstance(url, str) or not url:
        raise ValueError("token response is missing access_token or gateway_url")
    try:
        ttl = float(payload.get("expires_in") or 0)
    except (TypeError, ValueError):
        ttl = 0.0
    models = tuple(
        {
            "id": str(item["id"]),
            "name": str(item.get("name") or item["id"]),
            "kind": str(item.get("kind") or "chat").strip().lower() or "chat",
            "capabilities": [
                str(cap).strip().lower()
                for cap in (item.get("capabilities") or [])
                if isinstance(cap, str) and cap.strip()
            ],
            "billing_unit": str(item.get("billing_unit") or "mtok").strip().lower() or "mtok",
            "is_default": bool(item.get("is_default", False)),
        }
        for item in payload.get("models") or []
        if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"]
    )
    return GatewayGrant(
        token=token,
        gateway_url=url.rstrip("/"),
        models=models,
        expires_at=now + max(ttl, 0.0),
    )


async def grant_for(server: Any, user_id: int, *, force: bool = False) -> GatewayGrant:
    """A usable gateway token for *user_id*, minted again when close to expiry.

    Raises :class:`OctopError` when the enterprise session is gone or the
    control plane refuses (no device, member disabled, gateway not ready).
    """
    if not enterprise_client.owns_desktop(server, user_id):
        raise OctopError(
            ErrorCode.FORBIDDEN, "This account no longer owns the desktop provider", status=403
        )
    origin = getattr(server, "_enterprise_auth_sessions", {}).get(user_id)
    cache = _cache(server)
    current = cache.get(user_id)
    if not force and current is not None and current.fresh(time.time()):
        return current
    async with _lock(server, user_id):
        if not enterprise_client.owns_desktop(server, user_id) or (
            origin is not None
            and getattr(server, "_enterprise_auth_sessions", {}).get(user_id) is not origin
        ):
            raise OctopError(ErrorCode.FORBIDDEN, "Enterprise session changed", status=409)
        current = cache.get(user_id)
        if not force and current is not None and current.fresh(time.time()):
            return current
        try:
            payload = await enterprise_client.request(server, user_id, "POST", TOKEN_PATH)
        except OctopError as exc:
            if exc.status != 404:
                raise
            payload = await enterprise_client.request(server, user_id, "POST", LEGACY_TOKEN_PATH)
        if not enterprise_client.owns_desktop(server, user_id) or (
            origin is not None
            and getattr(server, "_enterprise_auth_sessions", {}).get(user_id) is not origin
        ):
            raise OctopError(ErrorCode.FORBIDDEN, "Enterprise session changed", status=409)
        grant = _parse_grant(payload, time.time())
        cache[user_id] = grant
        return grant


def forget(server: Any, user_id: int | None = None) -> None:
    """Drop cached tokens (all of them when *user_id* is None)."""
    cache = _cache(server)
    if user_id is None:
        cache.clear()
    else:
        cache.pop(user_id, None)


# ---------------------------------------------------------------------------
# Managed provider row
# ---------------------------------------------------------------------------


def local_base_url(config: Any) -> str:
    """Loopback address of this sidecar's gateway route.

    Loopback on both ends is what lets the request past the desktop LAN guard.
    """
    host = str(getattr(config, "bind_host", "") or "")
    if host in {"", "0.0.0.0", "::", "localhost", "127.0.0.1", "::1"}:
        host = "127.0.0.1"
    return f"http://{host}:{int(config.port)}{PROXY_PREFIX}"


def _extra(row: Any) -> dict[str, Any]:
    raw = getattr(row, "extra_json", None)
    if not raw:
        return {}
    try:
        value = json.loads(raw) if isinstance(raw, str) else raw
    except (TypeError, ValueError):
        return {}
    return value if isinstance(value, dict) else {}


def managed_row(provider_repo: Any) -> Any | None:
    """The ``enterprise`` provider row, only when this module created it.

    A user's own provider that happens to be named ``enterprise`` is left alone.
    """
    row = provider_repo.get_by_name(PROVIDER_NAME)
    if row is None or _extra(row).get("integration") != INTEGRATION:
        return None
    return row


def owner_user_id(row: Any) -> int | None:
    value = _extra(row).get("user_id")
    try:
        return int(value) if value is not None else None
    except (TypeError, ValueError):
        return None


def phone_allowed(row: Any, user_id: int | None) -> bool:
    """A managed provider may only serve phones paired by its authorized member."""
    if getattr(row, "name", None) != PROVIDER_NAME or _extra(row).get("integration") != INTEGRATION:
        return True
    return (
        user_id is not None
        and owner_user_id(row) == user_id
        and _extra(row).get("phone_enabled") is True
    )


def _models_json(models: tuple[dict[str, Any], ...]) -> str:
    # Default chat model first so Auto prefers the tenant's choice; keep non-chat
    # models explicitly tagged by ``task`` so chat pickers exclude them while
    # knowledge-base embeddings/rerankers reuse the managed provider.
    def _sort_key(item: dict[str, Any]) -> tuple[int, int]:
        kind = str(item.get("kind") or "chat").lower()
        return (0 if kind == "chat" else 1, 0 if item.get("is_default") else 1)

    ordered = sorted(models, key=_sort_key)
    entries: list[dict[str, Any]] = []
    for item in ordered:
        kind = str(item.get("kind") or "chat").strip().lower() or "chat"
        caps = [str(c).strip().lower() for c in (item.get("capabilities") or [])]
        modalities = ["text", "image"] if kind == "chat" and "vision" in caps else ["text"]
        entry: dict[str, Any] = {
            "id": item["id"],
            "name": item["name"],
            "enabled": True,
            "task": kind,
            "input": modalities,
        }
        if kind == "embedding":
            entry["embedding"] = True
        entries.append(entry)
    return json.dumps(entries, ensure_ascii=False)


def decision_config(repos: Any, user_id: int | None, personal: Any) -> Any:
    """Use the member's authorized decision model; never interpret it as a chat model."""
    from octop_harness.decision.config import DecisionConfig

    from octop.infra.enterprise_access import load_access

    access = load_access(getattr(repos, "settings_repo", None), user_id)
    if access is None:
        return personal.harness_config()
    if not access.has("model_decision"):
        return None
    row = managed_row(repos.provider_repo)
    if row and row.enabled and owner_user_id(row) == user_id:
        for model in row.get_models():
            alias = str(model.get("id", ""))
            if (
                model.get("task") == "decision"
                and model.get("enabled", True)
                and access.resource("model", f"enterprise/{alias}")
                and access.listed("model.decision.allowlist", alias)
            ):
                return DecisionConfig(
                    enabled=True,
                    provider="custom",
                    endpoint=row.base_url.rstrip("/") + "/decisions",
                    api_key=row.api_key,
                    model=alias,
                )
    if not access.has("personal_providers") or "model.decision.allowlist" in access.resources:
        return None
    return personal.harness_config()


def managed_voice_row(voice_repo: Any) -> Any | None:
    """The managed ``enterprise`` voice provider row, only if created by us."""
    if voice_repo is None:
        return None
    row = voice_repo.get_by_name(PROVIDER_NAME)
    if row is None or _extra(row).get("integration") != INTEGRATION:
        return None
    return row


def _reset_active_enterprise_voice(settings_repo: Any, *, clear_stt: bool, clear_tts: bool) -> None:
    """Fall back to browser voice if the removed/reduced enterprise voice was active."""
    if settings_repo is None:
        return
    if clear_stt and settings_repo.get("active_stt_provider") == PROVIDER_NAME:
        settings_repo.set("active_stt_provider", "browser")
    if clear_tts and settings_repo.get("active_tts_provider") == PROVIDER_NAME:
        settings_repo.set("active_tts_provider", "browser")


def upsert_voice_provider(
    voice_repo: Any,
    provider_repo: Any,
    config: Any,
    user_id: int,
    models: tuple[dict[str, Any], ...],
    *,
    settings_repo: Any = None,
) -> bool:
    """Sync the managed ``enterprise`` voice provider when TTS/STT aliases exist."""
    if voice_repo is None:
        return False
    existing = voice_repo.get_by_name(PROVIDER_NAME)
    if existing is not None and _extra(existing).get("integration") != INTEGRATION:
        logger.warning(
            "a voice provider named %r already exists; enterprise voice models are not added",
            PROVIDER_NAME,
        )
        return False
    tts_models = [item["id"] for item in models if str(item.get("kind") or "") == "tts"]
    stt_models = [item["id"] for item in models if str(item.get("kind") or "") == "stt"]
    if not tts_models and not stt_models:
        _reset_active_enterprise_voice(settings_repo, clear_stt=True, clear_tts=True)
        if existing is None:
            return False
        voice_repo.delete(existing.id)
        return True
    _reset_active_enterprise_voice(
        settings_repo, clear_stt=not stt_models, clear_tts=not tts_models
    )
    capability = "both" if tts_models and stt_models else ("tts" if tts_models else "stt")
    base_url = local_base_url(config)
    provider_row = managed_row(provider_repo) if provider_repo is not None else None
    local_key = (
        (getattr(provider_row, "api_key", None) if owner_user_id(provider_row) == user_id else None)
        or (getattr(existing, "api_key", None) if owner_user_id(existing) == user_id else None)
        or secrets.token_urlsafe(32)
    )
    extra_json = json.dumps(
        {
            "integration": INTEGRATION,
            "user_id": int(user_id),
            "model": (tts_models or stt_models)[0],
            "tts_model": tts_models[0] if tts_models else "",
            "stt_model": stt_models[0] if stt_models else "",
            "tts_models": tts_models,
            "stt_models": stt_models,
        },
        ensure_ascii=False,
    )
    if existing is None:
        voice_repo.create(
            name=PROVIDER_NAME,
            kind="openai",
            capability=capability,
            base_url=base_url,
            api_key=local_key,
            extra_json=extra_json,
            note="Tabby 企业云语音模型（由企业管理员下发）",
        )
        return True
    if (
        existing.capability == capability
        and existing.base_url == base_url
        and existing.api_key == local_key
        and existing.extra_json == extra_json
        and existing.enabled
    ):
        return False
    voice_repo.update(
        existing.id,
        capability=capability,
        base_url=base_url,
        api_key=local_key,
        extra_json=extra_json,
        enabled=True,
    )
    return True


def refresh_voice_address(voice_repo: Any, config: Any) -> bool:
    """Point the managed voice row at this launch's loopback port."""
    row = managed_voice_row(voice_repo)
    if row is None:
        return False
    base_url = local_base_url(config)
    if row.base_url == base_url:
        return False
    voice_repo.update(row.id, base_url=base_url)
    return True


def upsert_provider(
    provider_repo: Any,
    config: Any,
    user_id: int,
    models: tuple[dict[str, Any], ...],
    *,
    phone_enabled: bool = False,
) -> bool:
    """Create, update or remove the managed row. True when anything changed."""
    existing = provider_repo.get_by_name(PROVIDER_NAME)
    if existing is not None and _extra(existing).get("integration") != INTEGRATION:
        logger.warning(
            "a provider named %r already exists; enterprise cloud models are not added",
            PROVIDER_NAME,
        )
        return False
    if not models:
        if existing is None:
            return False
        provider_repo.delete(existing.id)
        return True
    base_url = local_base_url(config)
    models_json = _models_json(models)
    extra_json = json.dumps(
        {"integration": INTEGRATION, "user_id": int(user_id), "phone_enabled": phone_enabled}
    )
    if existing is None:
        provider_repo.create(
            name=PROVIDER_NAME,
            kind="openai",
            base_url=base_url,
            api_key=secrets.token_urlsafe(32),
            extra_json=extra_json,
            models_json=models_json,
            note="Tabby 企业云模型（由企业管理员下发）",
        )
        return True
    if (
        existing.base_url == base_url
        and existing.models_json == models_json
        and existing.extra_json == extra_json
        and existing.enabled
        and existing.api_key
    ):
        return False
    provider_repo.update(
        existing.id,
        base_url=base_url,
        models_json=models_json,
        extra_json=extra_json,
        api_key=(existing.api_key if owner_user_id(existing) == user_id else None)
        or secrets.token_urlsafe(32),
        enabled=True,
    )
    return True


def refresh_address(provider_repo: Any, config: Any) -> bool:
    """Point the managed row at this launch's port (the desktop picks a new one)."""
    row = managed_row(provider_repo)
    if row is None:
        return False
    base_url = local_base_url(config)
    if row.base_url == base_url:
        return False
    provider_repo.update(row.id, base_url=base_url)
    return True


async def _notify(server: Any, *, defer_reload: bool = False) -> None:
    runtime = getattr(server, "app_runtime", None)
    hub = getattr(runtime, "companion_hub", None)
    if hub is not None:
        await hub.refresh_credentials()
    registry = getattr(runtime, "agent_registry", None)
    if registry is not None:
        await registry.on_provider_changed(provider_name=PROVIDER_NAME, defer_reload=defer_reload)


async def sync_provider(
    server: Any,
    user_id: int,
    *,
    policy: dict[str, Any] | None = None,
) -> None:
    """Bring the managed provider in line with the member's cloud models.

    Failures are logged, never raised: an unreachable control plane must not
    break the enterprise snapshot, and the existing row keeps working once the
    session is back.
    """
    if not enterprise_client.owns_desktop(server, user_id):
        return
    origin = getattr(server, "_enterprise_auth_sessions", {}).get(user_id)
    services = server.services
    try:
        # A reconnect or a cold start can precede the first dashboard snapshot.
        if policy is None and getattr(services.config, "enterprise_backend_url", None):
            policy = await enterprise_client.request(server, user_id, "GET", "/desktop/v1/policy")
        grant = await grant_for(server, user_id, force=True)
    except OctopError as exc:
        if exc.status in (401, 403):
            async with enterprise_client.desktop_lock(server):
                current = getattr(server, "_enterprise_auth_sessions", {}).get(user_id)
                if current is origin or current is None:
                    forget(server, user_id)
                    await _remove_managed_rows(server, user_id)
        logger.info("enterprise cloud models not refreshed: %s", exc)
        return
    except (ValueError, httpx.HTTPError) as exc:
        logger.warning("enterprise cloud models not refreshed: %s", exc)
        return
    async with enterprise_client.desktop_lock(server):
        if not enterprise_client.owns_desktop(server, user_id) or (
            origin is not None
            and getattr(server, "_enterprise_auth_sessions", {}).get(user_id) is not origin
        ):
            return
        await _apply_provider(server, user_id, grant, policy)


async def _apply_provider(
    server: Any, user_id: int, grant: GatewayGrant, policy: dict[str, Any] | None
) -> None:
    services = server.services
    permissions = enterprise_policy_permissions(policy or {})
    changed = await asyncio.to_thread(
        upsert_provider,
        services.provider_repo,
        services.config,
        user_id,
        grant.models,
        phone_enabled="mobile" in permissions and "model_phone" in permissions,
    )
    voice_repo = getattr(services, "voice_provider_repo", None)
    if voice_repo is not None:
        await asyncio.to_thread(
            upsert_voice_provider,
            voice_repo,
            services.provider_repo,
            services.config,
            user_id,
            grant.models,
            settings_repo=getattr(services, "settings_repo", None),
        )
    if changed:
        logger.info("enterprise cloud models: %s", ", ".join(m["id"] for m in grant.models))
        await _notify(server)


_SYNC_TASKS_ATTR = "_enterprise_cloud_model_syncs"


def _sync_tasks(server: Any) -> dict[int, asyncio.Task[None]]:
    tasks = getattr(server, _SYNC_TASKS_ATTR, None)
    if tasks is None:
        tasks = {}
        setattr(server, _SYNC_TASKS_ATTR, tasks)
    return tasks


def schedule_sync(
    server: Any,
    user_id: int,
    *,
    policy: dict[str, Any] | None = None,
) -> None:
    """Run :func:`sync_provider` in the background, one at a time per member.

    The enterprise snapshot is loaded often; it must not wait on this.
    """
    if not enterprise_client.owns_desktop(server, user_id):
        return
    tasks = _sync_tasks(server)
    task = tasks.get(user_id)
    if task is not None and not task.done():
        return
    tasks[user_id] = asyncio.create_task(sync_provider(server, user_id, policy=policy))


async def refresh_managed_owner(server: Any, user_id: int | None = None) -> None:
    """Refresh the signed-in desktop owner's catalog, never switch owners on a phone reconnect."""
    services = server.services
    if not getattr(services.config, "enterprise_backend_url", None):
        return
    row = await asyncio.to_thread(managed_row, services.provider_repo)
    if row is None:
        return
    owner = owner_user_id(row)
    if owner is not None and (user_id is None or owner == user_id):
        schedule_sync(server, owner)


async def remove_provider(server: Any, user_id: int | None = None) -> None:
    """Remove the managed row (on sign-out). Only the signed-out member's row goes.

    A sync still in flight is cancelled first so it cannot add the row back.
    """
    tasks = _sync_tasks(server)
    for uid in [user_id] if user_id is not None else list(tasks):
        task = tasks.pop(uid, None)
        if task is not None and not task.done():
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await task
    forget(server, user_id)
    await _remove_managed_rows(server, user_id)


async def _remove_managed_rows(server: Any, user_id: int | None) -> None:
    repo = server.services.provider_repo
    row = await asyncio.to_thread(managed_row, repo)
    voice_repo = getattr(server.services, "voice_provider_repo", None)
    if voice_repo is not None:
        vrow = await asyncio.to_thread(managed_voice_row, voice_repo)
        if vrow is not None and (user_id is None or owner_user_id(vrow) in {None, user_id}):
            await asyncio.to_thread(voice_repo.delete, vrow.id)
            await asyncio.to_thread(
                _reset_active_enterprise_voice,
                getattr(server.services, "settings_repo", None),
                clear_stt=True,
                clear_tts=True,
            )
    if row is None or (user_id is not None and owner_user_id(row) not in {None, user_id}):
        return
    await asyncio.to_thread(repo.delete, row.id)
    # Phone credentials and the factory change now. Reconnecting every agent's
    # external tools can take minutes and must not hold up the logout response.
    await _notify(server, defer_reload=True)


# ---------------------------------------------------------------------------
# Forwarding
# ---------------------------------------------------------------------------


@dataclass
class Forwarded:
    status_code: int
    media_type: str
    body: AsyncIterator[bytes]


async def forward(
    server: Any,
    user_id: int,
    path: str,
    *,
    method: str = "POST",
    content: bytes | None = None,
    headers: dict[str, str] | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> Forwarded:
    """Send one request to the gateway with a fresh token; stream the answer back.

    A 401 from the gateway (token revoked or rotated early) gets one retry
    with a newly minted token, which is safe because nothing was relayed yet.
    """
    extra = dict(headers or {})
    has_ct = any(k.lower() == "content-type" for k in extra)
    for attempt in (1, 2):
        grant = await grant_for(server, user_id, force=attempt == 2)
        client = httpx.AsyncClient(timeout=_UPSTREAM_TIMEOUT, transport=transport)
        req_headers = {**extra, "Authorization": f"Bearer {grant.token}"}
        if not has_ct:
            req_headers["Content-Type"] = "application/json"
        request = client.build_request(
            method,
            grant.gateway_url + path,
            headers=req_headers,
            content=content,
        )
        try:
            response = await client.send(request, stream=True)
        except BaseException:
            await client.aclose()
            raise
        if response.status_code == 401 and attempt == 1:
            await response.aclose()
            await client.aclose()
            continue
        break

    async def body() -> AsyncIterator[bytes]:
        try:
            async for chunk in response.aiter_bytes():
                yield chunk
        finally:
            await response.aclose()
            await client.aclose()

    media_type = response.headers.get("content-type", "application/json").split(";")[0]
    return Forwarded(status_code=response.status_code, media_type=media_type, body=body())


__all__ = [
    "INTEGRATION",
    "LEGACY_TOKEN_PATH",
    "PROVIDER_NAME",
    "PROXY_PREFIX",
    "TOKEN_PATH",
    "Forwarded",
    "GatewayGrant",
    "forget",
    "forward",
    "grant_for",
    "local_base_url",
    "managed_row",
    "managed_voice_row",
    "owner_user_id",
    "refresh_address",
    "refresh_voice_address",
    "remove_provider",
    "schedule_sync",
    "sync_provider",
    "upsert_provider",
    "upsert_voice_provider",
]
