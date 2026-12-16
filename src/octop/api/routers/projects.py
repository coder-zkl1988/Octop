"""Conversation groups ("分组"): user-owned, with an optional linked local folder.

A group organizes the owner's conversations across experts. When it links a
folder, each turn of a conversation in the group tells the expert to read
references there and save what it produces there first.
"""

from __future__ import annotations

import os
from typing import Any

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, Field

from octop.api.deps import current_user, get_server
from octop.infra.agents.workspace.dir import assert_safe_workspace_dir
from octop.infra.db.repos.projects import ProjectNameTaken, ProjectRow
from octop.infra.errors import ErrorCode, OctopError
from octop.infra.users.identity import User
from octop.infra.users.resource_policy import (
    POLICY_WORKSPACE_ROOT_DIR,
    effective_workspace_root_dir,
)
from octop.infra.utils.host_dirs import assert_safe_host_path, host_path_text

router = APIRouter()

_NAME_MAX = 60


class ProjectCreateBody(BaseModel):
    name: str = Field(..., min_length=1, max_length=_NAME_MAX, pattern=r"\S")
    folder: str = Field(default="", description="Absolute host folder to link; empty for none.")


class ProjectPatchBody(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=_NAME_MAX, pattern=r"\S")
    folder: str | None = Field(default=None, description="New folder; empty string unlinks it.")


def project_payload(row: ProjectRow) -> dict[str, Any]:
    return {
        "project_id": row.project_id,
        "name": row.name,
        "folder": row.folder,
        "created_at": row.created_at,
        "updated_at": row.updated_at,
    }


def _clean_name(raw: str) -> str:
    return " ".join(raw.split())


def validated_folder(server: Any, user: User, raw: str | None) -> str:
    """Normalize a linked folder, with the same rules as an expert workspace."""
    text = (raw or "").strip()
    if not text:
        return ""
    allowed = effective_workspace_root_dir(
        server.services.user_policy_repo.get(user.id, POLICY_WORKSPACE_ROOT_DIR)
    )
    try:
        resolved = assert_safe_host_path(text, restrict_to_home=False, restrict_to_root=allowed)
        assert_safe_workspace_dir(os.fspath(resolved))
    except (OctopError, ValueError) as exc:
        raise OctopError(ErrorCode.PROJECT_FOLDER_INVALID, f"folder not allowed: {exc}") from exc
    if not resolved.is_dir():
        raise OctopError(ErrorCode.PROJECT_FOLDER_INVALID, "folder does not exist")
    return host_path_text(resolved)


def require_project(server: Any, user: User, project_id: str) -> ProjectRow:
    row: ProjectRow | None = server.services.project_repo.get_for_owner(project_id, user.id)
    if row is None:
        raise OctopError(ErrorCode.PROJECT_NOT_FOUND, "group not found")
    return row


@router.get("/projects", summary="List my conversation groups")
async def list_projects(
    user: User = Depends(current_user),
    server: Any = Depends(get_server),
) -> list[dict[str, Any]]:
    return [project_payload(r) for r in server.services.project_repo.list_for_owner(user.id)]


@router.post("/projects", status_code=201, summary="Create a conversation group")
async def create_project(
    body: ProjectCreateBody,
    user: User = Depends(current_user),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    name = _clean_name(body.name)
    folder = validated_folder(server, user, body.folder)
    try:
        row = server.services.project_repo.create(owner_user_id=user.id, name=name, folder=folder)
    except ProjectNameTaken as exc:
        raise OctopError(ErrorCode.PROJECT_NAME_TAKEN, "group name already used") from exc
    return project_payload(row)


@router.patch("/projects/{project_id}", summary="Rename a group or change its folder")
async def update_project(
    project_id: str,
    body: ProjectPatchBody,
    user: User = Depends(current_user),
    server: Any = Depends(get_server),
) -> dict[str, Any]:
    require_project(server, user, project_id)
    name = _clean_name(body.name) if body.name is not None else None
    folder = validated_folder(server, user, body.folder) if body.folder is not None else None
    try:
        row = server.services.project_repo.update(project_id, name=name, folder=folder)
    except ProjectNameTaken as exc:
        raise OctopError(ErrorCode.PROJECT_NAME_TAKEN, "group name already used") from exc
    if row is None:  # pragma: no cover - checked above
        raise OctopError(ErrorCode.PROJECT_NOT_FOUND, "group not found")
    return project_payload(row)


@router.delete("/projects/{project_id}", status_code=204, summary="Delete a group")
async def delete_project(
    project_id: str,
    user: User = Depends(current_user),
    server: Any = Depends(get_server),
) -> Response:
    """Conversations in the group stay; they just leave it."""
    require_project(server, user, project_id)
    server.services.project_repo.delete(project_id)
    return Response(status_code=204)


@router.get("/projects/{project_id}/threads", summary="Conversations in a group")
async def list_project_threads(
    project_id: str,
    limit: int = Query(50, ge=1, le=200),
    user: User = Depends(current_user),
    server: Any = Depends(get_server),
) -> list[dict[str, Any]]:
    require_project(server, user, project_id)
    rows = server.services.thread_repo.list_for_project(
        project_id=project_id, user_id=user.id, limit=limit
    )
    return [
        {
            "thread_id": r.thread_id,
            "agent_id": r.agent_id,
            "title": r.title,
            "last_active": r.last_active,
            "created_at": r.created_at,
            "pinned": r.pinned,
        }
        for r in rows
    ]
