"""Reviewed subagent definitions made available as independent expert templates."""

from __future__ import annotations

import json
from functools import partial
from pathlib import Path
from typing import Any

from octop.infra.agents.experts.catalog import (
    WORKSPACE_MANIFEST_PATH,
    Expert,
    ExpertQuickPrompt,
    ExpertSummary,
    welcome_payload_from_expert,
)
from octop.infra.agents.experts.skill_profiles import PROFILES, skill_markdown
from octop.infra.agents.subagents.catalog import (
    SubagentCatalog,
    SubagentDefinition,
    default_package_root,
)
from octop.infra.utils.frontmatter import parse_frontmatter

_ROOT = Path(__file__).parent
_ROLES = json.loads((_ROOT / "roles.json").read_text(encoding="utf-8"))
_WORKFLOWS = json.loads((_ROOT / "workflows.json").read_text(encoding="utf-8"))
_TEXT = json.loads((_ROOT / "instructions.json").read_text(encoding="utf-8"))
_LICENSE = (_ROOT.parents[1] / "subagents/library/LICENSE.agency-agents-zh").read_text(
    encoding="utf-8"
)


def _render(
    definition: SubagentDefinition,
    summary: ExpertSummary,
    locale: str,
) -> dict[str, str]:
    """Build on demand so listing cards never parses or copies hundreds of guides."""
    lang = "zh" if locale == "zh" else "en"
    words = _TEXT[lang]
    practice, workflow = summary.skill_slugs
    method = _WORKFLOWS[_ROLES[definition.summary.slug]["workflow"]]
    role = summary.label_zh if lang == "zh" else summary.label_en
    description = summary.description_zh if lang == "zh" else summary.description_en
    soul = words["soul"].format(
        role=role,
        description=description,
        practice=practice,
        workflow=workflow,
        preferred=", ".join(summary.preferred_skills),
    )
    custom = _ROLES[definition.summary.slug].get("practice")
    if custom:
        guide = f"# {role}\n\n{description}\n\n{custom[lang]}\n\n{words['scope']}"
    else:
        # The Chinese project has original roles without an English counterpart.
        text = definition.content_for(lang) or definition.content_for("zh")
        _, guide = parse_frontmatter(text)
        if not definition.content_for(lang):
            guide = f"# {role}\n\n{description}\n\n{guide}"
    guide += f"\n\n<!--\n{_LICENSE.strip()}\n-->\n"
    checks = "\n\n".join(f"{n}. {step[lang]}" for n, step in enumerate(method["checks"], start=1))
    profile = PROFILES[summary.id]
    manifest = {
        "id": summary.id,
        "label": {"zh": summary.label_zh, "en": summary.label_en},
        "description": {"zh": summary.description_zh, "en": summary.description_en},
        "icon_url": summary.icon_url,
        "scene": summary.scene,
        "prompt_files": ["SOUL.md"],
        **welcome_payload_from_expert(Expert(summary=summary, quick_prompts=summary.quick_prompts)),
    }
    return {
        "SOUL.md": soul,
        f"skills/{practice}/SKILL.md": skill_markdown(
            practice, summary.skill_labels[practice], description, guide
        ),
        profile.path: profile.markdown(lang, checks=checks),
        WORKSPACE_MANIFEST_PATH: json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
    }


def _template(definition: SubagentDefinition, settings: dict[str, Any]) -> Expert:
    expert_id = f"agency-{definition.summary.slug}"
    profile = PROFILES[expert_id]
    workflow = profile.slug
    names = {lang: settings.get(f"name_{lang}") or definition.name_for(lang) for lang in _TEXT}
    descriptions = {
        lang: settings.get(f"description_{lang}") or definition.description_for(lang)
        for lang in _TEXT
    }
    titles = profile.title
    example = settings.get("example") or _WORKFLOWS[settings["workflow"]]["example"]
    welcome = {
        lang: words["welcome"].format(role=names[lang], method=titles[lang])
        for lang, words in _TEXT.items()
    }
    practice = {lang: words["practice"].format(role=names[lang]) for lang, words in _TEXT.items()}
    prompt = ExpertQuickPrompt(
        title_zh=titles["zh"],
        title_en=titles["en"],
        description_zh=example["zh"],
        description_en=example["en"],
        prompt_zh=example["zh"],
        prompt_en=example["en"],
    )
    summary = ExpertSummary(
        id=expert_id,
        label_zh=names["zh"],
        label_en=names["en"],
        description_zh=descriptions["zh"],
        description_en=descriptions["en"],
        welcome_message_zh=welcome["zh"],
        welcome_message_en=welcome["en"],
        icon_url=f"/experts/avatars/{expert_id}.webp",
        scene=settings["scene"],
        skill_slugs=(expert_id, workflow),
        skill_labels={expert_id: practice, workflow: titles},
        preferred_skills=profile.preferred_skills,
        skill_profile=profile,
        featured=settings.get("featured", False),
        quick_prompts=(prompt,),
    )
    return Expert(
        summary=summary,
        prompt_files=["SOUL.md"],
        files=["SOUL.md", *(f"skills/{slug}/SKILL.md" for slug in summary.skill_slugs)],
        quick_prompts=summary.quick_prompts,
        render_files=partial(_render, definition, summary),
        disabled_skills=profile.disabled(),
    )


def agency_templates(catalog: SubagentCatalog | None = None) -> tuple[Expert, ...]:
    """Only explicitly reviewed roles are promoted. Never auto-import new files."""
    if catalog is None:
        catalog = SubagentCatalog(default_package_root())
        catalog.refresh()
    return tuple(
        _template(definition, settings)
        for slug, settings in _ROLES.items()
        if (definition := catalog.get(slug)) is not None
    )
