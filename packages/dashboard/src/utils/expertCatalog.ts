import type { MarketExpert } from "../api/modules/expertMarket";

export function normalizeExpertText(text?: string) {
  return (
    text
      ?.normalize("NFKC")
      .toLowerCase()
      .replace(/[\s·-]+/g, "") || ""
  );
}

/** Keep one install route per template. A local copy remains usable offline. */
export function mergeTemplates(
  bundled: MarketExpert[],
  portal: MarketExpert[],
): MarketExpert[] {
  const ids = new Map<string, MarketExpert>();
  const names = new Set<string>();
  const slugs = new Map<string, MarketExpert>();
  for (const item of [...bundled, ...portal]) {
    const existing = ids.get(item.id) ?? slugs.get(item.slug);
    if (existing) {
      if (item.featured) existing.featured = true;
      continue;
    }
    const labels = [
      normalizeExpertText(item.label.zh),
      normalizeExpertText(item.label.en),
    ].filter(Boolean);
    if (labels.some((name) => names.has(name))) continue;
    const row = { ...item };
    ids.set(item.id, row);
    slugs.set(item.slug, row);
    labels.forEach((name) => names.add(name));
  }
  return Array.from(ids.values());
}
