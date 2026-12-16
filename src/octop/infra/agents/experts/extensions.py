"""Resolve one catalog-selected extension at install time, without running its code."""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import re
from pathlib import Path
from typing import Any, TypedDict
from urllib.parse import quote, urlsplit

import httpx

from octop.infra.agents.experts.skill_profiles import SkillReference, extension_mirror
from octop.infra.skills.skill_packages import (
    ResolvedSkillPackage,
    SkillPackageError,
    resolve_skill_package,
)
from octop.infra.skills.skillhub_common import (
    DEFAULT_SKILLHUB_HOST,
    MAX_HTTP_BYTES,
    skill_market_origin,
)
from octop.infra.skills.skillhub_market import (
    SkillHubMarketError,
    download_skillhub_package,
    parse_skillhub_package,
)


class _Lock(TypedDict):
    sha256: str
    files: dict[str, int]


_LOCKS: dict[str, _Lock] = json.loads(
    Path(__file__).with_name("skill_install.json").read_text(encoding="utf-8")
)
_GITHUB = re.compile(
    r"https://github\.com/([\w.-]+/[\w.-]+)/blob/([a-f0-9]{40})/([\w./-]+)/SKILL\.md"
)
_HUB = re.compile(r"https://skillhub\.cn/skills/([\w.-]+)/([\w.-]+)")


def _verified(name: str, url: str, files: dict[str, bytes]) -> ResolvedSkillPackage:
    """Only install locked paths, excluding publisher metadata and unlisted extras."""
    lock = _LOCKS[name]
    digest = hashlib.sha256()
    checked: list[tuple[str, bytes]] = []
    for path, size in sorted(lock["files"].items()):
        data = files.get(path)
        if data is None or len(data) != size:
            raise SkillPackageError("incomplete extension")
        digest.update(path.encode() + b"\0" + hashlib.sha256(data).digest())
        checked.append((path, data))
    if digest.hexdigest() != lock["sha256"]:
        raise SkillPackageError("extension content mismatch")
    return resolve_skill_package(
        slug=name,
        files=checked,
        source=("skillhub" if _HUB.fullmatch(url) else "url") if url else "mirror",
        source_url=url,
    )


async def _read_http(client: httpx.AsyncClient, url: str, limit: int) -> bytes:
    async with client.stream("GET", url) as response:
        response.raise_for_status()
        buf = bytearray()
        async for chunk in response.aiter_bytes():
            if len(buf) + len(chunk) > limit:
                raise SkillPackageError("unexpected extension file size")
            buf.extend(chunk)
        return bytes(buf)


def mirror_key(name: str) -> str:
    return f"{name}/{_LOCKS[name]['sha256']}.zip"


def verify_mirror_archive(name: str, payload: bytes) -> ResolvedSkillPackage:
    if len(payload) > MAX_HTTP_BYTES:
        raise SkillPackageError("extension archive is too large")
    return _verified(name, "", dict(parse_skillhub_package(payload)))


def _read_local(path: Path) -> bytes:
    with path.open("rb") as stream:
        return stream.read(MAX_HTTP_BYTES + 1)


async def _from_mirror(name: str, origin: str) -> ResolvedSkillPackage:
    """Configured mirrors are exclusive, including on a miss or integrity failure."""
    key = mirror_key(name)
    if Path(origin).is_absolute():
        payload = await asyncio.to_thread(_read_local, Path(origin) / key)
    else:
        url = urlsplit(origin)
        if (
            not url.hostname
            or url.username is not None
            or url.query
            or url.fragment
            or url.scheme not in {"http", "https"}
        ):
            raise SkillPackageError("expected an absolute directory or HTTP(S) mirror URL")
        async with httpx.AsyncClient(timeout=20, follow_redirects=False) as client:
            payload = await _read_http(client, origin.rstrip("/") + "/" + key, MAX_HTTP_BYTES)
    return await asyncio.to_thread(verify_mirror_archive, name, payload)


async def _from_github(name: str, url: str) -> ResolvedSkillPackage:
    match = _GITHUB.fullmatch(url)
    if not match:
        raise SkillPackageError("expected an immutable GitHub revision")
    repo, revision, folder = match.groups()
    root = f"https://raw.githubusercontent.com/{repo}/{revision}/{folder}/"
    files: dict[str, bytes] = {}
    slots = asyncio.Semaphore(6)
    async with httpx.AsyncClient(
        headers={"Accept-Encoding": "identity"}, timeout=12, follow_redirects=False
    ) as client:

        async def fetch(path: str, size: int) -> None:
            async with slots:
                files[path] = await _read_http(client, root + quote(path), size)

        async with asyncio.TaskGroup() as group:
            for path, size in _LOCKS[name]["files"].items():
                group.create_task(fetch(path, size))
    return _verified(name, url, files)


async def download_extension(ref: SkillReference) -> ResolvedSkillPackage:
    """Resolve a server-owned reference. No branch discovery or unscoped slug searches."""
    async with asyncio.timeout(40):
        if mirror := extension_mirror():
            return await _from_mirror(ref.name, mirror)
        hub = _HUB.fullmatch(ref.url)
        if not hub:
            return await _from_github(ref.name, ref.url)
        owner, slug = hub.groups()
        try:
            files = dict(
                await download_skillhub_package(f"@{owner}/{slug}", version=ref.version, timeout=12)
            )
            meta = json.loads(files.get("_meta.json", b"{}"))
            if (
                not isinstance(meta, dict)
                or meta.get("slug") != slug
                or meta.get("version") != ref.version
            ):
                raise SkillPackageError("unexpected SkillHub version")
            return _verified(ref.name, ref.url, files)
        except (SkillHubMarketError, ValueError):
            if not ref.fallback_url or skill_market_origin() != DEFAULT_SKILLHUB_HOST:
                raise
            # The mirror and the upstream commit must pass the same content check.
            return await _from_github(ref.name, ref.fallback_url)


async def write_extension(workspace: Any, package: ResolvedSkillPackage) -> bool:
    """Leave local files intact. A skill becomes visible only after its assets are present."""
    root = f"skills/{package.slug}"
    manifest = f"{root}/SKILL.md"
    if await workspace.aexists(manifest):
        return False
    if await workspace.aexists(root):
        raise SkillPackageError("workspace directory already exists")
    payload = [(p, data) for p, data in package.workspace_uploads() if p != manifest]
    try:
        if payload:
            await workspace.aupload_many(payload)
        text = dict(package.files)["SKILL.md"].decode("utf-8")
        await workspace.awrite_text(manifest, text, force=False)
    except (Exception, asyncio.CancelledError):
        with contextlib.suppress(Exception):
            if not await workspace.aexists(manifest):
                await workspace.adelete(root)
        raise
    return True
