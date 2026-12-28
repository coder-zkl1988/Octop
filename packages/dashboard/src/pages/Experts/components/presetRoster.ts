import type { OctopAgent } from "../../../context/AgentContext";
import {
  expertMarketApi,
  type MarketExpert,
} from "../../../api/modules/expertMarket";
import { teamsApi } from "../../../api/modules/teams";
import { pickLocale } from "../../../utils/localizedText";
import presets from "./teamPresets.json";
import { teamAutoMemberIds } from "./teamPresetMembers";

export type PresetKey = keyof typeof presets;
export const presetKeys = Object.keys(presets) as PresetKey[];

export function presetRoster(
  key: PresetKey,
  agents: OctopAgent[],
  templates: MarketExpert[],
  lang: "zh" | "en",
) {
  const teamOnly = teamAutoMemberIds(agents);
  return presets[key].map((id) => {
    const owned = agents.filter(
      (a) =>
        !a.bridge &&
        (a.kind === "expert" || !a.kind) &&
        a.is_owner === true &&
        (a.template_name || a.config?.expert_id) === id,
    );
    const existing = owned.find((a) => a.state === "running") ?? owned[0];
    const template = templates.find((item) => item.id === id);
    return {
      id,
      existing,
      teamOnly: !!existing && teamOnly.has(existing.agent_id),
      template,
      name: existing?.name || pickLocale(template?.label, lang) || id,
      avatar:
        existing?.icon_url ||
        template?.icon_url ||
        `/experts/avatars/${id}.webp`,
    };
  });
}

export type PresetRoster = ReturnType<typeof presetRoster>;

/** Resolve one member at a time. A partial install leaves usable independent
 * experts, which the next attempt can reuse without replacing their files. */
export async function createPresetTeam(
  key: PresetKey,
  name: string,
  description: string,
  roster: PresetRoster,
  onPreparing: (index: number) => void,
  installExtensions = true,
  onMissing?: (member: string, skills: string[]) => void,
) {
  // Fail before the first write if a catalog is still missing. Never guess
  // that an unknown local id is a downloadable package.
  if (roster.some((member) => !member.existing && !member.template)) {
    throw new Error("Missing team template");
  }
  const member_ids: string[] = [];
  const autoMemberIds: string[] = [];
  for (const [i, member] of roster.entries()) {
    onPreparing(i);
    if (member.existing) {
      member_ids.push(member.existing.agent_id);
      // A second team can outlive the one that first installed this expert.
      if (member.teamOnly) autoMemberIds.push(member.existing.agent_id);
    } else {
      const created = member.template?.bundled
        ? await expertMarketApi.ensureBundled(member.id, installExtensions)
        : await expertMarketApi.install(member.template!.slug, {
            install_extension: installExtensions,
          });
      if (created.extension_errors?.length)
        onMissing?.(member.name, created.extension_errors);
      member_ids.push(created.agent_id);
      if (!("reused" in created && created.reused))
        autoMemberIds.push(created.agent_id);
    }
  }
  return teamsApi.create({
    name,
    description,
    welcome_message: description,
    icon_url: `/experts/avatars/team-${key}.webp`,
    member_ids,
    visibility: "owner",
    config: { team_preset: key, team_auto_member_ids: autoMemberIds },
  });
}
