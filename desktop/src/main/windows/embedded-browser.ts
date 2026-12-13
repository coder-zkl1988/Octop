/**
 * Native Electron WebContentsView manager for Tabby Desktop's local embedded
 * browser (single-page Chromium view + DevTools + DOM element picker).
 */

import {
  BrowserWindow,
  Menu,
  shell,
  WebContentsView,
  type Event as ElectronEvent,
  type MenuItemConstructorOptions,
  type Session,
  type WebContents,
} from "electron";

import {
  IPC_CHANNELS,
  type EmbeddedBrowserBounds,
  type EmbeddedBrowserPickedElement,
  type EmbeddedBrowserState,
} from "../../shared/ipc-contract";
import { desktopLog } from "../log/desktop-log";
import {
  buildElementInspectorScript,
  clampEmbeddedBounds,
  computeCaptureRect,
  isEmbeddedBrowserPermissionAllowed,
  normalizeEmbeddedBrowserUrl,
} from "./embedded-browser-helpers";

const LOCAL_BROWSER_PARTITION = "persist:tabby-local-browser";
const MIN_VISIBLE_DIMENSION = 24;
const INVALID_URL_ERROR = "INVALID_URL";

const hardenedSessions = new WeakSet<Session>();

/** Default-deny web permissions for the embedded browser's partition (once per session). */
function hardenEmbeddedBrowserSession(ses: Session): void {
  if (hardenedSessions.has(ses)) return;
  hardenedSessions.add(ses);
  ses.setPermissionRequestHandler((_wc, permission, callback) => {
    callback(isEmbeddedBrowserPermissionAllowed(permission));
  });
  ses.setPermissionCheckHandler((_wc, permission) =>
    isEmbeddedBrowserPermissionAllowed(permission),
  );
  ses.setDevicePermissionHandler(() => false);
}

function safeCurrentUrl(wc: WebContents): string | null {
  if (wc.isDestroyed()) return null;
  return normalizeEmbeddedBrowserUrl(wc.getURL());
}

interface ManagedEmbeddedBrowser {
  win: BrowserWindow;
  view: WebContentsView;
  bounds: EmbeddedBrowserBounds;
  visible: boolean;
  inspecting: boolean;
  inspectGeneration: number;
  error: string | null;
  lastRequestedUrl: string;
  disposeHostListeners: () => void;
}

export class EmbeddedBrowserManager {
  private readonly entries = new Map<number, ManagedEmbeddedBrowser>();

  private getOrCreate(win: BrowserWindow): ManagedEmbeddedBrowser {
    const existing = this.entries.get(win.id);
    if (existing && !existing.view.webContents.isDestroyed()) {
      return existing;
    }

    const view = new WebContentsView({
      webPreferences: {
        partition: LOCAL_BROWSER_PARTITION,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        webSecurity: true,
      },
    });
    hardenEmbeddedBrowserSession(view.webContents.session);
    view.setBackgroundColor("#ffffff");
    view.setVisible(false);
    win.contentView.addChildView(view);

    const onHostNavigate = (
      _event: ElectronEvent,
      _url: string,
      isInPlace: boolean,
      isMainFrame: boolean,
    ) => {
      // Hide the native WebContentsView when the host dashboard reloads or
      // navigates away (Cmd+R, HMR full reload, logout) so it never orphans
      // on top of the freshly loaded page.
      if (isMainFrame && !isInPlace) {
        this.hide(win);
      }
    };
    const onHostRenderGone = () => {
      this.destroyForWindowId(win.id);
    };
    const onHostClosed = () => {
      this.destroyForWindowId(win.id);
    };

    const entry: ManagedEmbeddedBrowser = {
      win,
      view,
      bounds: { x: 0, y: 0, width: 0, height: 0 },
      visible: false,
      inspecting: false,
      inspectGeneration: 0,
      error: null,
      lastRequestedUrl: "",
      disposeHostListeners: () => {
        if (!win.isDestroyed()) {
          win.removeListener("closed", onHostClosed);
          if (!win.webContents.isDestroyed()) {
            win.webContents.removeListener("did-start-navigation", onHostNavigate);
            win.webContents.removeListener("render-process-gone", onHostRenderGone);
          }
        }
      },
    };
    this.entries.set(win.id, entry);

    win.webContents.on("did-start-navigation", onHostNavigate);
    win.webContents.on("render-process-gone", onHostRenderGone);
    win.once("closed", onHostClosed);

    const wc = view.webContents;

    // Single-page embedded browser: redirect target="_blank" links in-place.
    wc.setWindowOpenHandler(({ url }) => {
      const safe = normalizeEmbeddedBrowserUrl(url);
      if (safe) {
        entry.lastRequestedUrl = safe;
        entry.error = null;
        void wc.loadURL(safe).catch(() => {});
      }
      return { action: "deny" };
    });

    // Guard against unsafe navigations (file://, javascript:, etc.).
    wc.on("will-navigate", (event, url) => {
      if (!normalizeEmbeddedBrowserUrl(url)) {
        event.preventDefault();
      }
    });

    const emit = () => this.emitState(entry);

    wc.on("did-start-loading", () => {
      entry.error = null;
      emit();
    });
    wc.on("did-stop-loading", emit);
    wc.on("did-navigate", () => {
      if (entry.inspecting) {
        entry.inspecting = false;
        entry.inspectGeneration += 1;
      }
      entry.error = null;
      emit();
    });
    wc.on("did-navigate-in-page", emit);
    wc.on("page-title-updated", emit);
    wc.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      // -3 is ERR_ABORTED (normal when interrupting navigation / reloading).
      if (!isMainFrame || errorCode === -3) return;
      entry.error = `${errorDescription || "Failed to load"} (${errorCode})${
        validatedURL ? ` — ${validatedURL}` : ""
      }`;
      emit();
    });

    wc.on("context-menu", (_event, params) => {
      const items: MenuItemConstructorOptions[] = [
        {
          label: "后退",
          enabled: wc.navigationHistory.canGoBack(),
          click: () => wc.navigationHistory.goBack(),
        },
        {
          label: "前进",
          enabled: wc.navigationHistory.canGoForward(),
          click: () => wc.navigationHistory.goForward(),
        },
        {
          label: "重新加载",
          click: () => wc.reload(),
        },
        { type: "separator" },
        ...(params.selectionText
          ? [{ role: "copy" as const, label: "复制" }]
          : []),
        ...(params.isEditable
          ? [
              { role: "cut" as const, label: "剪切" },
              { role: "paste" as const, label: "粘贴" },
            ]
          : []),
        {
          label: "在系统浏览器中打开",
          enabled: Boolean(safeCurrentUrl(wc) ?? normalizeEmbeddedBrowserUrl(entry.lastRequestedUrl)),
          click: () => {
            const safe = safeCurrentUrl(wc) ?? normalizeEmbeddedBrowserUrl(entry.lastRequestedUrl);
            if (safe) void shell.openExternal(safe);
          },
        },
        { type: "separator" },
        {
          label: "检查元素 (DevTools)",
          click: () => {
            wc.inspectElement(params.x, params.y);
          },
        },
      ];
      Menu.buildFromTemplate(items).popup({ window: win });
    });

    return entry;
  }

  private snapshot(entry: ManagedEmbeddedBrowser | undefined): EmbeddedBrowserState {
    if (!entry || entry.view.webContents.isDestroyed()) {
      return {
        url: "",
        title: "",
        canGoBack: false,
        canGoForward: false,
        isLoading: false,
        inspecting: false,
        visible: false,
        error: null,
      };
    }
    const wc = entry.view.webContents;
    const displayUrl = safeCurrentUrl(wc) ?? entry.lastRequestedUrl;
    return {
      url: displayUrl,
      title: wc.getTitle() || "",
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      isLoading: wc.isLoading(),
      inspecting: entry.inspecting,
      visible: entry.visible,
      error: entry.error,
    };
  }

  private emitState(entry: ManagedEmbeddedBrowser): void {
    if (entry.win.isDestroyed() || entry.win.webContents.isDestroyed()) return;
    entry.win.webContents.send(IPC_CHANNELS.embeddedBrowserState, this.snapshot(entry));
  }

  private applyBoundsAndVisibility(entry: ManagedEmbeddedBrowser): void {
    if (entry.win.isDestroyed() || entry.view.webContents.isDestroyed()) return;
    const zoom = entry.win.webContents.getZoomFactor();
    const clamped = clampEmbeddedBounds(entry.bounds, zoom);
    const hasUrl = Boolean(entry.lastRequestedUrl || safeCurrentUrl(entry.view.webContents));
    const shouldShow =
      entry.visible &&
      hasUrl &&
      clamped.width >= MIN_VISIBLE_DIMENSION &&
      clamped.height >= MIN_VISIBLE_DIMENSION;

    if (shouldShow) {
      entry.view.setBounds(clamped);
    }
    entry.view.setVisible(shouldShow);
  }

  async show(
    win: BrowserWindow,
    bounds: EmbeddedBrowserBounds,
    url?: string,
  ): Promise<EmbeddedBrowserState> {
    const entry = this.getOrCreate(win);
    entry.bounds = bounds;
    entry.visible = true;
    if (url !== undefined) {
      const safe = normalizeEmbeddedBrowserUrl(url);
      if (!safe) {
        entry.error = INVALID_URL_ERROR;
        this.applyBoundsAndVisibility(entry);
        this.emitState(entry);
        return this.snapshot(entry);
      }
      if (entry.inspecting) {
        await this.setInspectMode(win, false);
      }
      entry.lastRequestedUrl = safe;
      entry.error = null;
      this.applyBoundsAndVisibility(entry);
      void entry.view.webContents.loadURL(safe).catch((err: unknown) => {
        desktopLog().warn(`embedded browser loadURL failed: ${String(err)}`);
      });
      this.emitState(entry);
      return this.snapshot(entry);
    }
    this.applyBoundsAndVisibility(entry);
    this.emitState(entry);
    return this.snapshot(entry);
  }

  hide(win: BrowserWindow): void {
    const entry = this.entries.get(win.id);
    if (!entry) return;
    entry.visible = false;
    if (entry.inspecting) {
      void this.setInspectMode(win, false);
    }
    this.applyBoundsAndVisibility(entry);
    this.emitState(entry);
  }

  setBounds(win: BrowserWindow, bounds: EmbeddedBrowserBounds): void {
    const entry = this.entries.get(win.id);
    if (!entry) return;
    entry.bounds = bounds;
    this.applyBoundsAndVisibility(entry);
  }

  async navigate(win: BrowserWindow, rawUrl: string): Promise<EmbeddedBrowserState> {
    const safe = normalizeEmbeddedBrowserUrl(rawUrl);
    const entry = this.getOrCreate(win);
    if (!safe) {
      entry.error = INVALID_URL_ERROR;
      this.emitState(entry);
      return this.snapshot(entry);
    }
    if (entry.inspecting) {
      await this.setInspectMode(win, false);
    }
    entry.lastRequestedUrl = safe;
    entry.error = null;
    this.applyBoundsAndVisibility(entry);
    void entry.view.webContents.loadURL(safe).catch((err: unknown) => {
      desktopLog().warn(`embedded browser navigate failed: ${String(err)}`);
    });
    this.emitState(entry);
    return this.snapshot(entry);
  }

  back(win: BrowserWindow): EmbeddedBrowserState {
    const entry = this.entries.get(win.id);
    if (entry && !entry.view.webContents.isDestroyed()) {
      if (entry.view.webContents.navigationHistory.canGoBack()) {
        entry.view.webContents.navigationHistory.goBack();
      }
    }
    return this.snapshot(entry);
  }

  forward(win: BrowserWindow): EmbeddedBrowserState {
    const entry = this.entries.get(win.id);
    if (entry && !entry.view.webContents.isDestroyed()) {
      if (entry.view.webContents.navigationHistory.canGoForward()) {
        entry.view.webContents.navigationHistory.goForward();
      }
    }
    return this.snapshot(entry);
  }

  reload(win: BrowserWindow): EmbeddedBrowserState {
    const entry = this.entries.get(win.id);
    if (entry && !entry.view.webContents.isDestroyed()) {
      entry.error = null;
      const wc = entry.view.webContents;
      const loadedUrl = safeCurrentUrl(wc);
      if (loadedUrl) {
        wc.reload();
      } else if (entry.lastRequestedUrl) {
        // Recover cleanly when the initial loadURL failed (e.g. ERR_CONNECTION_REFUSED
        // before a local dev server started) and wc.getURL() is still blank/chrome-error.
        void wc.loadURL(entry.lastRequestedUrl).catch((err: unknown) => {
          desktopLog().warn(`embedded browser reload loadURL failed: ${String(err)}`);
        });
      }
      this.emitState(entry);
    }
    return this.snapshot(entry);
  }

  stop(win: BrowserWindow): EmbeddedBrowserState {
    const entry = this.entries.get(win.id);
    if (entry && !entry.view.webContents.isDestroyed()) {
      entry.view.webContents.stop();
      this.emitState(entry);
    }
    return this.snapshot(entry);
  }

  openExternal(win: BrowserWindow): void {
    const entry = this.entries.get(win.id);
    if (!entry || entry.view.webContents.isDestroyed()) return;
    const safe =
      safeCurrentUrl(entry.view.webContents) ??
      normalizeEmbeddedBrowserUrl(entry.lastRequestedUrl);
    if (safe) {
      void shell.openExternal(safe);
    }
  }

  openDevTools(win: BrowserWindow): void {
    const entry = this.entries.get(win.id);
    if (!entry || entry.view.webContents.isDestroyed()) return;
    const wc = entry.view.webContents;
    if (wc.isDevToolsOpened()) {
      wc.focus();
    } else {
      wc.openDevTools({ mode: "detach" });
    }
  }

  getState(win: BrowserWindow): EmbeddedBrowserState {
    return this.snapshot(this.entries.get(win.id));
  }

  async setInspectMode(
    win: BrowserWindow,
    enabled: boolean,
  ): Promise<EmbeddedBrowserState> {
    const entry = this.entries.get(win.id);
    if (!entry || entry.view.webContents.isDestroyed()) {
      return this.snapshot(entry);
    }
    const wc = entry.view.webContents;

    if (!enabled) {
      entry.inspecting = false;
      entry.inspectGeneration += 1;
      await wc
        .executeJavaScript(
          "if (typeof window.__tabbyInspectorCleanup === 'function') window.__tabbyInspectorCleanup();",
          true,
        )
        .catch(() => {});
      this.emitState(entry);
      return this.snapshot(entry);
    }

    if (!safeCurrentUrl(wc)) {
      return this.snapshot(entry);
    }

    const generation = ++entry.inspectGeneration;
    entry.inspecting = true;
    wc.focus();
    this.emitState(entry);

    // Run inspector asynchronously; resolve when user clicks an element or presses Esc.
    void (async () => {
      try {
        const result = (await wc.executeJavaScript(
          buildElementInspectorScript(),
          true,
        )) as
          | { kind: "picked"; element: EmbeddedBrowserPickedElement }
          | { kind: "cancelled" }
          | null;

        if (entry.inspectGeneration !== generation || wc.isDestroyed()) {
          return;
        }

        if (result?.kind === "picked" && result.element) {
          let screenshotDataUrl: string | null = null;
          try {
            const viewBounds = entry.view.getBounds();
            const crop = computeCaptureRect(result.element.rect, {
              width: viewBounds.width,
              height: viewBounds.height,
            });
            if (crop) {
              const img = await wc.capturePage(crop);
              if (!img.isEmpty()) {
                screenshotDataUrl = img.toDataURL();
              }
            }
          } catch (captureErr) {
            desktopLog().warn(
              `embedded browser element screenshot failed: ${String(captureErr)}`,
            );
          }

          // Re-check generation after async capturePage so a cancelled/restarted
          // inspect session is never clobbered by a stale capture.
          if (entry.inspectGeneration !== generation || wc.isDestroyed()) {
            return;
          }

          // Remove the highlight frame right after capturePage completes.
          await wc
            .executeJavaScript(
              "if (typeof window.__tabbyInspectorCleanup === 'function') window.__tabbyInspectorCleanup();",
              true,
            )
            .catch(() => {});

          if (entry.inspectGeneration !== generation || wc.isDestroyed()) {
            return;
          }

          entry.inspecting = false;
          this.emitState(entry);

          if (!entry.win.isDestroyed() && !entry.win.webContents.isDestroyed()) {
            entry.win.webContents.send(IPC_CHANNELS.embeddedBrowserElementPicked, {
              ...result.element,
              screenshotDataUrl,
            } satisfies EmbeddedBrowserPickedElement);
          }
          return;
        }

        entry.inspecting = false;
        this.emitState(entry);
      } catch (err) {
        if (entry.inspectGeneration === generation) {
          desktopLog().warn(`embedded browser inspect failed: ${String(err)}`);
          entry.inspecting = false;
          this.emitState(entry);
        }
      }
    })();

    return this.snapshot(entry);
  }

  destroy(win: BrowserWindow): void {
    this.destroyForWindowId(win.id);
  }

  destroyAll(): void {
    for (const id of [...this.entries.keys()]) {
      this.destroyForWindowId(id);
    }
  }

  private destroyForWindowId(windowId: number): void {
    const entry = this.entries.get(windowId);
    if (!entry) return;
    this.entries.delete(windowId);
    entry.inspecting = false;
    entry.inspectGeneration += 1;
    entry.disposeHostListeners();
    try {
      if (!entry.win.isDestroyed()) {
        entry.win.contentView.removeChildView(entry.view);
      }
    } catch {
      /* ignore */
    }
    try {
      if (!entry.view.webContents.isDestroyed()) {
        entry.view.webContents.close();
      }
    } catch {
      /* ignore */
    }
  }
}
