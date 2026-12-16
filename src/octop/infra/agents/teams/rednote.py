"""Room-specific assignments for the Xiaohongshu preset, never a grant of plugin access."""

from __future__ import annotations

from typing import Any

from octop.i18n import tr
from octop.infra.agents.settings.profile import parse_config_json
from octop.infra.agents.teams.service import is_team_agent

ROLES = {
    "agency-marketing-xiaohongshu-operator": "ops",
    "agency-marketing-content-creator": "writing",
    "agency-design-image-prompt-engineer": "art",
    "agency-design-brand-guardian": "review",
    "agency-support-support-responder": "comments",
    "agency-engineering-data-visualization-engineer": "metrics",
}


def is_operations_team(row: Any) -> bool:
    return is_team_agent(row) and (
        parse_config_json(getattr(row, "config_json", None)).get("team_preset") == "rednote"
    )


def role_of(member: Any) -> str | None:
    return ROLES.get(getattr(member, "template_name", None) or "")


def assignment(member: Any, locale: str) -> str:
    role = role_of(member)
    boundary = tr("teams.rednote.operator" if role == "ops" else "teams.rednote.support", locale)
    return f"{boundary}\n{tr(f'teams.rednote.{role}.duty', locale)}" if role else boundary


def welcome_card(role: str) -> dict[str, Any]:
    def localized(field: str) -> dict[str, str]:
        return {lang: tr(f"teams.rednote.{role}.{field}", lang) for lang in ("zh", "en")}

    return {
        "title": localized("title"),
        "description": localized("prompt"),
        "prompt": localized("prompt"),
    }
