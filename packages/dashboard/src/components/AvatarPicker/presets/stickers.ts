import { presetIdFromExpertAvatarUrl } from "../url";
import { canonicalExpertPresetId, expertPresetSrc } from "./expert";

/** Legacy icon-only experts get portraits too. Explicit photos still win. */
const ICON_PRESETS: Record<string, string> = {
  sparkles: "general-assistant",
  "message-square": "general-assistant",
  user: "default",
  baby: "parenting-companion",
  heart: "healthcare-nursing-plan",
  activity: "clinical-learning-subscription",
  "shield-check": "ai-safety-guardian",
  cpu: "engineering",
  server: "tencent-cvm-ops",
  terminal: "ops-engineer",
  wrench: "cowork-plugin-management",
  network: "tencentcloud-api",
  "file-text": "office-automation",
  "list-todo": "productivity",
  presentation: "business-operations",
  "book-open": "karpathy-knowledge-base",
  "trending-up": "news-trend",
  video: "media-video-editing",
  "pen-tool": "design",
  palette: "design-ui-prototype",
  "bar-chart-3": "business-data-analysis",
  "candlestick-chart": "stock-assistant",
  "shopping-bag": "ecommerce-product-selection",
  mail: "wechat-ops",
  users: "team-default",
};

export function expertSticker(
  iconUrl: string | null | undefined,
  iconName: string | null | undefined,
): string | null {
  const url = iconUrl?.trim();
  if (!url) return iconName ? (ICON_PRESETS[iconName] ?? null) : "default";
  const id = presetIdFromExpertAvatarUrl(url);
  if (!id) return null;
  if (id === "default" && iconName && ICON_PRESETS[iconName]) {
    return ICON_PRESETS[iconName];
  }
  return canonicalExpertPresetId(id) ?? "default";
}

export const stickerSrc = expertPresetSrc;
