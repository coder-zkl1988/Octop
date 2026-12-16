import type { MarketExpert } from "../../../api/modules/expertMarket";
import { normalizeExpertText } from "../../../utils/expertCatalog";
import aliases from "./expertAliases.json";

const templateAliases: Record<string, string[]> = aliases;

export function matchesTemplate(item: MarketExpert, query: string) {
  const needle = normalizeExpertText(query);
  if (!needle) return true;
  return [
    item.label.zh,
    item.label.en,
    item.slug,
    item.description.zh,
    item.description.en,
    item.scene,
    item.sub_scene,
    ...(templateAliases[item.id] ?? []),
    item.skill_profile?.task.zh,
    item.skill_profile?.task.en,
    item.skill_profile?.extension?.name,
    ...(item.skill_profile?.optional_skills ?? []),
    ...(item.skill_profile?.tools ?? []),
    ...Object.values(item.skill_profile?.connectors ?? {}).flatMap((label) => [
      label.zh,
      label.en,
    ]),
    ...(item.skill_slugs ?? []),
    ...(item.preferred_skills ?? []),
    ...Object.values(item.skill_labels ?? {}).flatMap((label) => [
      label.zh,
      label.en,
    ]),
  ].some((text) => normalizeExpertText(text).includes(needle));
}

/** Featured selections from the bundled and online catalogs. */
export const MARKET_SCENE_FEATURED = "__featured__";

export function visibleMarketExperts<
  T extends { scene?: string; featured?: boolean },
>(items: readonly T[], activeScene: string, searching: boolean): T[] {
  if (searching || !activeScene) return [...items];
  if (activeScene === MARKET_SCENE_FEATURED) {
    return items.filter((item) => item.featured === true);
  }
  const scene = activeScene.toLowerCase();
  return items.filter((item) => (item.scene || "").toLowerCase() === scene);
}
