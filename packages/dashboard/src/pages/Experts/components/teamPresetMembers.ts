import type { OctopAgent } from "../../../context/AgentContext";
import presets from "./teamPresets.json";

// Older presets installed their whole roster sequentially, then created the
// host. Only recognize a complete, closely timed batch in exact preset order.
function legacyBatch(
  team: OctopAgent,
  members: string[],
  byId: Map<string, OctopAgent>,
): boolean {
  const preset = team.config?.team_preset;
  const created = team.created_at;
  if (typeof preset !== "string" || !created) return false;
  const templates = presets[preset as keyof typeof presets];
  if (!Array.isArray(templates) || templates.length !== members.length)
    return false;
  return members.every((id, i) => {
    const member = byId.get(id);
    return (
      member?.template_name === templates[i] &&
      member.id === team.id - members.length + i &&
      member.created_at != null &&
      member.created_at <= created &&
      created - member.created_at <= 10
    );
  });
}

/** Membership alone does not make an independently installed expert team-only. */
export function teamAutoMemberIds(agents: readonly OctopAgent[]): Set<string> {
  const byId = new Map(
    agents
      .filter((agent) => agent.is_owner && !agent.bridge)
      .map((agent) => [agent.agent_id, agent]),
  );
  const ids = new Set<string>();
  for (const team of byId.values()) {
    if (team.kind !== "team" || !team.config?.team_preset) continue;
    const members = team.member_ids ?? [];
    const recorded = team.config.team_auto_member_ids;
    // An explicit empty list means all members were reused.
    const automatic = Array.isArray(recorded)
      ? recorded
      : recorded === undefined && legacyBatch(team, members, byId)
        ? members
        : [];
    for (const id of members) {
      const member = byId.get(id);
      if (
        member &&
        (!member.kind || member.kind === "expert") &&
        automatic.includes(id)
      ) {
        ids.add(id);
      }
    }
  }
  return ids;
}
