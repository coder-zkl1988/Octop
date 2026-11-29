/**
 * Expert stickers from the Tabby design (小通、运维工程师 Ops、小办 …).
 *
 * The design draws every expert as a sticker under ``public/experts/stickers``.
 * Experts keep storing the bundled portrait URL (``/experts/avatars/{id}.svg``)
 * or a lucide ``icon_name``; this module maps both onto the closest sticker so
 * existing experts pick up the new look without a data migration.
 */

export const EXPERT_STICKERS = [
  "tong",
  "ops",
  "office",
  "reporter",
  "doctor",
  "annotator",
  "analyst",
  "team",
  "mail",
] as const;

export type ExpertSticker = (typeof EXPERT_STICKERS)[number];

export const DEFAULT_EXPERT_STICKER: ExpertSticker = "tong";

const PORTRAIT_STICKERS: Record<string, ExpertSticker> = {
  default: "tong",
  "scene-default": "tong",
  "general-assistant": "tong",
  "scene-design": "tong",
  "parenting-companion": "tong",
  "meituan-living-assistant": "tong",
  "superpowers-methodology": "tong",
  "scene-tech": "ops",
  "ai-coding-coach": "ops",
  "cvm-ai-doctor": "ops",
  "tencentcloud-api": "ops",
  "cvm-cluster-doctor": "doctor",
  "scene-healthcare": "doctor",
  "clinical-learning-subscription": "doctor",
  "ai-safety-guardian": "doctor",
  "scene-office": "office",
  "office-automation": "office",
  "scene-finance": "office",
  "business-operations": "office",
  "scene-marketing": "reporter",
  "news-trend": "reporter",
  "scene-media": "reporter",
  "scene-content-creation": "reporter",
  "wechat-ops": "mail",
  "scene-education": "annotator",
  "scene-hr": "annotator",
  "scene-legal": "annotator",
  "karpathy-knowledge-base": "annotator",
  "scene-data": "analyst",
  "scene-ecommerce": "analyst",
  "stock-assistant": "analyst",
  "multi-agent-orchestrator": "team",
};

/** Lucide ``icon_name`` values that stand for an expert, mapped to a sticker. */
const ICON_NAME_STICKERS: Record<string, ExpertSticker> = {
  sparkles: "tong",
  "message-square": "tong",
  user: "tong",
  baby: "tong",
  heart: "doctor",
  activity: "doctor",
  "shield-check": "doctor",
  cpu: "ops",
  server: "ops",
  terminal: "ops",
  wrench: "ops",
  network: "ops",
  "file-text": "office",
  "list-todo": "office",
  presentation: "office",
  "book-open": "annotator",
  "trending-up": "reporter",
  video: "reporter",
  "pen-tool": "reporter",
  palette: "reporter",
  "bar-chart-3": "analyst",
  "candlestick-chart": "analyst",
  "shopping-bag": "analyst",
  mail: "mail",
  users: "team",
};

export function stickerSrc(sticker: ExpertSticker): string {
  return `/experts/stickers/${sticker}.svg`;
}

const PORTRAIT_RE = /^\/experts\/avatars\/([^/?#]+)\.svg(?:[?#].*)?$/;

/** Sticker for a bundled portrait URL, or ``null`` for uploads / remote images. */
export function stickerForPortraitUrl(url: string): ExpertSticker | null {
  const match = url.trim().match(PORTRAIT_RE);
  if (!match) return null;
  const id = match[1];
  if (id.startsWith("team-")) return "team";
  return PORTRAIT_STICKERS[id] ?? DEFAULT_EXPERT_STICKER;
}

/** Sticker for an expert's lucide ``icon_name``; unknown names keep their icon. */
export function stickerForIconName(
  name: string | null | undefined,
): ExpertSticker | null {
  if (!name) return DEFAULT_EXPERT_STICKER;
  return ICON_NAME_STICKERS[name] ?? null;
}

/** Sticker an expert renders as, or ``null`` when it keeps an uploaded photo or a plain icon. */
export function expertSticker(
  iconUrl: string | null | undefined,
  iconName: string | null | undefined,
): ExpertSticker | null {
  const url = iconUrl?.trim();
  if (url) return stickerForPortraitUrl(url);
  return stickerForIconName(iconName);
}
