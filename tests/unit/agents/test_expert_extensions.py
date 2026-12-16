"""Catalog extension selection, delivery integrity, opt-outs and workspace preservation."""

from __future__ import annotations

import hashlib
import io
import json
import re
import zipfile
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from tests.support.fakes import FakeHarnessAgent

from octop.infra.agents.experts import composer_files, extensions
from octop.infra.agents.experts.agency import agency_templates
from octop.infra.agents.experts.skill_profiles import PROFILES, SkillReference
from octop.infra.skills.skill_packages import (
    MAX_SKILL_BYTES,
    MAX_SKILL_FILES,
    SkillPackageError,
    resolve_skill_package,
)
from octop.infra.skills.skillhub_market import SkillHubSkillNotFound

_UPSTREAM = "https://github.com/vendor/demo/blob/" + "a" * 40 + "/skills/demo/SKILL.md"
_HUB = "https://skillhub.cn/skills/owner/demo-mirror"
_MANIFEST = b"---\nname: demo\ndescription: Demo\n---\n"
_FILES = {"SKILL.md": _MANIFEST, "references/demo.txt": b"example"}


def test_every_extension_is_pinned_and_complete() -> None:
    refs = {p.extension.name: p.extension for p in PROFILES.values() if p.extension}
    assert len(refs) == 133 and refs.keys() == extensions._LOCKS.keys()
    assert sum(bool(r.fallback_url) for r in refs.values()) == 3
    assert sum(bool(r.version) for r in refs.values()) == 8
    for name, ref in refs.items():
        lock = extensions._LOCKS[name]
        paths = lock["files"]
        assert len(paths) <= MAX_SKILL_FILES and 0 < sum(paths.values()) <= MAX_SKILL_BYTES
        assert paths["SKILL.md"] and re.fullmatch("[a-f0-9]{64}", lock["sha256"])
        assert all(not path.startswith("/") and ".." not in path.split("/") for path in paths)
        if ref.version:
            assert extensions._HUB.fullmatch(ref.url)
        else:
            assert extensions._GITHUB.fullmatch(ref.url)
        if ref.fallback_url:
            assert extensions._GITHUB.fullmatch(ref.fallback_url)


@pytest.fixture
def ref(monkeypatch: pytest.MonkeyPatch) -> SkillReference:
    digest = hashlib.sha256()
    for path, data in sorted(_FILES.items()):
        digest.update(path.encode() + b"\0" + hashlib.sha256(data).digest())
    monkeypatch.setitem(
        extensions._LOCKS,
        "demo",
        {"sha256": digest.hexdigest(), "files": {k: len(v) for k, v in _FILES.items()}},
    )
    monkeypatch.delenv("SKILL_MARKET_ORIGIN", raising=False)
    monkeypatch.delenv("OCTOP_EXPERT_SKILL_MIRROR", raising=False)
    return SkillReference(name="demo", url=_HUB, version="1.2.3", fallback_url=_UPSTREAM)


async def test_versioned_namespace_only_installs_pinned_files(
    ref: SkillReference, monkeypatch: pytest.MonkeyPatch
) -> None:
    data = {
        **_FILES,
        "unlisted.md": b"not part of package",
        "_meta.json": json.dumps({"slug": "demo-mirror", "version": ref.version}).encode(),
    }
    download = AsyncMock(return_value=list(data.items()))
    monkeypatch.setattr(extensions, "download_skillhub_package", download)
    package = await extensions.download_extension(ref)
    assert package.slug == "demo" and dict(package.files) == _FILES
    download.assert_awaited_once_with("@owner/demo-mirror", version="1.2.3", timeout=12)


async def test_only_equivalent_public_mirror_can_fall_back(
    ref: SkillReference, monkeypatch: pytest.MonkeyPatch
) -> None:
    download = AsyncMock(side_effect=SkillHubSkillNotFound("offline"))
    monkeypatch.setattr(extensions, "download_skillhub_package", download)
    fallback = AsyncMock(return_value=extensions._verified("demo", _UPSTREAM, _FILES))
    monkeypatch.setattr(extensions, "_from_github", fallback)
    assert (await extensions.download_extension(ref)).source_url == _UPSTREAM
    fallback.assert_awaited_once_with("demo", _UPSTREAM)
    monkeypatch.setenv("SKILL_MARKET_ORIGIN", "https://mirror.example.com")
    with pytest.raises(SkillHubSkillNotFound):
        await extensions.download_extension(ref)
    assert fallback.await_count == 1


async def test_manifest_only_wrong_release_and_modified_assets_are_rejected(
    ref: SkillReference, monkeypatch: pytest.MonkeyPatch
) -> None:
    single = ref.model_copy(update={"fallback_url": None})
    meta = json.dumps({"slug": "demo-mirror", "version": ref.version}).encode()
    for files in [
        {"SKILL.md": _MANIFEST, "_meta.json": meta},
        {**_FILES, "_meta.json": meta, "references/demo.txt": b"changed"},
        {**_FILES, "_meta.json": meta.replace(b"1.2.3", b"1.2.4")},
    ]:
        monkeypatch.setattr(
            extensions, "download_skillhub_package", AsyncMock(return_value=list(files.items()))
        )
        with pytest.raises(SkillPackageError):
            await extensions.download_extension(single)
    with pytest.raises(SkillPackageError):
        await extensions.download_extension(
            SkillReference(name="demo", url=_UPSTREAM.replace("a" * 40, "main"))
        )


async def test_extension_never_overwrites_or_exposes_partial_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    package = resolve_skill_package(slug="demo", files=list(_FILES.items()), source="url")
    workspace = FakeHarnessAgent(workspace_dir=tmp_path, system_files_path=".octop").workspace
    path = "skills/demo/SKILL.md"
    with monkeypatch.context() as scope:
        scope.setattr(type(workspace), "awrite_text", AsyncMock(side_effect=OSError("disk full")))
        with pytest.raises(OSError):
            await extensions.write_extension(workspace, package)
    assert not await workspace.aexists(path)
    assert await extensions.write_extension(workspace, package)
    assert await workspace.aread_text("skills/demo/references/demo.txt") == "example"
    await workspace.awrite_text(path, "custom")
    assert not await extensions.write_extension(workspace, package)
    assert await workspace.aread_text(path) == "custom"


async def test_explicit_skill_choices_skip_download(monkeypatch: pytest.MonkeyPatch) -> None:
    fetch = AsyncMock()
    monkeypatch.setattr(composer_files, "download_extension", fetch)
    expert = next(e for e in agency_templates() if e.summary.id == "agency-finance-invoice-manager")
    path = "skills/ap-processor/SKILL.md"
    for patch in [
        composer_files.ComposerWorkspacePatch(omit_files=(path,)),
        composer_files.ComposerWorkspacePatch(file_overrides=((path, "mine"),)),
    ]:
        await composer_files.prepare_expert_initializer(
            expert, report=composer_files.ComposerApplyReport(), install_extension=True, patch=patch
        )
    fetch.assert_not_awaited()


def _archive() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as output:
        for path, raw in _FILES.items():
            output.writestr(path, raw)
    return buf.getvalue()


async def test_offline_mirror_checks_every_file_and_never_falls_through(
    ref: SkillReference, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("OCTOP_EXPERT_SKILL_MIRROR", str(tmp_path))
    public = AsyncMock()
    monkeypatch.setattr(extensions, "_from_github", public)
    monkeypatch.setattr(extensions, "download_skillhub_package", public)
    assert ref.model_dump()["mirrored"] is True and str(tmp_path) not in ref.model_dump_json()
    key = extensions.mirror_key("demo")
    assert key == f"demo/{extensions._LOCKS['demo']['sha256']}.zip"
    dest = tmp_path / key
    with pytest.raises(FileNotFoundError):
        await extensions.download_extension(ref)
    dest.parent.mkdir()
    dest.write_bytes(_archive())
    package = await extensions.download_extension(ref)
    assert dict(package.files) == _FILES and package.source == "mirror"
    dest.write_bytes(b"bad")
    with pytest.raises(extensions.SkillHubMarketError):
        await extensions.download_extension(ref)
    public.assert_not_awaited()


async def test_http_mirror_exclusively_fetches_one_versioned_package(
    ref: SkillReference, monkeypatch: pytest.MonkeyPatch
) -> None:
    import httpx

    urls = []

    def serve(request: httpx.Request) -> httpx.Response:
        urls.append(str(request.url))
        if len(urls) == 1:
            return httpx.Response(200, content=_archive())
        return httpx.Response(302, headers={"Location": _UPSTREAM})

    client = httpx.AsyncClient
    monkeypatch.setattr(
        extensions.httpx,
        "AsyncClient",
        lambda **kwargs: client(transport=httpx.MockTransport(serve), **kwargs),
    )
    origin = "https://assets.example.net/tabby/skills"
    monkeypatch.setenv("OCTOP_EXPERT_SKILL_MIRROR", origin + "/")
    gh = ref.model_copy(update={"url": _UPSTREAM, "version": None, "fallback_url": None})
    package = await extensions.download_extension(gh)
    assert dict(package.files) == _FILES
    with pytest.raises(httpx.HTTPStatusError):
        await extensions.download_extension(gh)
    assert urls == [origin + "/" + extensions.mirror_key("demo")] * 2
