"""Authenticated control-plane transport shared by desktop domain services."""

from __future__ import annotations

import asyncio
import json
import logging
from contextvars import ContextVar
from http.cookies import SimpleCookie
from typing import Any, NoReturn, cast

import httpx

from octop.infra.enterprise_device import headers as device_headers
from octop.infra.errors import ErrorCode, OctopError

logger = logging.getLogger(__name__)

_SESSION_KEY_PREFIX = "enterprise:session:"
wipe_upload: ContextVar[str | None] = ContextVar("enterprise_wipe_upload", default=None)


# The desktop process has one interactive owner. Other persisted sessions
# may refresh member-local grants but must not own the shared configuration.
FOREGROUND_KEY = "enterprise.desktop.foreground"


def foreground_id(server: Any) -> int | None:
    value = server.__dict__.get("_enterprise_foreground")
    if isinstance(value, int):
        return value
    repo = getattr(getattr(server, "services", None), "settings_repo", None)
    raw = repo.get(FOREGROUND_KEY) if repo is not None else None
    if isinstance(raw, str) and raw.isdecimal():
        return int(raw)
    return None


def set_foreground(server: Any, user_id: int) -> None:
    # Zero records an explicit sign-out. Only legacy data lacks this key.
    settings = getattr(getattr(server, "services", None), "settings_repo", None)
    if settings is not None:
        settings.set(FOREGROUND_KEY, str(user_id))
    server._enterprise_foreground = user_id


def desktop_lock(server: Any) -> asyncio.Lock:
    return cast(
        asyncio.Lock, server.__dict__.setdefault("_enterprise_desktop_lock", asyncio.Lock())
    )


def owns_desktop(server: Any, user_id: int) -> bool:
    return foreground_id(server) in (None, user_id)


def release_desktop(server: Any, user_id: int) -> None:
    """Disarm the outgoing owner's process-wide settings, including on session expiry."""
    if not owns_desktop(server, user_id):
        return
    from octop.infra import enterprise_env, enterprise_sandbox, enterprise_security
    from octop.infra.utils.env_file import env_file_path, load_env_file

    services = getattr(server, "services", None)
    settings = getattr(services, "settings_repo", None)
    runtime = getattr(server, "app_runtime", None)
    registry = getattr(runtime, "agent_registry", None)
    trace = getattr(server, "_enterprise_tracing", None)
    if trace and trace[0] == user_id:
        server._enterprise_tracing = None
        if registry is not None:
            registry.apply_enterprise_tracing(None)
    if settings is not None and enterprise_env.managed_names(settings):
        local: dict[str, str] = {}
        paths = getattr(server, "paths", None)
        if paths is not None:
            try:
                local = load_env_file(env_file_path(paths.root))
            except OSError:
                logger.warning("Local environment not available during account change")
        enterprise_env.apply(settings, [], local)
    server.__dict__.pop("_enterprise_env", None)
    repo = getattr(services, "storage_backend_repo", None)
    if repo is not None:
        enterprise_sandbox.apply(repo, {"enabled": False})
    if settings is None:
        return
    if enterprise_security.store(settings, None) and registry is not None:
        registry.refresh_security()
    if settings.get("enterprise.backup") not in (None, "", "{}"):
        settings.set("enterprise.backup", "{}")
        cron = getattr(runtime, "cron_manager", None)
        if cron is not None:
            from octop.infra.backup.auto import apply_auto_backup_schedule

            apply_auto_backup_schedule(cron, server=server)


def _session_key(user_id: int) -> str:
    return f"{_SESSION_KEY_PREFIX}{int(user_id)}"


def persist_session(server: Any, user_id: int, entry: dict[str, str]) -> None:
    repo = getattr(getattr(server, "services", None), "secret_repo", None)
    if repo is None:
        store = getattr(server, "_enterprise_auth_sessions", None)
        if store is None:
            store = {}
            server._enterprise_auth_sessions = store
        store[int(user_id)] = entry
        return
    key = _session_key(user_id)
    blob = json.dumps(entry, separators=(",", ":")).encode("utf-8")
    if repo.get(key) is None:
        repo.get_or_create(key, lambda: blob)
    else:
        repo.rotate(key, blob)


def clear_persisted_session(server: Any, user_id: int) -> None:
    repo = getattr(getattr(server, "services", None), "secret_repo", None)
    if repo is not None:
        repo.delete(_session_key(user_id))


def _load_persisted_session(server: Any, user_id: int) -> dict[str, str] | None:
    repo = getattr(getattr(server, "services", None), "secret_repo", None)
    if repo is None:
        return None
    raw = repo.get(_session_key(user_id))
    if raw is None:
        return None
    try:
        value = json.loads(raw.decode("utf-8") if isinstance(raw, bytes) else str(raw))
    except (TypeError, ValueError, UnicodeDecodeError):
        return None
    if not isinstance(value, dict) or not isinstance(value.get("cookies"), str):
        return None
    return {str(key): str(item) for key, item in value.items()}


def session_entry(server: Any, user_id: int) -> dict[str, str]:
    sessions = cast(dict[int, dict[str, str]], getattr(server, "_enterprise_auth_sessions", {}))
    entry = sessions.get(user_id)
    if not entry:
        entry = _load_persisted_session(server, user_id)
        if entry:
            sessions[user_id] = entry
            server._enterprise_auth_sessions = sessions
    if not entry or not entry.get("cookies"):
        raise OctopError(ErrorCode.TOKEN_EXPIRED, "enterprise session expired", status=401)
    return entry


def discard_session(
    server: Any, user_id: int, entry: dict[str, str] | None, sent_cookie: str | None
) -> bool:
    """Discard only the session we started with, even across an awaited request."""
    sessions = getattr(server, "_enterprise_auth_sessions", {})
    current = sessions.get(user_id)
    if current is None:
        return True
    if entry is None or current is not entry or entry.get("cookies") != sent_cookie:
        return False
    from octop.infra.enterprise_access import suspend_access

    suspend_access(server, user_id)
    sessions.pop(user_id, None)
    if foreground_id(server) == user_id:
        try:
            release_desktop(server, user_id)
        except Exception:
            logger.warning("Desktop setting cleanup deferred on sign out", exc_info=True)
        set_foreground(server, 0)
    clear_persisted_session(server, user_id)
    return True


def expire_session(server: Any, user_id: int, entry: dict[str, str], sent_cookie: str) -> NoReturn:
    if not discard_session(server, user_id, entry, sent_cookie):
        # An old request must not tell the dashboard to discard a newer login.
        raise OctopError(
            ErrorCode.FORBIDDEN,
            "enterprise session changed",
            status=409,
            details={"reason": "enterprise_session_changed"},
        )
    raise OctopError(ErrorCode.TOKEN_EXPIRED, "enterprise session expired", status=401)


async def request(
    server: Any,
    user_id: int,
    method: str,
    path: str,
    *,
    body: dict[str, Any] | None = None,
    timeout: float = 15.0,
) -> dict[str, Any]:
    response = await _send(server, user_id, method, path, body=body, timeout=timeout)
    try:
        value = response.json() if response.status_code != 204 else {}
    except ValueError as exc:
        raise OctopError(ErrorCode.AUTH_FAILED, "invalid enterprise response", status=502) from exc
    if not isinstance(value, dict):
        raise OctopError(ErrorCode.AUTH_FAILED, "invalid enterprise response", status=502)
    return cast(dict[str, Any], value)


async def request_bytes(
    server: Any,
    user_id: int,
    method: str,
    path: str,
    *,
    content: bytes | None = None,
    timeout: float = 120.0,
) -> bytes:
    """Like :func:`request`, for raw bodies (file contents) in either direction."""
    response = await _send(server, user_id, method, path, content=content, timeout=timeout)
    return response.content


async def _send(
    server: Any,
    user_id: int,
    method: str,
    path: str,
    *,
    body: dict[str, Any] | None = None,
    content: bytes | None = None,
    timeout: float,
) -> httpx.Response:
    entry = session_entry(server, user_id)
    url = server.services.config.enterprise_backend_url
    if not url:
        raise OctopError(ErrorCode.AUTH_FAILED, "enterprise backend unavailable", status=503)
    headers = {"Cookie": entry["cookies"], **device_headers(server, user_id)}
    if (job := wipe_upload.get()) and path.startswith("/desktop/v1/files/"):
        headers["X-Wipe-Job"] = job
    cookies = SimpleCookie()
    cookies.load(entry["cookies"])
    if "tb_csrf" in cookies:
        headers["X-CSRF-Token"] = cookies["tb_csrf"].value
    try:
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            response = await client.request(
                method,
                str(url).rstrip("/") + path,
                headers=headers,
                json=body,
                content=content,
            )
    except httpx.HTTPError as exc:
        raise OctopError(
            ErrorCode.AUTH_FAILED, "enterprise backend unavailable", status=503
        ) from exc
    if response.status_code == 401:
        expire_session(server, user_id, entry, headers["Cookie"])
    if response.status_code >= 400:
        reason = ""
        try:
            payload = response.json()
            raw_error = payload.get("error", {}) if isinstance(payload, dict) else {}
            candidate = raw_error.get("code") if isinstance(raw_error, dict) else None
            if isinstance(candidate, str) and candidate in {
                "quota_exceeded",
                "insufficient_balance",
                "wallet_frozen",
                "too_many_in_flight",
                "user_suspended",
                "model_not_allowed",
                "device_required",
                "gateway_unavailable",
                "gateway_authentication_failed",
                "gateway_not_configured",
                "billing_unavailable",
                "invalid_gateway_response",
                "upstream_error",
                "tenant_quota_exceeded",
                "member_quota_exceeded",
                "license_required",
                "transfer_to_self",
                "transfer_target_not_eligible",
                "transfer_package_too_large",
                "too_many_open_transfers",
                "transfer_already_open",
                "transfer_already_decided",
                "transfer_not_open",
                "transfer_package_missing",
                "cloud_storage_unavailable",
                "storage_full",
                "not_found",
            }:
                reason = candidate
        except ValueError:
            pass
        raise OctopError(
            ErrorCode.FORBIDDEN,
            "enterprise request rejected",
            status=response.status_code,
            details={"reason": reason} if reason else {},
        )
    return response
