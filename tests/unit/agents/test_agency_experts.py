"""Cross-check the reviewed roster, generated skill files and portrait inventory."""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest

from octop.infra.agents.experts import avatar
from octop.infra.agents.experts.agency import agency_templates
from octop.infra.agents.experts.catalog import (
    WORKSPACE_MANIFEST_PATH,
    ExpertCatalog,
    build_create_spec_from_expert,
    default_library_root,
    preview_file_paths,
)
from octop.infra.agents.subagents.catalog import SubagentCatalog, default_package_root
from octop.infra.utils.frontmatter import parse_frontmatter


@pytest.fixture(scope="module")
def catalog() -> ExpertCatalog:
    subagents = SubagentCatalog(default_package_root())
    subagents.refresh()
    result = ExpertCatalog(default_library_root(), templates=agency_templates(subagents))
    result.refresh()
    return result


def test_bundled_roster_survives_market_refresh(catalog: ExpertCatalog) -> None:
    catalog.refresh()
    cards = [s for s in catalog.list_summaries() if s.id.startswith("agency-")]
    assert len(cards) == 302
    assert len({s.label_zh for s in cards}) == len({s.label_en for s in cards}) == len(cards)
    assert all(catalog.is_bundled(card.id) for card in cards)
    assert {s.id for s in cards}.isdisjoint(
        {
            "agency-marketing-xiaohongshu-specialist",
            "agency-agents-orchestrator",
            "agency-security-penetration-tester",
            "agency-gaokao-college-advisor",
            "agency-prompt-engineer",
        }
    )
    assert catalog.get("agency-specialized-chief-of-staff")
    assert catalog.get("agency-engineering-desktop-app-engineer")
    assert catalog.get("agency-unity-architect")


def test_all_role_files_and_skill_references(catalog: ExpertCatalog) -> None:
    for card in catalog.list_summaries():
        if not card.id.startswith("agency-"):
            continue
        expert = catalog.get(card.id)
        assert expert and expert.render_files
        assert card.description_en and card.description_zh
        assert len(card.skill_slugs) == 2
        assert not set(card.preferred_skills).intersection(expert.disabled_skills)
        for language in ("zh", "en"):
            files = expert.render_files(language)
            assert set(files) == {*preview_file_paths(expert), WORKSPACE_MANIFEST_PATH}
            assert json.loads(files[WORKSPACE_MANIFEST_PATH])["id"] == card.id
            for slug in card.skill_slugs:
                metadata, body = parse_frontmatter(files[f"skills/{slug}/SKILL.md"])
                assert metadata["name"] == slug
                assert metadata["metadata"]["octop"]["label"] == card.skill_labels[slug]
                assert metadata["description"] and body.strip()
                assert slug in files["SOUL.md"]
            assert "MIT License" in files[f"skills/{card.id}/SKILL.md"]


def test_defaults_are_role_specific_and_do_not_override_user_choices(
    catalog: ExpertCatalog,
) -> None:
    specialist = catalog.get("agency-engineering-frontend-developer")
    assert specialist
    kwargs = {"expert_id": specialist.summary.id, "expert": specialist, "user_id": 1}
    spec = build_create_spec_from_expert(**kwargs)
    assert "systematic-debugging" not in spec.config["skills_disabled"]
    assert "imessage" in spec.config["skills_disabled"]
    assert "docker-management" in spec.config["skills_disabled"]
    override = build_create_spec_from_expert(**kwargs, config_extra={"skills_disabled": ["plan"]})
    assert override.config["skills_disabled"] == ["plan"]
    normal = catalog.get("default")
    assert normal
    custom = build_create_spec_from_expert(expert_id="default", expert=normal, user_id=1)
    assert "skills_disabled" not in custom.config


def test_gallery_is_complete(catalog: ExpertCatalog, repo_root: Path) -> None:
    dashboard = repo_root / "packages/dashboard"
    images = dashboard / "public/experts/avatars"
    team_file = dashboard / "src/pages/Experts/components/teamPresets.json"
    teams = json.loads(team_file.read_text(encoding="utf-8"))
    assert len(teams) == 16
    cards = {s.id for s in catalog.list_summaries()} | set(avatar._STOCK_PORTRAITS)
    assert "default" in cards
    groups = json.loads(team_file.with_name("catExpressions.json").read_text(encoding="utf-8"))
    selectable = [slug for values in groups.values() for slug in values]
    assert len(groups) == 11
    assert len(selectable) == len(set(selectable))
    assert set(selectable) == cards - {"default"}
    for members in teams.values():
        assert len(members) == len(set(members)) >= 2
        assert set(members) <= cards - {"default"}
    expected = cards | {f"team-{key}" for key in teams} | {"team-default"}
    assert len(expected) == 400
    portraits = [(images / f"{slug}.webp").read_bytes() for slug in expected]
    assert all(raw[:4] == b"RIFF" and raw[8:12] == b"WEBP" for raw in portraits)
    assert len(set(portraits)) == len(expected)


def test_only_exact_stock_images_are_replaced(monkeypatch: pytest.MonkeyPatch) -> None:
    old = b"original market thumbnail"
    custom = b"my photo"
    monkeypatch.setitem(avatar._STOCK_PORTRAITS, "ops-engineer", [hashlib.sha256(old).hexdigest()])
    data, media = avatar.display_avatar_bytes("ops-engineer", old, "image/png")
    assert media == "image/webp" and data[8:12] == b"WEBP"
    assert avatar.display_avatar_bytes("ops-engineer", custom, "image/png") == (custom, "image/png")
    assert avatar.display_avatar_bytes("unknown", old, "image/png") == (old, "image/png")


def test_rednote_template_and_plugin_are_consistent(
    repo_root: Path, catalog: ExpertCatalog
) -> None:
    from octop.infra.agents.teams import rednote

    roster = repo_root / "packages/dashboard/src/pages/Experts/components/teamPresets.json"
    keys = json.loads(roster.read_text(encoding="utf-8"))["rednote"]
    assert keys == list(rednote.ROLES)
    for language in ("zh", "en"):
        labels = json.loads(
            (repo_root / f"packages/dashboard/src/locales/{language}.json").read_text(
                encoding="utf-8"
            )
        )
        assert set(labels["experts"]["teams"]["presets"]["rednote"]["duties"]) == set(keys)
        for role in rednote.ROLES.values():
            assert rednote.welcome_card(role)["prompt"][language]
    plugin = repo_root / "src/octop/infra/agents/plugins/bundled/xhs-ops"
    ui = json.loads((plugin / "ui/manifest.json").read_text(encoding="utf-8"))
    names = {name for renderer in ui["renderers"] for name in renderer["tools"]}
    assert "xhs_operations_brief" in names
    lead = catalog.get(keys[0])
    assert lead and lead.render_files
    for language in ("zh", "en"):
        workflow = lead.render_files(language)["skills/xhs-operations/SKILL.md"]
        assert all(name in workflow for name in names)


def test_rednote_assignment_is_room_scoped_even_for_renamed_members() -> None:
    from types import SimpleNamespace

    from octop.infra.agents.teams import host_system_prompt, rednote

    lead = SimpleNamespace(
        template_name="agency-marketing-xiaohongshu-operator", agent_id="renamed"
    )
    host = SimpleNamespace(
        kind="team", system_prompt="My rules", config_json='{"team_preset":"rednote"}'
    )
    prompt = host_system_prompt(host, None, members=[lead])
    assert "renamed" in prompt and "My rules" in prompt
    assert "xhs_operations_brief" in rednote.assignment(lead, "zh")
    assert "不要调用 xhs_*" in rednote.assignment(SimpleNamespace(template_name=None), "zh")
    host.config_json = '{"team_preset":"product"}'
    assert "renamed" not in host_system_prompt(host, None, members=[lead])


def test_cached_portal_avatar_is_available_during_default_user_bootstrap(tmp_path: Path) -> None:
    cache = tmp_path / "market"
    slug = "business-data-analysis"
    (cache / slug).mkdir(parents=True)
    (cache / slug / "manifest.json").write_text(
        json.dumps({"id": slug, "icon_url": "avatar.png"}), encoding="utf-8"
    )
    catalog = ExpertCatalog(tmp_path / "bundled", extra_roots=[cache])
    catalog.refresh()
    expert = catalog.get(slug)
    assert expert and expert.summary.icon_url == f"/experts/avatars/{slug}.webp"
    assert not catalog.is_bundled(slug)
