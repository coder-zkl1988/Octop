import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  expertMarketApi,
  type MarketExpert,
} from "../../../api/modules/expertMarket";
import { teamsApi } from "../../../api/modules/teams";
import type { OctopAgent } from "../../../context/AgentContext";
import { createPresetTeam, presetKeys, presetRoster } from "./presetRoster";
import { teamAutoMemberIds } from "./teamPresetMembers";
import presets from "./teamPresets.json";
import { mergeTemplates } from "../../../utils/expertCatalog";
import { matchesTemplate } from "./marketFeatured";
import {
  expertSticker,
  stickerSrc,
} from "../../../components/AvatarPicker/presets/stickers";
import { splitExpertAvatarUrl } from "../../../components/AvatarPicker/url";

vi.mock("../../../api/modules/expertMarket", () => ({
  expertMarketApi: { ensureBundled: vi.fn(), install: vi.fn() },
}));
vi.mock("../../../api/modules/teams", () => ({
  teamsApi: { create: vi.fn() },
}));

function item(id: string, bundled = true): MarketExpert {
  return {
    id,
    slug: id,
    bundled,
    label: { zh: id },
    description: { zh: "" },
    skill_slugs: [],
  };
}
function member(id: string, options: Partial<OctopAgent> = {}): OctopAgent {
  return {
    agent_id: id,
    name: id,
    template_name: presets.rednote[0],
    kind: "expert",
    is_owner: true,
    state: "running",
    ...options,
  } as OctopAgent;
}

describe("Expert template catalog", () => {
  it("merges equivalent templates and keeps the offline installer and featured flag", () => {
    const local = item("ops-engineer");
    const same = { ...item("other", false), label: { zh: "Ops · Engineer" } };
    const original = { ...item("ops-engineer", false), featured: true };
    const merged = mergeTemplates(
      [local],
      [
        original,
        same,
        { ...original, id: "other-id" },
        item("distinct", false),
      ],
    );
    expect(merged.map((r) => r.id)).toEqual(["ops-engineer", "distinct"]);
    expect(merged[0]).toMatchObject({ bundled: true, featured: true });
    expect(local.featured).toBeUndefined();
  });
  it("can find consolidated roles and bilingual skill titles without duplicate cards", () => {
    const rednote = item(presets.rednote[0]);
    rednote.skill_labels = {
      abc: { en: "Editorial review", zh: "选题与发布前校对" },
    };
    for (const q of [
      "小红书专家",
      "小红薯",
      "redNOTE",
      "发布前",
      "EDITORIAL-review",
    ]) {
      expect(matchesTemplate(rednote, q)).toBe(true);
    }
    expect(matchesTemplate(rednote, "工程师")).toBe(false);
  });
  it("keeps uploads and external URLs and assigns local art to old and new presets", () => {
    expect(expertSticker("/api/agents/a/avatar", "user")).toBeNull();
    expect(
      expertSticker("https://example.org/photo.jpg", "palette"),
    ).toBeNull();
    expect(
      stickerSrc(expertSticker("/experts/avatars/scene-tech.svg", null)!),
    ).toBe("/experts/avatars/engineering.webp");
    const url = "/experts/avatars/agency-product-manager.webp";
    expect(splitExpertAvatarUrl(url)).toEqual({
      presetId: "agency-product-manager",
      imageUrl: null,
    });
    expect(stickerSrc(expertSticker(url, null)!)).toBe(url);
  });
});

describe("Recommended teams", () => {
  beforeEach(() => vi.resetAllMocks());
  it("uses consistent unique rosters", () => {
    expect(presetKeys).toHaveLength(16);
    for (const key of presetKeys) {
      expect(new Set(presets[key]).size).toBe(presets[key].length);
      expect(presets[key].length).toBeGreaterThanOrEqual(2);
    }
  });
  it("only reuses owned local experts and prefers running members", () => {
    const eligible = member("eligible");
    const roster = presetRoster(
      "rednote",
      [
        member("remote", { bridge: true }),
        member("someone", { is_owner: false, is_shared: true }),
        member("host", { kind: "team" }),
        member("managed", { kind: "managed" }),
        member("stopped", { state: "stopped" }),
        eligible,
      ],
      [],
      "zh",
    );
    expect(roster[0].existing).toBe(eligible);
    expect(roster[1].existing).toBeUndefined();
  });
  it("does not write to the server when a role is unavailable", async () => {
    const roster = presetRoster(
      "software",
      [],
      [item(presets.software[0])],
      "en",
    );
    await expect(
      createPresetTeam("software", "dev", "team", roster, vi.fn()),
    ).rejects.toThrow();
    expect(expertMarketApi.ensureBundled).not.toHaveBeenCalled();
    expect(expertMarketApi.install).not.toHaveBeenCalled();
    expect(teamsApi.create).not.toHaveBeenCalled();
  });
  it("creates a private team with a mix of portal, reused and bundled members", async () => {
    const ids = presets.insights;
    const local = member("existing", { template_name: ids[1] });
    const roster = presetRoster(
      "insights",
      [local],
      ids.map((id, i) => item(id, i !== 0)),
      "zh",
    );
    vi.mocked(expertMarketApi.install).mockResolvedValue({
      agent_id: "portal",
    } as Awaited<ReturnType<typeof expertMarketApi.install>>);
    vi.mocked(expertMarketApi.ensureBundled).mockImplementation(async (id) => ({
      agent_id: id,
      name: id,
      state: "running",
    }));
    await createPresetTeam("insights", "Analysis", "Report", roster, vi.fn());
    expect(expertMarketApi.ensureBundled).toHaveBeenCalledTimes(2);
    expect(expertMarketApi.install).toHaveBeenCalledWith(ids[0], {
      install_extension: true,
    });
    expect(teamsApi.create).toHaveBeenCalledWith(
      expect.objectContaining({
        member_ids: ["portal", "existing", ids[2], ids[3]],
        visibility: "owner",
        config: {
          team_preset: "insights",
          team_auto_member_ids: ["portal", ids[2], ids[3]],
        },
        icon_url: "/experts/avatars/team-insights.webp",
      }),
    );
  });
  it("keeps pre-existing experts visible even when the server detects reuse", async () => {
    const id = presets.insights[0];
    const roster = presetRoster("insights", [], [item(id)], "zh").slice(0, 1);
    vi.mocked(expertMarketApi.ensureBundled).mockResolvedValueOnce({
      agent_id: "already-there",
      name: "existing",
      state: "running",
      reused: true,
    });
    await createPresetTeam("insights", "Analysis", "Report", roster, vi.fn());
    expect(teamsApi.create).toHaveBeenCalledWith(
      expect.objectContaining({
        member_ids: ["already-there"],
        config: { team_preset: "insights", team_auto_member_ids: [] },
      }),
    );
  });
  it("carries team-only origin across presets when the first team is removed", async () => {
    const shared = member("visuals", { template_name: presets.insights[2] });
    const host = member("rednote-team", {
      kind: "team",
      member_ids: ["visuals"],
      config: { team_preset: "rednote", team_auto_member_ids: ["visuals"] },
    });
    const roster = presetRoster("insights", [shared, host], [], "zh").filter(
      (m) => m.existing,
    );
    await createPresetTeam("insights", "Insights", "Report", roster, vi.fn());
    const body = vi.mocked(teamsApi.create).mock.calls[0][0];
    const second = member("second", {
      kind: "team",
      member_ids: body.member_ids,
      config: body.config,
    });
    expect(teamAutoMemberIds([second, shared])).toEqual(new Set(["visuals"]));
    expect(
      teamAutoMemberIds([{ ...second, member_ids: [] }, shared]).size,
    ).toBe(0);
    expect(teamAutoMemberIds([shared]).size).toBe(0);
  });
  it("does not let remote, shared or non-preset hosts hide a local expert", () => {
    const expert = member("writer");
    const host = member("host", {
      kind: "team",
      member_ids: ["writer"],
      config: { team_preset: "rednote", team_auto_member_ids: ["writer"] },
    });
    for (const overrides of [
      { bridge: true },
      { is_owner: false },
      { config: {} },
      { member_ids: ["someone-else"] },
    ]) {
      expect(teamAutoMemberIds([expert, { ...host, ...overrides }]).size).toBe(
        0,
      );
    }
    expect(teamAutoMemberIds([{ ...expert, is_owner: false }, host]).size).toBe(
      0,
    );
  });
  it("recognizes an intact legacy preset batch, never just membership or consecutive ids", () => {
    const members = presets.rednote.map((template_name, i) =>
      member("child-" + i, {
        template_name,
        id: 7 + i,
        created_at: 100 + Math.floor(i / 2),
      }),
    );
    const ids = members.map((m) => m.agent_id);
    const host = member("team", {
      id: 7 + members.length,
      kind: "team",
      created_at: 102,
      member_ids: ids,
      config: { team_preset: "rednote" },
    });
    expect(teamAutoMemberIds([...members, host])).toEqual(new Set(ids));
    expect(
      teamAutoMemberIds([...members, { ...host, created_at: 300 }]).size,
    ).toBe(0);
    expect(teamAutoMemberIds([...members, { ...host, id: 99 }]).size).toBe(0);
    expect(
      teamAutoMemberIds([
        ...members,
        { ...host, member_ids: [...ids].reverse() },
      ]).size,
    ).toBe(0);
    expect(
      teamAutoMemberIds([
        ...members,
        { ...host, config: { ...host.config, team_auto_member_ids: [] } },
      ]).size,
    ).toBe(0);
  });
  it("passes the extension choice only for newly created members", async () => {
    const ids = presets.insights;
    const local = member("existing", { template_name: ids[1] });
    const roster = presetRoster(
      "insights",
      [local],
      ids.map((id, i) => item(id, i !== 0)),
      "zh",
    );
    vi.mocked(expertMarketApi.install).mockResolvedValue({
      agent_id: "portal",
    } as Awaited<ReturnType<typeof expertMarketApi.install>>);
    vi.mocked(expertMarketApi.ensureBundled).mockImplementation(async (id) => ({
      agent_id: id,
      name: id,
      state: "running",
    }));
    await createPresetTeam(
      "insights",
      "Analysis",
      "Report",
      roster,
      vi.fn(),
      false,
    );
    expect(expertMarketApi.ensureBundled).toHaveBeenCalledWith(ids[2], false);
    expect(expertMarketApi.ensureBundled).not.toHaveBeenCalledWith(
      ids[1],
      false,
    );
    expect(expertMarketApi.install).toHaveBeenCalledWith(ids[0], {
      install_extension: false,
    });
  });
  it("never creates a partial team when a member fails to install", async () => {
    const roster = presetRoster(
      "rednote",
      [],
      presets.rednote.map((id) => item(id)),
      "zh",
    );
    vi.mocked(expertMarketApi.ensureBundled).mockRejectedValueOnce(
      new Error("Offline"),
    );
    await expect(
      createPresetTeam("rednote", "Brand", "Campaign", roster, vi.fn()),
    ).rejects.toThrow("Offline");
    expect(teamsApi.create).not.toHaveBeenCalled();
  });
});
