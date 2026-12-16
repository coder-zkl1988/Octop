"""Curated, offline skill decisions for first-party templates and known portal packages."""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from pydantic import BaseModel, ConfigDict, Field, computed_field

from octop.infra.connectors.catalog import get_catalog_entry

_ROOT = Path(__file__).parent

# Only adjust known optional built-ins when creating a new role. Leave core
# workspace, memory, planning, package skills and the owner's later edits alone.
_OPTIONAL_BUILTINS = {
    "apple-notes",
    "apple-reminders",
    "architecture-diagram",
    "ascii-art",
    "ascii-video",
    "docker-management",
    "excalidraw",
    "fastmcp",
    "findmy",
    "imessage",
    "jupyter-live-kernel",
    "llm-wiki",
    "manim-video",
    "mcporter",
    "nano-pdf",
    "ocr-and-documents",
    "powerpoint",
    "skill-creator",
    "systematic-debugging",
    "watchers",
}


def skill_markdown(slug: str, labels: dict[str, str], description: str, body: str) -> str:
    # Quote YAML scalars, including summaries containing colons or quotes.
    desc = json.dumps(" ".join(description.split()), ensure_ascii=False)
    label = json.dumps(labels, ensure_ascii=False)
    return (
        f"---\nname: {slug}\ndescription: {desc}\nmetadata:\n  octop:\n    label: {label}\n"
        f"---\n\n{body.strip()}\n"
    )


def extension_mirror() -> str:
    return os.environ.get("OCTOP_EXPERT_SKILL_MIRROR", "").strip()


class SkillReference(BaseModel):
    """Public origin of a role extension. Only the server catalog selects sources."""

    name: str
    url: str
    version: str | None = None
    fallback_url: str | None = None

    @computed_field
    def mirrored(self) -> bool:
        """The UI needs the delivery mode, never the address of a private mirror."""
        return bool(extension_mirror())


class SkillProfile(BaseModel):
    model_config = ConfigDict(frozen=True, extra="forbid")

    slug: str
    title: dict[str, str]
    task: dict[str, str]
    preferred_skills: tuple[str, ...]
    optional_skills: tuple[str, ...]
    tools: tuple[str, ...] = ()
    connectors: dict[str, dict[str, str]] = Field(default_factory=dict)
    extension: SkillReference | None = None

    @property
    def path(self) -> str:
        return f"skills/{self.slug}/SKILL.md"

    def disabled(self, bundled: tuple[str, ...] = ()) -> tuple[str, ...]:
        # A packaged skill may use the same slug as a built-in (notably llm-wiki).
        return tuple(sorted(_OPTIONAL_BUILTINS.difference(self.preferred_skills, bundled)))

    def markdown(self, locale: str, *, checks: str = "") -> str:
        """The editor and initial workspace use the exact same, local-only instructions."""
        lang = "zh" if locale == "zh" else "en"
        title, task = self.title[lang], self.task[lang]
        words = _GUIDANCE[lang]
        sections = [f"# {title}", task]
        if checks:
            sections.append(f"## {words['review']}\n\n{checks}")
        for group, skills in (
            ("preferred", self.preferred_skills),
            ("optional", self.optional_skills),
        ):
            lines = [f"## {words[group]}", ""]
            lines.extend(f"- `{skill}`  {words['uses'][skill]}" for skill in skills)
            sections.append("\n".join(lines))
        if self.tools or self.connectors:
            names = [*self.tools, *(label[lang] for label in self.connectors.values())]
            sections.append(words["access"].format(names=", ".join(names)))
        return skill_markdown(self.slug, self.title, f"{title} · {task}", "\n\n".join(sections))


def _load_profiles() -> dict[str, SkillProfile]:
    sources = json.loads((_ROOT / "skill_sources.json").read_text(encoding="utf-8"))
    data = json.loads((_ROOT / "skill_profiles.json").read_text(encoding="utf-8"))
    profiles = {}
    for key, fields in data.items():
        # Keep the shipped workbench slug stable for edits and disabled skill settings.
        slug = "xhs-operations" if key == "agency-marketing-xiaohongshu-operator" else f"task-{key}"
        labels = {}
        for kind in fields.pop("connectors", []):
            entry = get_catalog_entry(kind)
            if entry is None:
                raise ValueError(f"{key}: unknown connector {kind}")
            labels[kind] = {"zh": entry.name.zh, "en": entry.name.en}
        ref = fields.pop("extension", None)
        profiles[key] = SkillProfile(
            slug=slug,
            connectors=labels,
            extension=SkillReference(name=ref, **sources[ref]) if ref else None,
            **fields,
        )
    return profiles


_GUIDANCE = json.loads((_ROOT / "skill_guidance.json").read_text(encoding="utf-8"))
PROFILES = _load_profiles()


def package_profile(template_id: str, slugs: tuple[str, ...]) -> SkillProfile | None:
    """Never overlay an existing package skill or an unrelated template."""
    profile = PROFILES.get(template_id)
    if not profile or template_id.startswith("agency-") or profile.slug in slugs:
        return None
    return profile


def market_skill_fields(
    item: dict[str, Any], *, locale: str | None = None, skillset: bool = False
) -> dict[str, Any]:
    slug = str(item.get("slug") or "")
    raw = item.get("skill_slugs")
    slugs = tuple(s for s in raw if isinstance(s, str)) if isinstance(raw, list) else ()
    count = int(item.get("skill_count") or len(slugs))
    # This archive only ships tencentcloud-infra. Do not patch future releases.
    if slug == "cvm-cluster-doctor" and item.get("sha256") == (
        "94eae8a22324c7a35360f0ba05b6550574e47a44374e6146fb692f872d8fa24d"
    ):
        slugs = ("tencentcloud-infra",)
        count = 1
    # Skill-package imports copy the upstream package only.
    profile = None if skillset else package_profile(slug, slugs)
    if not profile:
        return {"skill_slugs": list(slugs), "skill_count": count}
    return {
        "skill_slugs": [*slugs, profile.slug],
        "skill_count": count + 1,
        "skill_labels": {profile.slug: profile.title},
        "preferred_skills": list(profile.preferred_skills),
        "skill_profile": profile,
        "file_contents": [{"name": profile.path, "content": profile.markdown(locale)}]
        if locale
        else None,
    }


def template_extension(
    template_name: str | None, published_expert_id: str | None
) -> SkillReference | None:
    """Existing published workspaces must never inherit a system template's extension."""
    profile = PROFILES.get(template_name or "")
    return profile.extension if profile and not published_expert_id else None
