"""Host absolute path helpers for workspace download / preview."""

from __future__ import annotations

import os
from pathlib import Path

import pytest

from octop.infra.gateway.media.backend_files import (
    HostPathDeniedError,
    _resolve_allowed_abs_path,
    check_workspace_host_path,
    file_url_to_abs_path,
    is_allowed_host_download_abs_path,
    is_allowed_workspace_path,
    is_host_absolute_path,
    read_file_url_bytes,
    resolve_preview_payload,
)


@pytest.mark.parametrize(
    ("path", "expected"),
    [
        ("/Users/me/Desktop/a.pptx", True),
        ("/outbound/a.pptx", True),
        ("~/.octop/octop.db", True),
        ("~", True),
        ("outbound/a.pptx", False),
        ("file:///tmp/x", True),
        (r"C:\Users\me\a.pptx", True),
        (r"\\server\share\a.pptx", True),
        ("", False),
    ],
)
def test_is_host_absolute_path(path: str, expected: bool) -> None:
    assert is_host_absolute_path(path) is expected


def test_allowed_host_download_under_workspace(tmp_path: Path) -> None:
    ws = tmp_path / "workspace"
    target = ws / "outbound" / "a.pptx"
    target.parent.mkdir(parents=True)
    target.write_bytes(b"x")
    assert is_allowed_host_download_abs_path(str(target), workspace=ws) is True


def test_allowed_host_download_desktop_style(tmp_path: Path) -> None:
    desktop = tmp_path / "Desktop" / "deck.pptx"
    desktop.parent.mkdir(parents=True)
    desktop.write_bytes(b"PK")
    # Outside workspace but not a system root — tool send_file paths.
    assert is_allowed_host_download_abs_path(str(desktop), workspace=tmp_path / "ws") is True


def test_denied_host_download_etc(tmp_path: Path) -> None:
    assert is_allowed_host_download_abs_path("/etc/passwd", workspace=tmp_path) is False


@pytest.mark.parametrize(
    "host_path",
    [
        "/root/.ssh/id_rsa",
        "/var/log/system.log",
        "/Users/otheruser/secret.txt",
        "/home/otheruser/secret.txt",
        "~/.octop/octop.db",
        "~/.ssh/id_rsa",
        "~nonexistent_octop_user_xyz/secret.txt",
    ],
)
def test_denied_host_download_outside_allowlist(tmp_path: Path, host_path: str) -> None:
    ws = tmp_path / "workspace"
    ws.mkdir()
    assert is_allowed_host_download_abs_path(host_path, workspace=ws) is False


def test_denied_control_plane_home_outside_workspace(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    home = tmp_path / "octop-home"
    monkeypatch.setenv("OCTOP_HOME", str(home))
    workspace = home / "agents" / "MINE"
    workspace.mkdir(parents=True)
    own = workspace / "SOUL.md"
    own.write_text("me", encoding="utf-8")
    database = home / "octop.db"
    database.write_bytes(b"db")
    other = home / "agents" / "OTHER" / "SOUL.md"
    other.parent.mkdir(parents=True)
    other.write_text("other", encoding="utf-8")

    assert is_allowed_host_download_abs_path(str(own), workspace=workspace) is True
    assert is_allowed_host_download_abs_path(str(database), workspace=workspace) is False
    assert is_allowed_host_download_abs_path(str(other), workspace=workspace) is False


def test_denied_harness_browser(tmp_path: Path) -> None:
    path = tmp_path / ".harness-browser" / "screenshots" / "x.png"
    path.parent.mkdir(parents=True)
    path.write_bytes(b"x")
    assert is_allowed_host_download_abs_path(str(path), workspace=tmp_path) is False


def test_denied_octop_browser(tmp_path: Path) -> None:
    path = tmp_path / ".octop-browser" / "screenshots" / "x.png"
    path.parent.mkdir(parents=True)
    path.write_bytes(b"x")
    assert is_allowed_host_download_abs_path(str(path), workspace=tmp_path) is False


def test_file_url_windows_drive_decodes_unicode() -> None:
    """file:///C:/… must unquote and match native Path form (Windows CI)."""
    url = "file:///C:/Users/me/out/%E4%BF%9D%E6%8A%A4.pptx"
    assert file_url_to_abs_path(url) == str(Path("C:/Users/me/out/保护.pptx"))


posix_only = pytest.mark.skipif(os.name != "posix", reason="POSIX paths / symlinks")


def _layout(tmp_path: Path) -> tuple[Path, Path]:
    home = tmp_path / ".octop"
    workspace = home / "agents" / "A1" / "workspace"
    workspace.mkdir(parents=True)
    (home / "octop.db").write_bytes(b"db")
    (home / "config.json").write_text("{}")
    return home, workspace


def test_workspace_host_path_allows_workspace_and_user_files(tmp_path: Path) -> None:
    home, ws = _layout(tmp_path)
    inside = ws / "outbound" / "a.pptx"
    desktop = tmp_path / "Desktop" / "deck.pptx"
    desktop.parent.mkdir()
    desktop.write_bytes(b"PK")
    assert check_workspace_host_path(str(inside), workspace=ws, octop_home=home) == str(inside)
    assert check_workspace_host_path(str(desktop), workspace=ws, octop_home=home) == str(desktop)


@pytest.mark.parametrize("name", ["octop.db", "config.json", "logs/octop.log", "backups/x.tar"])
def test_workspace_host_path_denies_octop_home(tmp_path: Path, name: str) -> None:
    home, ws = _layout(tmp_path)
    with pytest.raises(HostPathDeniedError):
        check_workspace_host_path(str(home / name), workspace=ws, octop_home=home)


def test_workspace_host_path_denies_traversal_out_of_workspace(tmp_path: Path) -> None:
    home, ws = _layout(tmp_path)
    sneaky = os.path.join(str(ws), "..", "..", "..", "octop.db")
    with pytest.raises(HostPathDeniedError):
        check_workspace_host_path(sneaky, workspace=ws, octop_home=home)


def test_workspace_host_path_other_agent_needs_access(tmp_path: Path) -> None:
    home, ws = _layout(tmp_path)
    other = home / "agents" / "B2" / "workspace" / "report.md"
    other.parent.mkdir(parents=True)
    other.write_text("x")
    with pytest.raises(HostPathDeniedError):
        check_workspace_host_path(str(other), workspace=ws, octop_home=home)
    with pytest.raises(HostPathDeniedError):
        check_workspace_host_path(
            str(other), workspace=ws, octop_home=home, may_access_agent=lambda _id: False
        )
    allowed = check_workspace_host_path(
        str(other), workspace=ws, octop_home=home, may_access_agent=lambda aid: aid == "B2"
    )
    assert allowed == str(other)


def test_workspace_host_path_expands_home_relative(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    home, ws = _layout(tmp_path)
    with pytest.raises(HostPathDeniedError):
        check_workspace_host_path("~/.octop/octop.db", workspace=ws, octop_home=home)
    notes = check_workspace_host_path("~/notes.txt", workspace=ws, octop_home=home)
    assert Path(notes) == tmp_path / "notes.txt"


def test_workspace_host_path_protected_file_and_jail(tmp_path: Path) -> None:
    home, ws = _layout(tmp_path)
    external_db = tmp_path / "data" / "octop.db"
    external_db.parent.mkdir()
    external_db.write_bytes(b"db")
    with pytest.raises(HostPathDeniedError):
        check_workspace_host_path(
            str(external_db), workspace=ws, octop_home=home, protected_files=(external_db,)
        )
    jail = tmp_path / "jail"
    (jail / "ok.txt").parent.mkdir()
    (jail / "ok.txt").write_text("x")
    assert check_workspace_host_path(
        str(jail / "ok.txt"), workspace=ws, octop_home=home, jail_root=str(jail)
    ) == str(jail / "ok.txt")
    with pytest.raises(HostPathDeniedError):
        check_workspace_host_path(
            str(tmp_path / "Desktop" / "x"), workspace=ws, octop_home=home, jail_root=str(jail)
        )
    # The agent's own workspace stays reachable for a jailed owner.
    assert check_workspace_host_path(
        str(ws / "a.txt"), workspace=ws, octop_home=home, jail_root=str(jail)
    ) == str(ws / "a.txt")


@posix_only
def test_workspace_host_path_follows_symlinks_into_home(tmp_path: Path) -> None:
    home, ws = _layout(tmp_path)
    link = tmp_path / "innocent"
    link.symlink_to(home)
    with pytest.raises(HostPathDeniedError):
        check_workspace_host_path(str(link / "octop.db"), workspace=ws, octop_home=home)


@posix_only
def test_workspace_host_path_denies_system_roots(tmp_path: Path) -> None:
    home, ws = _layout(tmp_path)
    with pytest.raises(HostPathDeniedError):
        check_workspace_host_path("/etc/passwd", workspace=ws, octop_home=home)


def test_download_allowlist_no_longer_trusts_any_octop_agents_dir(tmp_path: Path) -> None:
    """The system denylist alone still allows ordinary paths; the home guard is separate."""
    target = tmp_path / ".octop" / "agents" / "X" / "f.txt"
    target.parent.mkdir(parents=True)
    target.write_text("x")
    assert is_allowed_host_download_abs_path(str(target), workspace=tmp_path / "ws") is True


@pytest.mark.skipif(os.name != "posix", reason="POSIX /root home semantics")
def test_linux_root_home_allows_own_workspace_while_blocking_sensitive_paths(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("octop.infra.gateway.media.backend_files.Path.home", lambda: Path("/root"))
    monkeypatch.setenv("OCTOP_HOME", "/root/.octop")
    ws = Path("/root/.octop/agents/agentA")
    roots = (Path("/root/.octop"),)

    assert is_allowed_workspace_path(
        ".", workspace=ws, control_plane_roots_extra=roots, agent_id="agentA"
    )
    assert is_allowed_workspace_path(
        "AGENTS.md", workspace=ws, control_plane_roots_extra=roots, agent_id="agentA"
    )
    assert is_allowed_host_download_abs_path(
        "/root/.octop/agents/agentA/outbound/report.pdf",
        workspace=ws,
        control_plane_roots_extra=roots,
        agent_id="agentA",
    )
    assert (
        _resolve_allowed_abs_path(
            "/root/.octop/agents/agentA/outbound/img.png",
            workspace=ws,
            control_plane_roots_extra=roots,
            agent_id="agentA",
        )
        is not None
    )

    for denied in (
        "/root/.ssh/id_rsa",
        "~/.ssh/id_rsa",
        "/root/.octop/octop.db",
        "~/.octop/octop.db",
        "/root/.octop/agents/agentB/SOUL.md",
        "/etc/passwd",
    ):
        assert not is_allowed_host_download_abs_path(
            denied,
            workspace=ws,
            control_plane_roots_extra=roots,
            agent_id="agentA",
        )
        assert not is_allowed_workspace_path(
            denied,
            workspace=ws,
            control_plane_roots_extra=roots,
            agent_id="agentA",
        )
        assert (
            _resolve_allowed_abs_path(
                denied,
                workspace=ws,
                control_plane_roots_extra=roots,
                agent_id="agentA",
            )
            is None
        )


@pytest.mark.skipif(os.name != "posix", reason="POSIX /root home semantics")
def test_linux_octop_home_under_root_with_non_root_home(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("octop.infra.gateway.media.backend_files.Path.home", lambda: Path("/data"))
    monkeypatch.setenv("OCTOP_HOME", "/root/.octop")
    ws = Path("/root/.octop/agents/agentA")
    roots = (Path("/root/.octop"),)

    assert is_allowed_workspace_path(
        ".", workspace=ws, control_plane_roots_extra=roots, agent_id="agentA"
    )
    assert is_allowed_host_download_abs_path(
        "/root/.octop/agents/agentA/outbound/a.txt",
        workspace=ws,
        control_plane_roots_extra=roots,
        agent_id="agentA",
    )
    assert not is_allowed_host_download_abs_path(
        "/root/.ssh/id_rsa",
        workspace=ws,
        control_plane_roots_extra=roots,
        agent_id="agentA",
    )


@pytest.mark.skipif(os.name != "posix", reason="POSIX /root home semantics")
def test_container_slash_home_does_not_bypass_root_denylist(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr("octop.infra.gateway.media.backend_files.Path.home", lambda: Path("/"))
    monkeypatch.setenv("OCTOP_HOME", "/data/.octop")
    ws = tmp_path / "ws"
    ws.mkdir()

    assert not is_allowed_host_download_abs_path("/root/.ssh/id_rsa", workspace=ws)
    assert not is_allowed_host_download_abs_path("/etc/passwd", workspace=ws)


def test_extra_allowed_virtual_roots_for_sandbox_workspaces(tmp_path: Path) -> None:
    ws = tmp_path / "host-ws"
    ws.mkdir()

    assert not is_allowed_host_download_abs_path("/workspace/sub/up.bin", workspace=ws)
    assert is_allowed_host_download_abs_path(
        "/workspace/sub/up.bin",
        workspace=ws,
        extra_allowed_virtual_roots=("/workspace",),
    )
    assert is_allowed_host_download_abs_path(
        "file:///workspace/sub/up.bin",
        workspace=ws,
        extra_allowed_virtual_roots=("/workspace",),
    )
    assert is_allowed_workspace_path(
        "/workspace/sub/up.bin",
        workspace=ws,
        extra_allowed_virtual_roots=("/workspace",),
    )

    for denied in (
        "/workspace/../../etc/passwd",
        "/workspace/../secret.txt",
        "/workspace2/file.txt",
        "/etc/passwd",
        "~/secret.txt",
    ):
        assert not is_allowed_host_download_abs_path(
            denied,
            workspace=ws,
            extra_allowed_virtual_roots=("/workspace",),
        )
        assert not is_allowed_workspace_path(
            denied,
            workspace=ws,
            extra_allowed_virtual_roots=("/workspace",),
        )

    assert not is_allowed_host_download_abs_path(
        "/etc/passwd",
        workspace=ws,
        extra_allowed_virtual_roots=("/", "/etc", "/proc"),
    )


@pytest.mark.asyncio
async def test_resolve_preview_payload_virtual_root_never_falls_back_to_host(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    host_ws = tmp_path / "host-ws"
    host_ws.mkdir()
    called_host_fallback = False

    async def _fail_if_called(*_args: object, **_kwargs: object) -> bytes | None:
        nonlocal called_host_fallback
        called_host_fallback = True
        return b"host-leak"

    monkeypatch.setattr(
        "octop.infra.gateway.media.backend_files._read_host_file_bytes",
        _fail_if_called,
    )

    class _FakeWorkspace:
        workspace_dir = host_ws

        def __init__(self, payload: bytes | None) -> None:
            self.payload = payload
            self.seen: list[str] = []

        async def adownload_bytes(self, path: str) -> bytes | None:
            self.seen.append(path)
            return self.payload

    ws_hit = _FakeWorkspace(b"png-bytes")
    result = await resolve_preview_payload(
        source="/workspace/out/chart.png",
        workspace=ws_hit,  # type: ignore[arg-type]
        host_workspace=host_ws,
        extra_allowed_virtual_roots=("/workspace",),
    )
    assert result == (b"png-bytes", "image/png")
    assert ws_hit.seen == ["/workspace/out/chart.png"]
    assert not called_host_fallback

    ws_miss = _FakeWorkspace(None)
    missed = await resolve_preview_payload(
        source="/workspace/out/missing.png",
        workspace=ws_miss,  # type: ignore[arg-type]
        host_workspace=host_ws,
        extra_allowed_virtual_roots=("/workspace",),
    )
    assert missed is None
    assert not called_host_fallback


@posix_only
@pytest.mark.asyncio
async def test_read_file_url_bytes_blocks_outbound_symlink_escape_and_traversal(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    octop_home = tmp_path / ".octop"
    octop_home.mkdir()
    monkeypatch.setenv("OCTOP_HOME", str(octop_home))
    secret_db = octop_home / "octop.db"
    secret_db.write_bytes(b"sqlite-secret")

    ws_dir = octop_home / "agents" / "A1" / "workspace"
    outbound = ws_dir / "outbound"
    outbound.mkdir(parents=True)
    escape_db_link = outbound / "leak-db.txt"
    escape_db_link.symlink_to(secret_db)
    outside_tmp = tmp_path / "outside.txt"
    outside_tmp.write_bytes(b"outside-ws")
    escape_rel_link = outbound / "leak-rel.txt"
    escape_rel_link.symlink_to(outside_tmp)
    legit = outbound / "ok.txt"
    legit.write_bytes(b"safe-data")

    class _FakeWorkspace:
        workspace_dir = ws_dir

        def __init__(self) -> None:
            self.seen: list[str] = []

        async def adownload_bytes(self, path: str) -> bytes | None:
            self.seen.append(path)
            target = Path(path) if os.path.isabs(path) else ws_dir / path
            return target.read_bytes() if target.is_file() else None

        async def aupload_bytes(self, _path: str, _data: bytes) -> None:
            raise AssertionError("should not upload denied file")

    ws = _FakeWorkspace()
    assert await read_file_url_bytes(ws, f"file://{escape_db_link}") is None  # type: ignore[arg-type]
    assert await read_file_url_bytes(ws, "outbound/leak-rel.txt") is None  # type: ignore[arg-type]
    assert await read_file_url_bytes(ws, "../secret.txt") is None  # type: ignore[arg-type]
    assert ws.seen == []
    assert await read_file_url_bytes(ws, f"file://{legit}") == b"safe-data"  # type: ignore[arg-type]
