import {
  getEmbeddedBrowserBridge,
  type DesktopEmbeddedBrowserPickedElement,
} from "@/utils/desktopBridge";
import type { BrowserEngineMode } from "./components/UnifiedBrowserPanel";
import {
  dataUrlToPngFile,
  formatPickedElementPrompt,
} from "./utils/formatPickedElement";
import { useState, useCallback, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { message as antMessage } from "@/utils/message";
import { showConfirmModal } from "@/utils/confirmModal";
import {
  shouldJumpToChromeInstall,
  WORKBENCH_BROWSER_PATH,
} from "./utils/chromeInstallGate";
import { browserApi } from "@/api/modules/browser";
import { type ChatInputHandle } from "./components/ChatInput";

import type { OctopAgent } from "@/context/AgentContext";
import type { DockTabId } from "./hooks/useChatDockPanel";

interface BrowserControls {
  isMobile: boolean;
  enterpriseShell: boolean;
  setBrowserSetupModalOpen: (open: boolean) => void;
  chatInputRef: React.RefObject<ChatInputHandle | null>;
  resolvedAgentId: string | null;
  activeAgent: OctopAgent | null;
  browserSessionId: string | null;
  dockOpen: boolean;
  activeTabId: DockTabId | null;
  openBrowserTab: () => void;
  toggleBrowserPanel: () => void;
}

export function useChatBrowserControls({
  isMobile,
  enterpriseShell,
  setBrowserSetupModalOpen,
  chatInputRef,
  resolvedAgentId,
  activeAgent,
  browserSessionId,
  dockOpen,
  activeTabId,
  openBrowserTab,
  toggleBrowserPanel,
}: BrowserControls) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const chromeCheckInFlightRef = useRef(false);
  const hasEmbeddedBrowser = Boolean(getEmbeddedBrowserBridge());
  const bridgeConnectionId =
    activeAgent?.bridge && activeAgent.bridge_connection_id
      ? activeAgent.bridge_connection_id
      : null;
  const [browserEngineMode, setBrowserEngineMode] = useState<BrowserEngineMode>(
    () => (hasEmbeddedBrowser && !bridgeConnectionId ? "local" : "cloud"),
  );

  // Bridge remote experts run Chrome on the remote peer — switch to cloud view automatically.
  useEffect(() => {
    if (bridgeConnectionId) {
      setBrowserEngineMode("cloud");
    }
  }, [bridgeConnectionId]);
  const ensureChromeThen = useCallback(
    async (then: () => void) => {
      // A live session means Chrome is already running — skip the probe.
      if (!browserSessionId) {
        if (chromeCheckInFlightRef.current) return;
        chromeCheckInFlightRef.current = true;
        try {
          const env = await browserApi.checkEnvStatus(resolvedAgentId);
          if (shouldJumpToChromeInstall(env)) {
            // Peer Chromium install is not tunneled — only nudge local install UX.
            if (bridgeConnectionId) {
              showConfirmModal(
                {
                  title: t("browserWorkspace.chromeMissingTitle"),
                  content: t("chat.remoteExpert.manageToast"),
                  okText: t("common.confirm"),
                  cancelText: t("common.cancel"),
                },
                { isMobile },
              );
              return;
            }
            if (enterpriseShell) {
              setBrowserSetupModalOpen(true);
              return;
            }
            showConfirmModal(
              {
                title: t("browserWorkspace.chromeMissingTitle"),
                content: t("browserWorkspace.chromeMissingJumpToInstall"),
                okText: t("common.confirm"),
                cancelText: t("common.cancel"),
                onOk: () => {
                  navigate(WORKBENCH_BROWSER_PATH);
                },
              },
              { isMobile },
            );
            return;
          }
        } catch {
          // Probe failed — keep the existing open-panel behavior.
        } finally {
          chromeCheckInFlightRef.current = false;
        }
      }
      then();
    },
    [
      browserSessionId,
      bridgeConnectionId,
      enterpriseShell,
      setBrowserSetupModalOpen,
      isMobile,
      navigate,
      resolvedAgentId,
      t,
    ],
  );

  const handleToggleBrowserPanel = useCallback(() => {
    if (browserSessionId) {
      // Active AI browser session: if the dock is already open on the local
      // browser, switch to Cloud instead of toggling the dock closed.
      if (
        dockOpen &&
        activeTabId === "browser" &&
        browserEngineMode === "local"
      ) {
        void ensureChromeThen(() => setBrowserEngineMode("cloud"));
        return;
      }
      void ensureChromeThen(() => {
        setBrowserEngineMode("cloud");
        toggleBrowserPanel();
      });
      return;
    }
    if (!hasEmbeddedBrowser || bridgeConnectionId) {
      void ensureChromeThen(() => {
        setBrowserEngineMode("cloud");
        toggleBrowserPanel();
      });
      return;
    }
    toggleBrowserPanel();
  }, [
    activeTabId,
    bridgeConnectionId,
    browserEngineMode,
    browserSessionId,
    dockOpen,
    ensureChromeThen,
    hasEmbeddedBrowser,
    toggleBrowserPanel,
  ]);

  const handleOpenBrowserTab = useCallback(() => {
    if (hasEmbeddedBrowser && !bridgeConnectionId) {
      openBrowserTab();
      return;
    }
    void ensureChromeThen(() => {
      setBrowserEngineMode("cloud");
      openBrowserTab();
    });
  }, [
    bridgeConnectionId,
    ensureChromeThen,
    hasEmbeddedBrowser,
    openBrowserTab,
  ]);

  const handleOpenCloudBrowserTab = useCallback(() => {
    void ensureChromeThen(() => {
      setBrowserEngineMode("cloud");
      openBrowserTab();
    });
  }, [ensureChromeThen, openBrowserTab]);

  const handleBrowserEngineModeChange = useCallback(
    (next: BrowserEngineMode) => {
      if (next === "local") {
        setBrowserEngineMode("local");
        return;
      }
      void ensureChromeThen(() => setBrowserEngineMode("cloud"));
    },
    [ensureChromeThen],
  );

  const handleBrowserElementPicked = useCallback(
    (element: DesktopEmbeddedBrowserPickedElement) => {
      const snippet = formatPickedElementPrompt(element, t);
      const screenshotFile = element.screenshotDataUrl
        ? dataUrlToPngFile(element.screenshotDataUrl)
        : null;
      chatInputRef.current?.appendPickedElement(
        snippet,
        screenshotFile ? [screenshotFile] : undefined,
      );
      antMessage.success(
        t(
          "enterpriseShell.browser.pickedToast",
          "已将元素标注与截图填入输入框",
        ),
      );
    },
    [t, chatInputRef],
  );

  return {
    bridgeConnectionId,
    browserEngineMode,
    handleToggleBrowserPanel,
    handleOpenBrowserTab,
    handleOpenCloudBrowserTab,
    handleBrowserEngineModeChange,
    handleBrowserElementPicked,
  };
}
