import type { TFunction } from "i18next";
import type { DesktopEmbeddedBrowserPickedElement } from "../../../utils/desktopBridge";

const IMPORTANT_STYLE_KEYS: Array<[string, string]> = [
  ["color", "color"],
  ["backgroundColor", "background"],
  ["fontSize", "font-size"],
  ["fontWeight", "font-weight"],
  ["borderRadius", "radius"],
  ["padding", "padding"],
];

function isTrivialStyleValue(key: string, value: string): boolean {
  const v = value.trim().toLowerCase();
  if (!v || v === "none" || v === "normal" || v === "0px") return true;
  if (
    key === "backgroundColor" &&
    (v === "rgba(0, 0, 0, 0)" || v === "transparent")
  ) {
    return true;
  }
  return false;
}

/** Format a picked DOM element into a concise, high-signal Markdown reference for ChatInput. */
export function formatPickedElementPrompt(
  el: DesktopEmbeddedBrowserPickedElement,
  t: TFunction,
): string {
  const lines: string[] = [
    t("enterpriseShell.browser.pickedHeader", "[页面元素标注]"),
  ];

  const pageLabel = el.pageTitle
    ? `${el.pageTitle} (${el.pageUrl})`
    : el.pageUrl;
  if (pageLabel) {
    lines.push(
      `- ${t("enterpriseShell.browser.pickedPage", "页面")}：${pageLabel}`,
    );
  }
  if (el.selector) {
    lines.push(
      `- ${t("enterpriseShell.browser.pickedSelector", "选择器")}：\`${
        el.selector
      }\``,
    );
  }
  if (el.framework?.componentName || el.framework?.sourceFile) {
    const comp = el.framework.componentName || "";
    const src = el.framework.sourceFile
      ? el.framework.sourceLine
        ? `${el.framework.sourceFile}:${el.framework.sourceLine}`
        : el.framework.sourceFile
      : "";
    const combined =
      comp && src ? `\`${comp}\` (\`${src}\`)` : `\`${comp || src}\``;
    lines.push(
      `- ${t("enterpriseShell.browser.pickedComponent", "组件")}：${combined}`,
    );
  }

  const styleParts: string[] = [];
  if (el.rect.width > 0 || el.rect.height > 0) {
    styleParts.push(`${el.rect.width}×${el.rect.height}px`);
  }
  for (const [key, label] of IMPORTANT_STYLE_KEYS) {
    const val = el.styles?.[key];
    if (val && !isTrivialStyleValue(key, val)) {
      styleParts.push(`${label}: ${val}`);
    }
  }
  if (styleParts.length > 0) {
    lines.push(
      `- ${t(
        "enterpriseShell.browser.pickedStyle",
        "尺寸与样式",
      )}：${styleParts.join(" · ")}`,
    );
  }

  if (el.text) {
    lines.push(
      `- ${t("enterpriseShell.browser.pickedText", "文本")}：「${el.text}」`,
    );
  }
  if (el.outerHtml) {
    lines.push(`- HTML：\`${el.outerHtml.replace(/`/g, "'")}\``);
  }

  lines.push("");
  lines.push(
    t("enterpriseShell.browser.pickedPromptTail", "请帮我修改这个元素："),
  );
  return lines.join("\n");
}

/** Decode a PNG data URL into a `File` suitable for `uploadFile` / `processFiles`. */
export function dataUrlToPngFile(
  dataUrl: string,
  filename = `element-annotation-${Date.now()}.png`,
): File | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  const mime = match[1];
  const base64 = match[2];
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new File([bytes], filename, { type: mime });
  } catch {
    return null;
  }
}
