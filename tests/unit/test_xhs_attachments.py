"""Material originals and AI retry are separate from the editable preview."""

from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock

import pytest

from octop.infra.plugin_apps.assets import MAX_ASSET_BYTES, AssetStore
from octop.infra.plugin_apps.contracts import PluginAppError
from tests.integration.conftest import _disable_remote_market as disable_market
from tests.integration.conftest import env as imported_env
from tests.integration.test_plugin_apps import paid_app as imported_paid_app
from tests.unit.test_xhs_workspace import ctx_with, domain

env = imported_env
offline = disable_market
paid_app = imported_paid_app
COMMANDS = "/api/plugin-apps/xhs-ops/commands"


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("文件.pdf", b"%PDF-1.7\n%%EOF"),
        ("声音.wav", b"RIFF\x04\0\0\0WAVEfmt "),
        ("原文.txt", ("甲" * 4000 + "TAIL").encode()),
    ],
)
async def test_download_original(paid_app: Any, name: str, data: bytes) -> None:
    client, server, auth, grant = paid_app
    grant.update(status="active", features=["xhs.content"])
    encoded = base64.b64encode(data).decode()
    payload = {"kind": "file", "file_name": name, "file_size": 1, "file_base64": encoded}
    response = await client.post(
        COMMANDS, headers=auth, json={"command": "material.save", "payload": payload}
    )
    assert response.status_code == 200, response.text
    assert encoded not in response.text and "file_base64" not in response.text
    row = response.json()["data"]["materials"][0]
    attachment = row["attachment"]
    assert row["file_size"] == attachment["size"] == len(data)
    assert attachment["sha256"] == hashlib.sha256(data).hexdigest()
    if name.endswith(".txt"):
        assert row["text"] == "甲" * 4000
        assert attachment["parse_status"] == "parsed"
        assert attachment["truncated"] and attachment["text_length"] == 4004
    else:
        assert not row["text"] and attachment["parse_status"] == "unparsed"
        assert not attachment["truncated"]
    url = attachment["asset_url"]
    assert (await client.get(url)).status_code == 401
    grant.update(features=["xhs.analytics"])
    assert (await client.get(url, headers=auth)).status_code == 404
    grant.update(features=["xhs.content"])
    host = server.plugin_apps
    with pytest.raises(PluginAppError, match="not_found"):
        await host.asset("xhs-ops", 2, attachment["asset_id"])
    edited = await host.command(
        "xhs-ops",
        1,
        "material.save",
        {"id": row["id"], "version": row["version"], "kind": "file", "text": row["text"]},
    )
    assert edited["data"]["materials"][0]["attachment"] == attachment
    download = await client.get(url, headers=auth)
    assert download.status_code == 200 and download.content == data
    assert download.headers["content-type"] == "application/octet-stream"
    assert download.headers["content-disposition"].startswith("attachment;")
    assert download.headers["x-content-type-options"] == "nosniff"
    assert download.headers["cache-control"] == "private, no-store"
    await host.command("xhs-ops", 1, "material.delete", {"id": row["id"]})
    assert (await client.get(url, headers=auth)).status_code == 404


@pytest.mark.parametrize(
    ("filename", "encoded"),
    [("../a.txt", "YQ=="), ("a.html", "YQ=="), ("a.pdf", "YQ=="), ("a.wav", "!"), ("a.txt", "")],
)
def test_reject_bad_originals(tmp_path: Path, filename: str, encoded: str) -> None:
    store = AssetStore(tmp_path, "owner")
    with pytest.raises(PluginAppError, match="invalid_attachment"):
        store.save_attachment(encoded, filename)
    assert not store.root.exists()


def test_original_size_integrity_and_scope(tmp_path: Path) -> None:
    store = AssetStore(tmp_path, "owner")
    with pytest.raises(PluginAppError, match="attachment_too_large"):
        store.save_attachment("A" * (4 * ((MAX_ASSET_BYTES + 2) // 3) + 4), "a.txt")
    meta, text = store.save_attachment("/w==", "a.txt")
    assert text is None
    key = meta["asset_id"]
    with pytest.raises(PluginAppError, match="not_found"):
        AssetStore(tmp_path, "other").load_attachment(key)
    with pytest.raises(PluginAppError, match="not_found"):
        store.load_attachment("../" + key)
    with pytest.raises(PluginAppError, match="not_found"):
        store.load(key)
    (store.root / key).write_bytes(b"changed")
    with pytest.raises(PluginAppError, match="asset_invalid"):
        store.load_attachment(key)


async def test_attachment_cannot_be_forged() -> None:
    ctx = ctx_with()
    for extra in ({"file_name": "a.pdf"}, {"attachment": {"asset_id": "forged"}}):
        with pytest.raises(PluginAppError, match="attachment_required|invalid_input"):
            await domain.command(ctx, "material.save", {"kind": "file", **extra})
    assert not ctx.doc.get("materials")


async def test_organize_failure_preserves_material_and_retry_only_analyzes() -> None:
    ctx = ctx_with()
    await domain.command(ctx, "material.save", {"id": "one", "text": "原始记录"})
    ctx.generate_text = AsyncMock(side_effect=PluginAppError("model_unavailable", status=403))
    with pytest.raises(PluginAppError, match="model_unavailable") as failure:
        await domain.command(ctx, "material.organize", {"id": "one"})
    assert failure.value.status == 403
    assert ctx.doc["materials"][0]["organize_error"] == "model_unavailable"
    ctx.generate_text = AsyncMock(return_value="[]")
    with pytest.raises(PluginAppError, match="material_analysis_invalid"):
        await domain.command(ctx, "material.organize", {"id": "one"})
    ctx.generate_text = AsyncMock(return_value=json.dumps({"formats": ["图文"]}))
    await domain.command(ctx, "material.organize", {"id": "one"})
    (row,) = ctx.doc["materials"]
    assert row["text"] == "原始记录" and row["version"] == 1
    assert not row.get("organize_error") and row["analysis"]["formats"] == ["图文"]
