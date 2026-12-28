import type { PanelMode } from "@/components/BrowserWorkspace";
import type { DisplayEnvironment } from "@/api/types/browser";
import type { DockTab, DockTabId } from "../hooks/useChatDockPanel";
import ChatDockPanel, { type ChatDockAddTabHandlers } from "./ChatDockPanel";

import type { BrowserEngineMode } from "./UnifiedBrowserPanel";
import type { DesktopEmbeddedBrowserPickedElement } from "@/utils/desktopBridge";

interface ChatDockPanelsProps {
  isMobile: boolean;
  dockOpen: boolean;
  dockMode: PanelMode;
  agentId: string;
  filePaths: Array<string | { path: string; agentId?: string }>;
  agentNameById?: Record<string, string>;
  openTabs: DockTab[];
  activeTabId: DockTabId | null;
  onSelectTab: (id: DockTabId) => void;
  onCloseTab: (id: DockTabId) => void;
  onOpenFile: (path: string, agentId?: string | null) => void;
  onOpenGitHistory?: () => void;
  browserEnvironment: DisplayEnvironment;
  browserEngineMode?: BrowserEngineMode;
  onBrowserEngineModeChange?: (mode: BrowserEngineMode) => void;
  onBrowserElementPicked?: (
    element: DesktopEmbeddedBrowserPickedElement,
  ) => void;
  bridgeConnectionId?: string | null;
  threadId?: string | null;
  isStreamingTurn?: boolean;
  onModeChange: (mode: PanelMode) => void;
  onClose: () => void;
  addTab?: ChatDockAddTabHandlers;
}

/**
 * Single chat dock host (file list / files / browser / terminal).
 *
 * One React tree for all layout modes so switching bottom ↔ right ↔ popup
 * does not remount TerminalPage / BrowserWorkspace. Placement is CSS/flex on
 * the chat page; popup geometry stays inside ChatDockPanelShell.
 *
 * Like Workbench keep-alive: once tabs exist, the panel stays mounted while
 * the dock is closed (display:none) so sessions are reused.
 */
export default function ChatDockPanels({
  isMobile,
  dockOpen,
  dockMode,
  agentId,
  filePaths,
  agentNameById,
  openTabs,
  activeTabId,
  onSelectTab,
  onCloseTab,
  onOpenFile,
  onOpenGitHistory,
  browserEnvironment,
  browserEngineMode,
  onBrowserEngineModeChange,
  onBrowserElementPicked,
  bridgeConnectionId = null,
  threadId = null,
  isStreamingTurn = false,
  onModeChange,
  onClose,
  addTab,
}: ChatDockPanelsProps) {
  const keepAlive = openTabs.length > 0;
  const visible = dockOpen && keepAlive;
  const effectiveMode: PanelMode =
    dockMode === "right" && isMobile ? "popup" : dockMode;

  if (!keepAlive) {
    return null;
  }

  const panel = (
    <ChatDockPanel
      mode={effectiveMode}
      onModeChange={onModeChange}
      onClose={onClose}
      agentId={agentId}
      filePaths={filePaths}
      agentNameById={agentNameById}
      openTabs={openTabs}
      activeTabId={activeTabId}
      onSelectTab={onSelectTab}
      onCloseTab={onCloseTab}
      onOpenFile={onOpenFile}
      onOpenGitHistory={onOpenGitHistory}
      browserEnvironment={browserEnvironment}
      browserEngineMode={browserEngineMode}
      onBrowserEngineModeChange={onBrowserEngineModeChange}
      onBrowserElementPicked={onBrowserElementPicked}
      bridgeConnectionId={bridgeConnectionId}
      threadId={threadId}
      isStreamingTurn={isStreamingTurn}
      surfaceVisible={visible}
      addTab={addTab}
    />
  );

  return (
    <div
      style={{ display: visible ? "contents" : "none" }}
      aria-hidden={!visible}
    >
      {panel}
    </div>
  );
}
