import { useCallback, useEffect, useRef, useState } from "react";
import { Tooltip } from "antd";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Cloud,
  Code2,
  Crosshair,
  ExternalLink,
  Globe,
  Laptop,
  RotateCw,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import BrowserWorkspace from "../../../components/BrowserWorkspace";
import type { DisplayEnvironment } from "../../../api/types/browser";
import {
  getEmbeddedBrowserBridge,
  type DesktopEmbeddedBrowserPickedElement,
  type DesktopEmbeddedBrowserState,
} from "../../../utils/desktopBridge";
import styles from "./UnifiedBrowserPanel.module.less";

export type BrowserEngineMode = "local" | "cloud";

const EMPTY_STATE: DesktopEmbeddedBrowserState = {
  url: "",
  title: "",
  canGoBack: false,
  canGoForward: false,
  isLoading: false,
  inspecting: false,
  visible: false,
  error: null,
};

const QUICK_URLS = [
  { label: "localhost:5173", url: "http://localhost:5173" },
  { label: "localhost:3000", url: "http://localhost:3000" },
  { label: "localhost:8080", url: "http://localhost:8080" },
  { label: "GitHub", url: "https://github.com" },
];

const FULLSCREEN_OVERLAY_SELECTOR = [
  ".octop-modal-wrap",
  ".ant-modal-wrap",
  ".octop-drawer-open",
  ".ant-drawer-open",
  ".octop-image-preview-wrap",
  ".ant-image-preview-wrap",
  '[role="dialog"]',
  '[role="alertdialog"]',
].join(",");

const FLOATING_OVERLAY_SELECTOR = [
  ".octop-dropdown:not(.octop-dropdown-hidden)",
  ".ant-dropdown:not(.ant-dropdown-hidden)",
  ".octop-popover:not(.octop-popover-hidden)",
  ".ant-popover:not(.ant-popover-hidden)",
  ".octop-select-dropdown:not(.octop-select-dropdown-hidden)",
  ".ant-select-dropdown:not(.ant-select-dropdown-hidden)",
  ".octop-win-menu-popup",
].join(",");

const OVERLAY_CHECK_THROTTLE_MS = 80;

function rectsIntersect(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return (
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
  );
}

function isElementVisible(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  if (
    style.display === "none" ||
    style.visibility === "hidden" ||
    style.opacity === "0"
  ) {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Detect whether a DOM modal/drawer or intersecting popover/dropdown sits above
 * the native Electron `WebContentsView` region so we temporarily hide the OS
 * child view and prevent z-index bleed-through.
 *
 * Fast path: skips `viewportEl.getBoundingClientRect()` when no floating overlay
 * exists in the DOM so streaming token updates never trigger forced reflows.
 */
function hasBlockingOverlayFor(viewportEl: HTMLElement | null): boolean {
  if (typeof document === "undefined") return false;
  const fullOverlays = document.querySelectorAll<HTMLElement>(
    FULLSCREEN_OVERLAY_SELECTOR,
  );
  for (const el of fullOverlays) {
    if (viewportEl && el.contains(viewportEl)) continue;
    if (isElementVisible(el)) return true;
  }
  if (!viewportEl) return false;
  const floats = document.querySelectorAll<HTMLElement>(
    FLOATING_OVERLAY_SELECTOR,
  );
  if (floats.length === 0) return false;
  const viewRect = viewportEl.getBoundingClientRect();
  if (viewRect.width <= 0 || viewRect.height <= 0) return false;
  for (const el of floats) {
    if (!isElementVisible(el)) continue;
    if (rectsIntersect(viewRect, el.getBoundingClientRect())) {
      return true;
    }
  }
  return false;
}

function isDockPanelTransforming(viewportEl: HTMLElement | null): boolean {
  const dockPanel = viewportEl?.closest<HTMLElement>("[data-dock-panel]");
  if (!dockPanel) return false;
  return (
    dockPanel.getAttribute("data-dock-resizing") === "1" ||
    dockPanel.getAttribute("data-dock-dragging") === "1"
  );
}

interface UnifiedBrowserPanelProps {
  engineMode: BrowserEngineMode;
  onEngineModeChange: (next: BrowserEngineMode) => void;
  /** True when the browser dock tab is actively visible on screen. */
  visible: boolean;
  sessionId?: string | null;
  environment?: DisplayEnvironment;
  bridgeConnectionId?: string | null;
  onRefreshReady?: (refresh: () => void) => void;
  onElementPicked?: (element: DesktopEmbeddedBrowserPickedElement) => void;
}

export default function UnifiedBrowserPanel({
  engineMode,
  onEngineModeChange,
  visible,
  sessionId = null,
  environment = "desktop",
  bridgeConnectionId = null,
  onRefreshReady,
  onElementPicked,
}: UnifiedBrowserPanelProps) {
  const { t } = useTranslation();
  const bridge = getEmbeddedBrowserBridge();

  const [localState, setLocalState] =
    useState<DesktopEmbeddedBrowserState>(EMPTY_STATE);
  const [addressValue, setAddressValue] = useState("");
  const [landingUrl, setLandingUrl] = useState("");
  const [addressFocused, setAddressFocused] = useState(false);
  const [cloudMounted, setCloudMounted] = useState(
    !bridge || engineMode === "cloud",
  );
  const [overlayBlocked, setOverlayBlocked] = useState(false);
  const [dockTransforming, setDockTransforming] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const cloudRefreshRef = useRef<(() => void) | null>(null);
  const addressFocusedRef = useRef(addressFocused);
  addressFocusedRef.current = addressFocused;
  const onElementPickedRef = useRef(onElementPicked);
  onElementPickedRef.current = onElementPicked;

  useEffect(() => {
    if (engineMode === "cloud") {
      setCloudMounted(true);
    }
  }, [engineMode]);

  // Subscribe to native embedded browser state & picked element events.
  useEffect(() => {
    if (!bridge) return;
    let mounted = true;
    void bridge
      .getState()
      .then((st) => {
        if (mounted && st) {
          setLocalState(st);
          if (st.url) setAddressValue(st.url);
        }
      })
      .catch(() => {});

    const offState = bridge.onState((st) => {
      setLocalState(st);
      if (!addressFocusedRef.current && st.url) {
        setAddressValue(st.url);
      }
    });
    const offPicked = bridge.onElementPicked((el) => {
      onElementPickedRef.current?.(el);
    });
    return () => {
      mounted = false;
      offState();
      offPicked();
    };
  }, [bridge]);

  // Allow Esc from the host dashboard window to cancel inspect mode too.
  useEffect(() => {
    if (!bridge || !localState.inspecting) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        void bridge.setInspectMode(false).then(setLocalState);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [bridge, localState.inspecting]);

  // Keep address bar synced when blurred.
  useEffect(() => {
    if (!addressFocused && localState.url) {
      setAddressValue(localState.url);
    }
  }, [addressFocused, localState.url]);

  // Watch DOM overlays (modals, drawers, intersecting popovers/menus) so
  // WebContentsView never covers floating dashboard UI. Leading-edge check plus
  // 80ms throttle avoids running on every streamed token while still hiding
  // immediately when a modal opens.
  useEffect(() => {
    if (!bridge || !visible || engineMode !== "local") {
      setOverlayBlocked(false);
      return;
    }
    let timer = 0;
    let lastRun = 0;
    const check = () => {
      timer = 0;
      lastRun = Date.now();
      const blocked = hasBlockingOverlayFor(viewportRef.current);
      setOverlayBlocked((prev) => (prev === blocked ? prev : blocked));
    };
    const schedule = () => {
      if (timer) return;
      const elapsed = Date.now() - lastRun;
      const delay =
        elapsed >= OVERLAY_CHECK_THROTTLE_MS
          ? 0
          : OVERLAY_CHECK_THROTTLE_MS - elapsed;
      timer = window.setTimeout(check, delay);
    };
    check();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "style"],
    });
    return () => {
      if (timer) window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [bridge, visible, engineMode]);

  // Pause the native WebContentsView while the enclosing dock panel is being
  // dragged or resized so OS hit-testing never swallows pointer events.
  useEffect(() => {
    if (!bridge || !visible || engineMode !== "local") {
      setDockTransforming(false);
      return;
    }
    const dockPanel =
      viewportRef.current?.closest<HTMLElement>("[data-dock-panel]") ?? null;
    if (!dockPanel) {
      setDockTransforming(false);
      return;
    }
    const syncTransform = () => {
      const next = isDockPanelTransforming(viewportRef.current);
      setDockTransforming((prev) => (prev === next ? prev : next));
    };
    syncTransform();
    const observer = new MutationObserver(syncTransform);
    observer.observe(dockPanel, {
      attributes: true,
      attributeFilter: ["data-dock-resizing", "data-dock-dragging"],
    });
    return () => {
      observer.disconnect();
    };
  }, [bridge, visible, engineMode]);

  const hasLoadedUrl = Boolean(localState.url);
  const shouldShowNative = Boolean(
    bridge &&
      visible &&
      engineMode === "local" &&
      hasLoadedUrl &&
      !overlayBlocked &&
      !dockTransforming,
  );

  // Sync native WebContentsView bounds and visibility with the viewport div.
  // Tracks size changes (ResizeObserver), popup moves / layout mode switches
  // (dock panel style/class mutations), and sidebar CSS transitions.
  useEffect(() => {
    if (!bridge) return;
    if (!shouldShowNative) {
      bridge.hide();
      return;
    }
    const el = viewportRef.current;
    if (!el) return;

    const readBounds = () => {
      const rect = el.getBoundingClientRect();
      return {
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
      };
    };

    void bridge.show({ bounds: readBounds() }).catch(() => {});

    let raf = 0;
    const syncBounds = () => {
      raf = 0;
      if (!viewportRef.current) return;
      bridge.setBounds(readBounds());
    };
    const scheduleBounds = () => {
      if (!raf) raf = window.requestAnimationFrame(syncBounds);
    };

    const resizeObserver = new ResizeObserver(scheduleBounds);
    resizeObserver.observe(el);
    const dockPanel = el.closest<HTMLElement>("[data-dock-panel]");
    let dockGeometryObserver: MutationObserver | null = null;
    if (dockPanel) {
      dockGeometryObserver = new MutationObserver(scheduleBounds);
      dockGeometryObserver.observe(dockPanel, {
        attributes: true,
        attributeFilter: ["style", "class"],
      });
    }
    window.addEventListener("resize", scheduleBounds);
    window.addEventListener("scroll", scheduleBounds, true);
    window.addEventListener("transitionend", scheduleBounds, true);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      dockGeometryObserver?.disconnect();
      window.removeEventListener("resize", scheduleBounds);
      window.removeEventListener("scroll", scheduleBounds, true);
      window.removeEventListener("transitionend", scheduleBounds, true);
    };
  }, [bridge, shouldShowNative]);

  // Always hide WebContentsView when this component unmounts (e.g. leaving /chat).
  useEffect(() => {
    if (!bridge) return;
    return () => {
      bridge.hide();
    };
  }, [bridge]);

  // Wire dock toolbar's refresh button to the active engine.
  const handleCloudRefreshReady = useCallback((fn: () => void) => {
    cloudRefreshRef.current = fn;
  }, []);

  useEffect(() => {
    if (!onRefreshReady) return;
    onRefreshReady(() => {
      if (bridge && engineMode === "local") {
        void bridge.reload();
      } else {
        cloudRefreshRef.current?.();
      }
    });
  }, [bridge, engineMode, onRefreshReady]);

  const navigateLocal = useCallback(
    async (raw: string) => {
      if (!bridge) return;
      const trimmed = raw.trim();
      if (!trimmed) return;
      const rect = viewportRef.current?.getBoundingClientRect();
      const bounds = rect
        ? { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
        : { x: 0, y: 0, width: 0, height: 0 };
      const st = await bridge.show({ bounds, url: trimmed });
      setLocalState(st);
      if (st.url) setAddressValue(st.url);
    },
    [bridge],
  );

  const toggleInspect = useCallback(() => {
    if (!bridge || !hasLoadedUrl) return;
    void bridge.setInspectMode(!localState.inspecting).then(setLocalState);
  }, [bridge, hasLoadedUrl, localState.inspecting]);

  // Non-Electron web browser: keep standard BrowserWorkspace unchanged.
  if (!bridge) {
    return (
      <BrowserWorkspace
        sessionId={sessionId}
        environment={environment}
        bridgeConnectionId={bridgeConnectionId}
        hideHeaderRefresh
        style={{ flex: 1, minHeight: 0 }}
        onRefreshReady={onRefreshReady}
      />
    );
  }

  return (
    <div className={styles.root}>
      <div className={styles.toolbar}>
        <div className={styles.modeSwitch} role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={engineMode === "local"}
            className={cx(
              styles.modeBtn,
              engineMode === "local" && styles.modeBtnActive,
            )}
            onClick={() => onEngineModeChange("local")}
          >
            <Laptop size={13} strokeWidth={1.9} aria-hidden />
            <span>{t("enterpriseShell.browser.localTab", "本地")}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={engineMode === "cloud"}
            className={cx(
              styles.modeBtn,
              engineMode === "cloud" && styles.modeBtnActive,
            )}
            onClick={() => onEngineModeChange("cloud")}
          >
            <Cloud size={13} strokeWidth={1.9} aria-hidden />
            <span>{t("enterpriseShell.browser.cloudTab", "云端")}</span>
          </button>
        </div>

        {engineMode === "local" ? (
          <>
            <div className={styles.navBtns}>
              <Tooltip
                placement="top"
                title={t("enterpriseShell.browser.back", "后退")}
              >
                <button
                  type="button"
                  className={styles.iconBtn}
                  disabled={!localState.canGoBack}
                  aria-label={t("enterpriseShell.browser.back", "后退")}
                  onClick={() => void bridge.back().then(setLocalState)}
                >
                  <ArrowLeft size={14} strokeWidth={1.9} />
                </button>
              </Tooltip>
              <Tooltip
                placement="top"
                title={t("enterpriseShell.browser.forward", "前进")}
              >
                <button
                  type="button"
                  className={styles.iconBtn}
                  disabled={!localState.canGoForward}
                  aria-label={t("enterpriseShell.browser.forward", "前进")}
                  onClick={() => void bridge.forward().then(setLocalState)}
                >
                  <ArrowRight size={14} strokeWidth={1.9} />
                </button>
              </Tooltip>
              <Tooltip
                placement="top"
                title={
                  localState.isLoading
                    ? t("common.stop", "停止")
                    : t("common.refresh", "刷新")
                }
              >
                <button
                  type="button"
                  className={styles.iconBtn}
                  disabled={!hasLoadedUrl}
                  aria-label={
                    localState.isLoading
                      ? t("common.stop", "停止")
                      : t("common.refresh", "刷新")
                  }
                  onClick={() =>
                    void (
                      localState.isLoading ? bridge.stop() : bridge.reload()
                    ).then(setLocalState)
                  }
                >
                  {localState.isLoading ? (
                    <X size={14} strokeWidth={2} />
                  ) : (
                    <RotateCw size={13} strokeWidth={1.9} />
                  )}
                </button>
              </Tooltip>
            </div>

            <form
              className={styles.addressForm}
              onSubmit={(e) => {
                e.preventDefault();
                void navigateLocal(addressValue);
              }}
            >
              <input
                type="text"
                className={styles.addressInput}
                value={addressValue}
                onChange={(e) => setAddressValue(e.target.value)}
                onFocus={() => setAddressFocused(true)}
                onBlur={() => setAddressFocused(false)}
                placeholder={t(
                  "enterpriseShell.browser.addressPlaceholder",
                  "输入网址，如 localhost:5173 或 https://...",
                )}
                aria-label={t(
                  "enterpriseShell.browser.addressPlaceholder",
                  "输入网址",
                )}
              />
            </form>

            <div className={styles.rightBtns}>
              <Tooltip
                placement="top"
                title={t(
                  "enterpriseShell.browser.pickElementTip",
                  "在网页中点击标注想要修改的元素，自动提取定位与截图填入对话（Esc 退出）",
                )}
              >
                <button
                  type="button"
                  className={cx(
                    styles.inspectBtn,
                    localState.inspecting && styles.inspectBtnActive,
                  )}
                  disabled={!hasLoadedUrl}
                  onClick={toggleInspect}
                  aria-pressed={localState.inspecting}
                >
                  <Crosshair size={13} strokeWidth={2} />
                  <span>
                    {t("enterpriseShell.browser.pickElement", "标注元素")}
                  </span>
                </button>
              </Tooltip>
              <Tooltip
                placement="top"
                title={t("enterpriseShell.browser.devTools", "开发者工具")}
              >
                <button
                  type="button"
                  className={styles.iconBtn}
                  disabled={!hasLoadedUrl}
                  aria-label={t(
                    "enterpriseShell.browser.devTools",
                    "开发者工具",
                  )}
                  onClick={() => void bridge.openDevTools()}
                >
                  <Code2 size={14} strokeWidth={1.9} />
                </button>
              </Tooltip>
              <Tooltip
                placement="top"
                title={t(
                  "enterpriseShell.browser.openExternal",
                  "在系统浏览器中打开",
                )}
              >
                <button
                  type="button"
                  className={styles.iconBtn}
                  disabled={!hasLoadedUrl}
                  aria-label={t(
                    "enterpriseShell.browser.openExternal",
                    "在系统浏览器中打开",
                  )}
                  onClick={() => void bridge.openExternal()}
                >
                  <ExternalLink size={14} strokeWidth={1.9} />
                </button>
              </Tooltip>
            </div>
          </>
        ) : (
          <div className={styles.cloudHint}>
            {t(
              "enterpriseShell.browser.cloudHint",
              "AI 托管浏览器 · 实时围观操作与人工接管",
            )}
          </div>
        )}
      </div>

      {/* Local native WebContentsView surface */}
      <div
        className={styles.pane}
        style={{ display: engineMode === "local" ? "flex" : "none" }}
      >
        {localState.inspecting ? (
          <div className={styles.inspectBanner}>
            <span>
              {t(
                "enterpriseShell.browser.inspectBanner",
                "标注模式：移动鼠标高亮网页元素，点击即可提取节点与截图到对话，按 Esc 取消",
              )}
            </span>
            <button
              type="button"
              className={styles.inspectExitBtn}
              onClick={toggleInspect}
            >
              {t("enterpriseShell.browser.exitInspect", "退出标注")}
            </button>
          </div>
        ) : null}

        {localState.error ? (
          <div className={styles.errorBanner} role="alert">
            <AlertCircle size={14} aria-hidden />
            <span className={styles.errorText}>
              {localState.error === "INVALID_URL"
                ? t(
                    "enterpriseShell.browser.invalidUrl",
                    "地址无效：仅支持 http:// 或 https:// 网址",
                  )
                : localState.error}
            </span>
            {hasLoadedUrl ? (
              <button
                type="button"
                className={styles.retryBtn}
                onClick={() => void bridge.reload().then(setLocalState)}
              >
                {t("common.retry", "重试")}
              </button>
            ) : (
              <button
                type="button"
                className={styles.dismissErrorBtn}
                aria-label={t("common.close", "关闭")}
                onClick={() => {
                  setLocalState((prev) => ({ ...prev, error: null }));
                  void bridge.reload().then(setLocalState);
                }}
              >
                <X size={13} strokeWidth={2} />
              </button>
            )}
          </div>
        ) : null}

        <div ref={viewportRef} className={styles.nativeViewport}>
          {!hasLoadedUrl ? (
            <div className={styles.landing}>
              <div className={styles.landingIcon}>
                <Globe size={26} strokeWidth={1.6} />
              </div>
              <h3 className={styles.landingTitle}>
                {t("enterpriseShell.browser.landingTitle", "本地内嵌浏览器")}
              </h3>
              <p className={styles.landingDesc}>
                {t(
                  "enterpriseShell.browser.landingDesc",
                  "原生 Chromium 渲染，适合实时预览 Web 应用、点击「标注元素」把要改的节点与截图直接发给 Tabby，或边聊边查阅网页。",
                )}
              </p>
              <form
                className={styles.landingForm}
                onSubmit={(e) => {
                  e.preventDefault();
                  void navigateLocal(landingUrl);
                }}
              >
                <input
                  type="text"
                  className={styles.landingInput}
                  value={landingUrl}
                  onChange={(e) => setLandingUrl(e.target.value)}
                  placeholder={t(
                    "enterpriseShell.browser.addressPlaceholder",
                    "输入网址，如 localhost:5173 或 https://...",
                  )}
                />
                <button
                  type="submit"
                  className={styles.landingGoBtn}
                  disabled={!landingUrl.trim()}
                >
                  {t("enterpriseShell.browser.go", "打开")}
                </button>
              </form>
              <div className={styles.quickPills}>
                {QUICK_URLS.map((item) => (
                  <button
                    key={item.url}
                    type="button"
                    className={styles.quickPill}
                    onClick={() => void navigateLocal(item.url)}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          ) : overlayBlocked ? (
            <div className={styles.overlayPaused}>
              {t(
                "enterpriseShell.browser.overlayPaused",
                "弹窗打开中，关闭后自动恢复浏览视图",
              )}
            </div>
          ) : null}
        </div>
      </div>

      {/* Cloud / AI-managed streaming browser surface */}
      {cloudMounted ? (
        <div
          className={styles.pane}
          style={{ display: engineMode === "cloud" ? "flex" : "none" }}
        >
          <BrowserWorkspace
            sessionId={sessionId}
            environment={environment}
            bridgeConnectionId={bridgeConnectionId}
            hideHeaderRefresh
            style={{ flex: 1, minHeight: 0 }}
            onRefreshReady={handleCloudRefreshReady}
          />
        </div>
      ) : null}
    </div>
  );
}
