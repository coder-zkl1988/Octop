"""Bind an enterprise bot to an owned expert. Channel rows contain no credential."""

from __future__ import annotations

import asyncio
import base64
import json
import re
from typing import Any

from octop.infra import enterprise_client, enterprise_device
from octop.infra.enterprise_access import Access, access_for, deny
from octop.infra.errors import ErrorCode, OctopError

FIELDS = {
    "feishu": ("app_id", "app_secret"),
    "wecom": ("bot_id", "secret"),
    "dingtalk": ("client_id", "client_secret"),
    "octopbot": ("api_base_url", "api_key"),
}


def open_credential(envelope: dict[str, Any], identity: dict[str, str]) -> str:
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
    from cryptography.hazmat.primitives.ciphers.aead import ChaCha20Poly1305
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF

    def decode(raw: str) -> bytes:
        return base64.urlsafe_b64decode(raw + "=" * (-len(raw) % 4))

    device = X25519PrivateKey.from_private_bytes(decode(identity["private_key"]))
    sender = X25519PublicKey.from_public_bytes(decode(envelope["ephemeral_public_key"]))
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"tabby-device-key").derive(
        device.exchange(sender)
    )
    return (
        ChaCha20Poly1305(key)
        .decrypt(decode(envelope["nonce"]), decode(envelope["ciphertext"]), None)
        .decode()
    )


def channel_config(kind: str, public_id: str | None, credential: str) -> dict[str, Any]:
    """V2 credentials contain the whole adapter configuration. Never log their content."""
    if credential.startswith("im-v2:"):
        from octop.infra.gateway.channels.catalog import CATALOG, normalize_config

        try:
            bundle = json.loads(credential[6:])
            if (
                isinstance(bundle, dict)
                and bundle.get("kind") == kind
                and isinstance(bundle.get("config"), dict)
            ):
                fields = CATALOG["fields"][kind]
                values = bundle["config"]
                if set(values) <= {f["name"] for f in fields}:
                    return normalize_config(kind, values, fields, "zh")
        except (KeyError, ValueError, TypeError, OctopError):
            pass
        raise OctopError(
            ErrorCode.CHANNEL_INVALID_CREDENTIALS, "invalid enterprise channel configuration"
        )
    if kind not in FIELDS or not public_id:
        raise OctopError(
            ErrorCode.CHANNEL_INVALID_CREDENTIALS, "invalid enterprise channel configuration"
        )
    key, secret = FIELDS[kind]
    return {key: public_id, secret: credential}


def available(access: Access | None) -> dict[str, dict[str, Any]]:
    from octop.infra.gateway.channels.catalog import CATALOG

    if not access or not access.has("channels"):
        return {}
    return {
        row["id"]: row
        for row in access.desktop.get("channels", [])
        if row.get("kind") in CATALOG["fields"]
        and re.fullmatch(r"im_[a-z0-9_-]{1,100}", row.get("id", ""))
        and access.channel(row["kind"], row["id"])
    }


async def _load(server: Any, user_id: int, row: dict[str, Any]) -> dict[str, Any]:
    from octop.infra.gateway.channels.catalog import BUILTINS
    from octop.infra.gateway.plugin_channels import plugin_channel_kinds

    kind = row["kind"]
    if kind not in BUILTINS and not any(info.kind == kind for info in plugin_channel_kinds()):
        raise OctopError(ErrorCode.FORBIDDEN, "channel runtime unavailable", details={"kind": kind})
    alias = row["id"]
    identity = enterprise_device.identity(server, user_id)
    payload = await enterprise_client.request(
        server, user_id, "GET", f"/desktop/v1/im-channels/{alias}/credential"
    )
    if (
        payload.get("channel_id") != alias
        or available(access_for(server, user_id)).get(alias) != row
    ):
        deny("channel.allowlist")
    return channel_config(kind, row.get("app_id"), open_credential(payload, identity))


async def bind(server: Any, user_id: int, channel_id: str, agent_id: str) -> None:
    from octop.infra.gateway.gateway import ChannelCreateSpec

    access = access_for(server, user_id)
    if not access or not access.has("channel_config") or not access.resource("expert", agent_id):
        deny("channel_config")
        return
    agent = server.app_runtime.agent_registry.get_row(agent_id)
    row = available(access).get(channel_id)
    if not row or not agent or agent.user_id != user_id:
        deny("channel.allowlist")
        return
    gw = server.app_runtime.gateway
    if gw.get_channel(channel_id) is not None:
        raise OctopError(ErrorCode.CHANNEL_NAME_TAKEN, "channel already bound", status=409)
    config = await _load(server, user_id, row)
    await gw.configure_enterprise_channel(user_id, channel_id, row["revision"], config)
    try:
        await gw.create_channel(
            ChannelCreateSpec(
                channel_id=channel_id,
                agent_id=agent_id,
                user_id=user_id,
                name=f"{row['name']} · {channel_id}",
                kind=row["kind"],
                config={"managed_by": "enterprise"},
            )
        )
    except Exception:
        await gw.configure_enterprise_channel(user_id, channel_id, None, None)
        raise


async def reconcile(server: Any, user_id: int, *, clear: bool = False) -> None:
    gateway = getattr(getattr(server, "app_runtime", None), "gateway", None)
    if gateway is None or not hasattr(gateway, "configure_enterprise_channel"):
        return
    visible = {} if clear else available(access_for(server, user_id))
    rows = await asyncio.to_thread(server.services.repos.channel_repo.list_all)
    for row in rows:
        if row.user_id != user_id or not row.channel_id.startswith("im_"):
            continue
        item = visible.get(row.channel_id)
        if not item or not row.enabled or row.kind != item["kind"]:
            await gateway.configure_enterprise_channel(user_id, row.channel_id, None, None)
        elif gateway.enterprise_channel_revision(user_id, row.channel_id) != item["revision"]:
            await gateway.configure_enterprise_channel(user_id, row.channel_id, None, None)
            config = await _load(server, user_id, item)
            await gateway.configure_enterprise_channel(
                user_id, row.channel_id, item["revision"], config
            )
