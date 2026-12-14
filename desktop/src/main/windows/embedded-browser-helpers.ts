/**
 * Pure, Electron-free helpers for the native embedded browser WebContentsView:
 * URL validation/normalization, DIP bounds clamping, element capture crop math,
 * and the Shadow-DOM element inspector script injected into the target page.
 */

import type { EmbeddedBrowserBounds } from "../../shared/ipc-contract";

const LOCAL_HOST_RE =
  /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\]|[^/:?#]+\.local)(?::\d+)?(?:[/?#]|$)/i;
const BARE_IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:[/?#]|$)/;
const HOST_WITH_PORT_RE =
  /^(?:localhost|\[::1\]|[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+):\d+(?:[/?#]|$)/i;
const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/**
 * Web permissions the embedded browser grants to pages. Everything else
 * (camera, microphone, geolocation, notifications, fullscreen, MIDI,
 * HID/USB/serial, clipboard read, openExternal, …) is denied: Electron grants
 * every request by default when a session has no handler, and this view loads
 * arbitrary sites inside a docked side panel.
 */
export const EMBEDDED_BROWSER_ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
  "clipboard-sanitized-write",
]);

export function isEmbeddedBrowserPermissionAllowed(permission: string): boolean {
  return EMBEDDED_BROWSER_ALLOWED_PERMISSIONS.has(permission);
}

/**
 * Normalize user input into a safe `http:` or `https:` URL.
 * Returns `null` for empty strings or disallowed schemes (`file:`, `javascript:`,
 * `data:`, `octop:`, `chrome:`, etc.).
 */
export function normalizeEmbeddedBrowserUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (!SCHEME_RE.test(candidate) || HOST_WITH_PORT_RE.test(candidate)) {
    const useHttp = LOCAL_HOST_RE.test(candidate) || BARE_IPV4_RE.test(candidate);
    candidate = `${useHttp ? "http" : "https"}://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    if (!parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function clampEmbeddedBounds(
  bounds: Partial<EmbeddedBrowserBounds> | null | undefined,
  zoomFactor = 1,
): EmbeddedBrowserBounds {
  const scale = Number.isFinite(zoomFactor) && zoomFactor > 0 ? zoomFactor : 1;
  const x = Math.max(0, Math.round((Number(bounds?.x) || 0) * scale));
  const y = Math.max(0, Math.round((Number(bounds?.y) || 0) * scale));
  const width = Math.max(0, Math.round((Number(bounds?.width) || 0) * scale));
  const height = Math.max(0, Math.round((Number(bounds?.height) || 0) * scale));
  return { x, y, width, height };
}

/**
 * Compute a padded capture rectangle around a picked element inside the
 * embedded view viewport so the AI receives both the target element and its
 * immediate visual context.
 */
export function computeCaptureRect(
  elementRect: { x: number; y: number; width: number; height: number },
  viewport: { width: number; height: number },
  padding = 28,
): { x: number; y: number; width: number; height: number } | null {
  const vw = Math.floor(viewport.width);
  const vh = Math.floor(viewport.height);
  if (vw <= 0 || vh <= 0) return null;

  const rawW = Math.max(1, elementRect.width);
  const rawH = Math.max(1, elementRect.height);
  const minW = Math.min(vw, 260);
  const minH = Math.min(vh, 140);

  let left = Math.floor(elementRect.x - padding);
  let top = Math.floor(elementRect.y - padding);
  let right = Math.ceil(elementRect.x + rawW + padding);
  let bottom = Math.ceil(elementRect.y + rawH + padding);

  if (right - left < minW) {
    const extra = Math.ceil((minW - (right - left)) / 2);
    left -= extra;
    right += extra;
  }
  if (bottom - top < minH) {
    const extra = Math.ceil((minH - (bottom - top)) / 2);
    top -= extra;
    bottom += extra;
  }

  left = Math.max(0, Math.min(left, vw - 1));
  top = Math.max(0, Math.min(top, vh - 1));
  right = Math.max(left + 1, Math.min(right, vw));
  bottom = Math.max(top + 1, Math.min(bottom, vh));

  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
}

/**
 * Self-contained DOM element picker script executed inside `WebContentsView`.
 *
 * Uses a closed Shadow DOM overlay so target-page CSS never leaks into the
 * highlight chrome and vice versa. Returns a Promise that resolves with
 * `{ kind: "picked", element }` on click or `{ kind: "cancelled" }` on Esc /
 * programmatic cleanup (`window.__tabbyInspectorCleanup()`).
 *
 * Note: on click, the tooltip label is hidden while the 2px highlight frame
 * remains mounted so the main process can run `capturePage()` with a clean
 * visual annotation before invoking `window.__tabbyInspectorCleanup()`.
 */
export function buildElementInspectorScript(): string {
  return `(() => {
  if (typeof window.__tabbyInspectorCleanup === "function") {
    try { window.__tabbyInspectorCleanup(); } catch {}
  }

  return new Promise((resolve) => {
    let settled = false;
    let currentEl = null;

    const host = document.createElement("div");
    host.setAttribute("data-tabby-inspector-host", "1");
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483647;pointer-events:none;margin:0;padding:0;";
    const shadow = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = \`
      .box {
        position: fixed;
        display: none;
        box-sizing: border-box;
        border: 2px solid #ee5c2a;
        background: rgba(238, 92, 42, 0.12);
        border-radius: 4px;
        pointer-events: none;
        transition: all 40ms linear;
      }
      .tip {
        position: fixed;
        display: none;
        max-width: 340px;
        padding: 3px 8px;
        border-radius: 6px;
        background: #181715;
        color: #ffffff;
        font: 500 11px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", ui-monospace, monospace;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        box-shadow: 0 4px 12px rgba(0,0,0,0.25);
        pointer-events: none;
      }
    \`;
    const box = document.createElement("div");
    box.className = "box";
    const tip = document.createElement("div");
    tip.className = "tip";
    shadow.appendChild(style);
    shadow.appendChild(box);
    shadow.appendChild(tip);
    (document.documentElement || document.body).appendChild(host);

    const prevCursor = document.documentElement.style.cursor;
    document.documentElement.style.cursor = "crosshair";

    function cssEscape(value) {
      if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
        return CSS.escape(value);
      }
      return String(value).replace(/[^a-zA-Z0-9_-]/g, "\\\\$&");
    }

    function getClassString(el) {
      if (!el) return "";
      if (typeof el.getAttribute === "function") {
        const attr = el.getAttribute("class");
        if (typeof attr === "string") return attr;
      }
      if (typeof el.className === "string") return el.className;
      if (el.className && typeof el.className.baseVal === "string") {
        return el.className.baseVal;
      }
      return "";
    }

    function shortClasses(el) {
      const cls = getClassString(el).trim();
      if (!cls) return [];
      return cls
        .split(/\\s+/)
        .filter((c) => c && c.length < 40 && !/^_[a-zA-Z0-9]+_[a-z0-9]{5,}$/.test(c))
        .slice(0, 3);
    }

    function buildSelector(el) {
      if (!el || el.nodeType !== 1) return "";
      const testId = el.getAttribute && el.getAttribute("data-testid");
      if (testId) return '[data-testid="' + testId.replace(/"/g, '\\\\"') + '"]';
      if (el.id && document.querySelectorAll("#" + cssEscape(el.id)).length === 1) {
        return "#" + cssEscape(el.id);
      }
      const parts = [];
      let cur = el;
      let depth = 0;
      while (cur && cur.nodeType === 1 && depth < 5) {
        const tag = cur.tagName.toLowerCase();
        if (tag === "html" || tag === "body") {
          parts.unshift(tag);
          break;
        }
        if (cur.id && document.querySelectorAll("#" + cssEscape(cur.id)).length === 1) {
          parts.unshift("#" + cssEscape(cur.id));
          break;
        }
        let seg = tag;
        const classes = shortClasses(cur);
        if (classes.length > 0) {
          seg += "." + classes.map(cssEscape).join(".");
        }
        const parent = cur.parentElement;
        if (parent) {
          const sameTag = Array.from(parent.children).filter((c) => c.tagName === cur.tagName);
          if (sameTag.length > 1) {
            const idx = sameTag.indexOf(cur) + 1;
            seg += ":nth-of-type(" + idx + ")";
          }
        }
        parts.unshift(seg);
        const candidate = parts.join(" > ");
        try {
          if (document.querySelectorAll(candidate).length === 1) {
            return candidate;
          }
        } catch {}
        cur = parent;
        depth += 1;
      }
      return parts.join(" > ");
    }

    function buildDomPath(el) {
      const chain = [];
      let cur = el;
      let depth = 0;
      while (cur && cur.nodeType === 1 && depth < 5) {
        let label = cur.tagName.toLowerCase();
        if (cur.id) label += "#" + cur.id;
        else {
          const cls = shortClasses(cur);
          if (cls.length) label += "." + cls.slice(0, 2).join(".");
        }
        chain.unshift(label);
        if (cur.tagName.toLowerCase() === "body") break;
        cur = cur.parentElement;
        depth += 1;
      }
      return chain.join(" > ");
    }

    function detectFramework(el) {
      let cur = el;
      for (let hops = 0; cur && hops < 12; hops += 1) {
        const keys = Object.keys(cur);
        const fiberKey = keys.find(
          (k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"),
        );
        if (fiberKey) {
          let fiber = cur[fiberKey];
          let steps = 0;
          while (fiber && steps < 24) {
            const type = fiber.type;
            if (typeof type === "function" || (type && typeof type === "object")) {
              const name =
                type.displayName ||
                type.name ||
                (type.render && (type.render.displayName || type.render.name)) ||
                (type.type && (type.type.displayName || type.type.name));
              const src = fiber._debugSource || (fiber._debugOwner && fiber._debugOwner._debugSource);
              if (name || src) {
                return {
                  kind: "react",
                  componentName: name ? String(name) : undefined,
                  sourceFile: src && src.fileName ? String(src.fileName) : undefined,
                  sourceLine: src && typeof src.lineNumber === "number" ? src.lineNumber : undefined,
                };
              }
            }
            fiber = fiber.return;
            steps += 1;
          }
        }
        if (cur.__vueParentComponent) {
          const comp = cur.__vueParentComponent;
          const t = comp && comp.type;
          const name = t && (t.name || t.__name);
          const file = t && t.__file;
          if (name || file) {
            return {
              kind: "vue",
              componentName: name ? String(name) : undefined,
              sourceFile: file ? String(file) : undefined,
            };
          }
        }
        cur = cur.parentElement;
      }
      return null;
    }

    function describeElement(el) {
      const rect = el.getBoundingClientRect();
      const cs = window.getComputedStyle(el);
      const rawText = (
        el.innerText ||
        el.getAttribute("aria-label") ||
        el.getAttribute("placeholder") ||
        el.getAttribute("alt") ||
        ""
      )
        .replace(/\\s+/g, " ")
        .trim();
      const rawHtml = (el.outerHTML || "").replace(/\\s+/g, " ").trim();
      return {
        pageUrl: location.href,
        pageTitle: document.title || "",
        tagName: el.tagName.toLowerCase(),
        id: el.id ? String(el.id) : null,
        className: getClassString(el).trim() || null,
        selector: buildSelector(el),
        domPath: buildDomPath(el),
        text: rawText.slice(0, 240),
        outerHtml: rawHtml.length > 600 ? rawHtml.slice(0, 597) + "..." : rawHtml,
        rect: {
          x: Math.round(rect.left),
          y: Math.round(rect.top),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        },
        styles: {
          display: cs.display,
          position: cs.position,
          fontSize: cs.fontSize,
          fontWeight: cs.fontWeight,
          color: cs.color,
          backgroundColor: cs.backgroundColor,
          borderRadius: cs.borderRadius,
          padding: cs.padding,
          margin: cs.margin,
        },
        framework: detectFramework(el),
      };
    }

    function updateOverlay(el) {
      if (!el || el === document.documentElement || el === host) {
        box.style.display = "none";
        tip.style.display = "none";
        return;
      }
      const rect = el.getBoundingClientRect();
      box.style.display = "block";
      box.style.left = rect.left + "px";
      box.style.top = rect.top + "px";
      box.style.width = rect.width + "px";
      box.style.height = rect.height + "px";

      const tag = el.tagName.toLowerCase();
      const cls = shortClasses(el);
      const idStr = el.id ? "#" + el.id : cls.length ? "." + cls.join(".") : "";
      tip.textContent = tag + idStr + " · " + Math.round(rect.width) + "×" + Math.round(rect.height);
      tip.style.display = "block";
      const tipTop = rect.top >= 28 ? rect.top - 26 : Math.min(window.innerHeight - 26, rect.bottom + 6);
      const tipLeft = Math.max(6, Math.min(rect.left, window.innerWidth - 220));
      tip.style.top = tipTop + "px";
      tip.style.left = tipLeft + "px";
    }

    let reposRaf = 0;

    function onViewportChange() {
      if (!currentEl || reposRaf) return;
      reposRaf = window.requestAnimationFrame(() => {
        reposRaf = 0;
        if (currentEl && document.contains(currentEl)) {
          updateOverlay(currentEl);
        }
      });
    }

    function removeListeners() {
      if (reposRaf) {
        window.cancelAnimationFrame(reposRaf);
        reposRaf = 0;
      }
      document.removeEventListener("mousemove", onMouseMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("mousedown", onPointerBlock, true);
      document.removeEventListener("mouseup", onPointerBlock, true);
      document.removeEventListener("pointerdown", onPointerBlock, true);
      document.removeEventListener("pointerup", onPointerBlock, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
      document.documentElement.style.cursor = prevCursor;
    }

    function fullCleanup(cancel) {
      removeListeners();
      if (host.parentNode) host.parentNode.removeChild(host);
      delete window.__tabbyInspectorCleanup;
      if (cancel && !settled) {
        settled = true;
        resolve({ kind: "cancelled" });
      }
    }

    function onMouseMove(e) {
      const target = document.elementFromPoint(e.clientX, e.clientY);
      if (target && target !== currentEl) {
        currentEl = target;
        updateOverlay(target);
      }
    }

    function onPointerBlock(e) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    }

    function onClick(e) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const target = document.elementFromPoint(e.clientX, e.clientY) || currentEl;
      if (!target || target === host) {
        fullCleanup(true);
        return;
      }
      currentEl = target;
      updateOverlay(target);
      // Hide floating tooltip so capturePage produces a clean annotated shot.
      tip.style.display = "none";
      box.style.background = "rgba(238, 92, 42, 0.06)";
      removeListeners();
      const element = describeElement(target);
      if (!settled) {
        settled = true;
        resolve({ kind: "picked", element });
      }
    }

    function onKeyDown(e) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        fullCleanup(true);
      }
    }

    window.__tabbyInspectorCleanup = () => fullCleanup(true);
    document.addEventListener("mousemove", onMouseMove, true);
    document.addEventListener("mousedown", onPointerBlock, true);
    document.addEventListener("mouseup", onPointerBlock, true);
    document.addEventListener("pointerdown", onPointerBlock, true);
    document.addEventListener("pointerup", onPointerBlock, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onViewportChange, true);
    window.addEventListener("resize", onViewportChange);
  });
})();`;
}
