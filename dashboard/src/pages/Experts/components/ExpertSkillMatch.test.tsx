import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MarketExpert } from "../../../api/modules/expertMarket";
import { ExpertSkillMatch } from "./ExpertSkillMatch";
import { matchesTemplate } from "./marketFeatured";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { defaultValue?: string }) =>
      options?.defaultValue ?? key,
  }),
}));

const card: MarketExpert = {
  id: "agency-demo",
  slug: "agency-demo",
  label: { zh: "示例" },
  description: { en: "A template" },
  skill_slugs: ["agency-demo", "task-demo"],
  skill_labels: { "task-demo": { zh: "试稿校对", en: "Proofing" } },
  skill_profile: {
    slug: "task-demo",
    title: { zh: "试稿校对" },
    task: { zh: "根据样稿核对字数", en: "Check the word count" },
    preferred_skills: ["llm-wiki"],
    optional_skills: ["office-documents"],
    tools: ["generate_image"],
    connectors: { "tencent-docs": { zh: "腾讯文档", en: "Tencent Docs" } },
    extension: {
      name: "doc-coauthoring",
      url: "https://github.com/anthropics/skills/tree/main/skills/doc-coauthoring",
    },
  },
};

describe("expert skill profiles", () => {
  it("separates installed skills, optional built-ins, access and download sources", () => {
    render(<ExpertSkillMatch expert={card} lang="zh" />);
    expect(screen.getByText("试稿校对")).toBeInTheDocument();
    expect(screen.getByText("根据样稿核对字数")).toBeInTheDocument();
    expect(screen.getByText("office-documents")).toBeInTheDocument();
    expect(screen.getByText(/腾讯文档/)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: /doc-coauthoring/ });
    expect(link).toHaveAttribute("href", card.skill_profile?.extension?.url);
    expect(
      screen.getByText("experts.skillMatch.downloadHint"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });
  it("searches the job outcome, connector and optional skills", () => {
    for (const q of [
      "字数",
      "WORD COUNT",
      "generate_image",
      "doc-coauthoring",
      "腾讯文档",
      "office-documents",
    ])
      expect(matchesTemplate(card, q)).toBe(true);
    expect(matchesTemplate(card, "unrelated")).toBe(false);
  });
  it("only shows the organization mirror when configured", () => {
    const extension = {
      name: "doc-coauthoring",
      url: "https://skillhub.cn/skills/vendor/docs",
      fallback_url: "https://github.com/anthropics/skills",
      mirrored: true,
    };
    render(
      <ExpertSkillMatch
        expert={{
          ...card,
          skill_profile: { ...card.skill_profile!, extension },
        }}
        lang="zh"
      />,
    );
    expect(screen.getByText(/experts.skillMatch.mirror/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
  it("preserves unknown market packages without a first-party profile", () => {
    render(
      <ExpertSkillMatch
        expert={{ ...card, skill_profile: null, skill_slugs: ["original"] }}
        lang="en"
      />,
    );
    expect(screen.getByText("original")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
