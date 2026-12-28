"""Catalog-wide checks for role skills, optional built-ins and source references."""

from __future__ import annotations

import json
from importlib import resources
from pathlib import Path
from urllib.parse import urlsplit

from octop.infra.agents.builtin_skills import effective_skills_disabled
from octop.infra.agents.experts.agency import agency_templates
from octop.infra.agents.experts.catalog import ExpertCatalog, default_library_root
from octop.infra.agents.experts.skill_profiles import PROFILES, market_skill_fields, package_profile
from octop.infra.agents.settings.tool_catalog import BUILTIN_TOOL_CATALOG
from octop.infra.utils.frontmatter import parse_frontmatter


def test_every_catalog_expert_has_a_specific_bilingual_skill(repo_root: Path) -> None:
    groups = json.loads(
        (
            repo_root / "packages/dashboard/src/pages/Experts/components/catExpressions.json"
        ).read_text(encoding="utf-8")
    )
    assert set(PROFILES) == {slug for group in groups.values() for slug in group}
    assert len({p.slug for p in PROFILES.values()}) == len(PROFILES) == 382
    catalog = ExpertCatalog(default_library_root(), templates=agency_templates())
    catalog.refresh()
    tools = {entry.name for entry in BUILTIN_TOOL_CATALOG}
    for lang in ("zh", "en"):
        harness = resources.files("octop_harness").joinpath("builtin", "skills", lang)
        available = {
            path.name for path in harness.iterdir() if path.joinpath("SKILL.md").is_file()
        } | {"office-documents", "skill-manager"}
        names = json.loads(
            (repo_root / f"packages/dashboard/src/locales/{lang}.json").read_text(encoding="utf-8")
        )["experts"]["skillNames"]
        assert len({p.title[lang] for p in PROFILES.values()}) == len(PROFILES)
        assert len({p.task[lang] for p in PROFILES.values()}) == len(PROFILES)
        for key, profile in PROFILES.items():
            extras = profile.preferred_skills + profile.optional_skills
            assert (
                len(set(extras)) == len(extras)
                and set(extras) <= available
                and set(extras) <= names.keys()
            ), key
            assert set(profile.tools) <= tools | {"xhs-ops"}
            disabled = effective_skills_disabled({"skills_disabled": list(profile.disabled())})
            assert not set(profile.preferred_skills) & disabled
            assert set(profile.optional_skills) <= disabled
            assert "office-documents" in disabled and "imessage" in disabled
            app = catalog.get(key)
            if app:
                assert app.summary.skill_profile is profile
                files = catalog.read_file_contents(key, paths=[profile.path], locale=lang)
                assert len(files) == 1
                markdown = files[0]["content"]
            else:
                assert package_profile(key, ()) is profile
                markdown = profile.markdown(lang)
            meta, body = parse_frontmatter(markdown)
            assert meta["name"] == profile.slug and len(profile.slug) <= 64
            assert profile.task[lang] in body and profile.title[lang] in meta["description"]
            assert all(f"`{slug}`" in body for slug in extras)
            if profile.extension:
                url = urlsplit(profile.extension.url)
                assert url.scheme == "https" and url.hostname in {"github.com", "skillhub.cn"}
                if url.hostname == "github.com":
                    assert len(url.path.split("/blob/")[1].split("/")[0]) == 40
                else:
                    assert profile.extension.version
                    if profile.extension.fallback_url:
                        upstream = urlsplit(profile.extension.fallback_url)
                        assert upstream.hostname == "github.com"
                        assert len(upstream.path.split("/blob/")[1].split("/")[0]) == 40
                        assert url.path.split("/")[-1].endswith(profile.extension.name)
                    else:
                        assert url.path.endswith("/" + profile.extension.name)
                assert profile.extension.url not in markdown


def test_roles_sharing_a_discipline_do_not_inherit_a_generic_assignment() -> None:
    image = PROFILES["agency-design-image-prompt-engineer"]
    video = PROFILES["agency-design-video-prompt-engineer"]
    assert "generate_image" in image.tools and "generate_video" not in image.tools
    assert "generate_video" in video.tools and "时间轴" in video.title["zh"]
    assert PROFILES["agency-marketing-xiaohongshu-operator"].tools == ("xhs-ops",)
    invoice = PROFILES["agency-finance-invoice-manager"]
    assert invoice.preferred_skills == ("ocr-and-documents", "jupyter-live-kernel")
    assert "office-documents" in invoice.optional_skills and "nano-pdf" in invoice.optional_skills
    assert (
        invoice.optional_skills != PROFILES["agency-finance-financial-forecaster"].optional_skills
    )


def test_package_collisions_and_unmapped_templates_are_not_replaced() -> None:
    profile = PROFILES["karpathy-knowledge-base"]
    assert "llm-wiki" not in profile.disabled(("llm-wiki",))
    assert package_profile("karpathy-knowledge-base", (profile.slug,)) is None
    assert package_profile("unknown", ()) is None
    assert package_profile("default", ()) is None


def test_cluster_package_inventory_correction_is_version_specific() -> None:
    item = {
        "slug": "cvm-cluster-doctor",
        "skill_slugs": ["cvm-ai-doctor", "tencentcloud-infra"],
        "skill_count": 2,
    }
    assert market_skill_fields(item)["skill_count"] == 3
    # Importing just a skill package must never advertise expert-only content.
    assert market_skill_fields(item, skillset=True) == {
        "skill_slugs": item["skill_slugs"],
        "skill_count": 2,
    }
    archived = market_skill_fields(
        {**item, "sha256": "94eae8a22324c7a35360f0ba05b6550574e47a44374e6146fb692f872d8fa24d"}
    )
    assert archived["skill_slugs"] == ["tencentcloud-infra", "task-cvm-cluster-doctor"]
    assert archived["skill_count"] == 2
