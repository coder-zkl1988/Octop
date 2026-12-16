"""User-owned conversation groups ("分组") with an optional linked folder."""

from __future__ import annotations

import sqlite3
from dataclasses import dataclass

from octop.infra.db.pool import DatabasePool
from octop.infra.db.repos._base import DbRow, map_rows, now_ts
from octop.infra.utils.ulid import new_short_id

try:
    from psycopg import errors as pg_errors
except ImportError:  # pragma: no cover - postgres driver is optional in unit tests
    pg_errors = None  # type: ignore[assignment]


class ProjectNameTaken(ValueError):
    """Another group of the same owner already uses this name."""


def _is_unique_violation(exc: BaseException) -> bool:
    if isinstance(exc, sqlite3.IntegrityError):
        return "unique" in str(exc).lower()
    return pg_errors is not None and isinstance(exc, pg_errors.UniqueViolation)


@dataclass(frozen=True)
class ProjectRow:
    id: int
    project_id: str
    owner_user_id: int
    name: str
    folder: str
    created_at: int
    updated_at: int

    @classmethod
    def from_row(cls, row: DbRow) -> ProjectRow:
        return cls(
            id=int(row["id"]),
            project_id=str(row["project_id"]),
            owner_user_id=int(row["owner_user_id"]),
            name=str(row["name"]),
            folder=str(row["folder"] or ""),
            created_at=int(row["created_at"]),
            updated_at=int(row["updated_at"]),
        )


class ProjectRepo:
    """Groups belong to one user. Deleting one leaves its threads ungrouped."""

    def __init__(self, db: DatabasePool) -> None:
        self._db = db

    def get(self, project_id: str) -> ProjectRow | None:
        with self._db.connect() as conn:
            row = conn.execute(
                "SELECT * FROM projects WHERE project_id = ?", (project_id,)
            ).fetchone()
        return ProjectRow.from_row(row) if row else None

    def get_for_owner(self, project_id: str, owner_user_id: int) -> ProjectRow | None:
        row = self.get(project_id)
        return row if row is not None and row.owner_user_id == owner_user_id else None

    def list_for_owner(self, owner_user_id: int) -> list[ProjectRow]:
        with self._db.connect() as conn:
            rows = conn.execute(
                "SELECT * FROM projects WHERE owner_user_id = ? ORDER BY updated_at DESC, id DESC",
                (owner_user_id,),
            ).fetchall()
        return map_rows(rows, ProjectRow)

    def create(self, *, owner_user_id: int, name: str, folder: str = "") -> ProjectRow:
        project_id = ""
        for _ in range(8):
            candidate = f"p{new_short_id(8)}"
            if self.get(candidate) is None:
                project_id = candidate
                break
        if not project_id:
            raise RuntimeError("failed to allocate unique project_id")
        ts = now_ts()
        try:
            with self._db.transaction() as conn:
                conn.execute(
                    "INSERT INTO projects("
                    "project_id, owner_user_id, name, folder, created_at, updated_at"
                    ") VALUES (?, ?, ?, ?, ?, ?)",
                    (project_id, owner_user_id, name, folder, ts, ts),
                )
        except Exception as exc:
            if _is_unique_violation(exc):
                raise ProjectNameTaken(name) from exc
            raise
        row = self.get(project_id)
        if row is None:  # pragma: no cover - insert just succeeded
            raise RuntimeError("project insert vanished")
        return row

    def update(
        self,
        project_id: str,
        *,
        name: str | None = None,
        folder: str | None = None,
    ) -> ProjectRow | None:
        sets: list[str] = []
        params: list[object] = []
        if name is not None:
            sets.append("name = ?")
            params.append(name)
        if folder is not None:
            sets.append("folder = ?")
            params.append(folder)
        sets.append("updated_at = ?")
        params.append(now_ts())
        params.append(project_id)
        try:
            with self._db.transaction() as conn:
                conn.execute(
                    f"UPDATE projects SET {', '.join(sets)} WHERE project_id = ?",
                    tuple(params),
                )
        except Exception as exc:
            if _is_unique_violation(exc):
                raise ProjectNameTaken(name or "") from exc
            raise
        return self.get(project_id)

    def touch(self, project_id: str) -> None:
        """Move a group to the top of its owner's list."""
        with self._db.transaction() as conn:
            conn.execute(
                "UPDATE projects SET updated_at = ? WHERE project_id = ?",
                (now_ts(), project_id),
            )

    def delete(self, project_id: str) -> None:
        with self._db.transaction() as conn:
            # ``ON DELETE SET NULL`` covers this too; keep it explicit for
            # databases restored without foreign-key enforcement.
            conn.execute("UPDATE threads SET project_id = NULL WHERE project_id = ?", (project_id,))
            conn.execute("DELETE FROM projects WHERE project_id = ?", (project_id,))
