import { useCallback, useEffect, useRef, useState } from "react";
import type { PanelMode } from "@/components/BrowserWorkspace";
import {
  agentIdFromWorkspacePath,
  canonicalizeDockFilePath,
  dockFileTabId,
  isHostAbsolutePath,
  normalizeDockFilePath,
} from "../utils/dockFilePath";
import type { KnowledgeCitation } from "@/utils/parseKnowledgeCitations";
import { dockKnowledgeTabId } from "../utils/dockKnowledgeTabId";
import { dockToolUiTabId } from "../utils/dockToolUiTabId";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";

export type PanelSizes = { rightWidth: number; bottomHeight: number };

const PANEL_MODE_KEY = "octop:chat-dock:mode";
const PANEL_SIZE_KEY = "octop:chat-dock:size";
/** Legacy keys — read once for migration. */
const LEGACY_FILE_MODE_KEY = "octop:file-panel:mode";
const LEGACY_BROWSER_MODE_KEY = "octop:browser-panel:mode";
const LEGACY_FILE_SIZE_KEY = "octop:file-panel:size";
const LEGACY_BROWSER_SIZE_KEY = "octop:browser-panel:size";

export type DockTab =
  | { id: "launcher"; kind: "launcher" }
  | { id: "files"; kind: "files" }
  | { id: "workspace"; kind: "workspace" }
  | { id: "browser"; kind: "browser" }
  | { id: "terminal"; kind: "terminal" }
  | { id: "phone"; kind: "phone" }
  | { id: "desktop"; kind: "desktop" }
  | { id: "trajectory"; kind: "trajectory" }
  | { id: string; kind: "file"; path: string; agentId?: string }
  | { id: "git"; kind: "git"; focusPath?: string; focusSeq?: number }
  | { id: "gitHistory"; kind: "gitHistory" }
  | {
      id: string;
      kind: "turnDiff";
      agentId: string;
      threadId: string;
      messageId: string;
      path: string;
      displayPath: string;
    }
  | {
      id: string;
      kind: "knowledge";
      citation: KnowledgeCitation;
    }
  | {
      id: string;
      kind: "toolUi";
      callId: string;
      title?: string;
      toolName?: string;
    };

export type DockTabId = DockTab["id"];

/** Host-scoped tabs preserved across expert switches in enterprise desktop mode. */
const ENTERPRISE_GLOBAL_DOCK_KINDS = new Set<DockTab["kind"]>([
  "browser",
  "terminal",
  "phone",
  "desktop",
  "launcher",
]);

/** Drop retired dock tabs (pre-drawer trajectory) if they appear in stored lists. */
export function ensureNoTrajectoryTab<T extends { kind: string }>(
  tabs: readonly T[],
): T[] {
  return tabs.filter((t) => t.kind !== "trajectory");
}
function loadPanelMode(): PanelMode {
  try {
    const saved = localStorage.getItem(PANEL_MODE_KEY);
    if (saved === "bottom" || saved === "right" || saved === "popup") {
      return saved;
    }
    for (const key of [LEGACY_FILE_MODE_KEY, LEGACY_BROWSER_MODE_KEY]) {
      const legacy = localStorage.getItem(key);
      if (legacy === "bottom" || legacy === "right" || legacy === "popup") {
        return legacy;
      }
    }
  } catch {
    /* ignore */
  }
  return "right";
}

function loadPanelSizes(): PanelSizes {
  try {
    const saved = localStorage.getItem(PANEL_SIZE_KEY);
    if (saved) {
      return JSON.parse(saved) as PanelSizes;
    }
    for (const key of [LEGACY_FILE_SIZE_KEY, LEGACY_BROWSER_SIZE_KEY]) {
      const legacy = localStorage.getItem(key);
      if (legacy) {
        return JSON.parse(legacy) as PanelSizes;
      }
    }
  } catch {
    /* ignore */
  }
  return { rightWidth: 560, bottomHeight: 380 };
}

function persistPanelSizes(sizes: PanelSizes) {
  try {
    localStorage.setItem(PANEL_SIZE_KEY, JSON.stringify(sizes));
  } catch {
    /* ignore */
  }
}

function ensureFilesTab(tabs: DockTab[]): DockTab[] {
  if (tabs.some((t) => t.id === "files")) return tabs;
  return [{ id: "files", kind: "files" }, ...tabs];
}

function fallbackActiveId(
  tabs: DockTab[],
  closedId: DockTabId,
  prevActive: DockTabId | null,
): DockTabId | null {
  if (tabs.length === 0) return null;
  if (prevActive !== closedId && tabs.some((t) => t.id === prevActive)) {
    return prevActive;
  }
  if (tabs.some((t) => t.id === "files")) return "files";
  return tabs[tabs.length - 1]?.id ?? null;
}

/**
 * Shared chat dock with tabbed file list / file viewers / browser / terminal.
 */
export function useChatDockPanel(isMobile: boolean, agentId?: string | null) {
  const [dockOpen, setDockOpen] = useState(false);
  const [dockMode, setDockMode] = useState<PanelMode>(loadPanelMode);
  const [openTabs, setOpenTabs] = useState<DockTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<DockTabId | null>(null);
  const [panelSizes, setPanelSizes] = useState(loadPanelSizes);
  const commitPanelSize = useCallback(
    (direction: "horizontal" | "vertical", size: number) => {
      setPanelSizes((prev) => {
        const next =
          direction === "horizontal"
            ? { ...prev, rightWidth: size }
            : { ...prev, bottomHeight: size };
        persistPanelSizes(next);
        return next;
      });
    },
    [],
  );

  // File paths and workspace panels are agent-scoped. Only wipe tabs when
  // switching between two real agents (ignore null ↔ id first-paint races).
  // In enterprise desktop mode, host-scoped tools (browser, terminal, phone,
  // desktop, launcher) live exclusively in the right extension dock, so keep
  // them open across expert switches while dropping agent-scoped tabs.
  const prevAgentIdRef = useRef(agentId);
  useEffect(() => {
    const prev = prevAgentIdRef.current;
    prevAgentIdRef.current = agentId;
    if (prev == null || agentId == null || prev === agentId) return;
    if (isEnterpriseDesktopShell()) {
      setOpenTabs((tabs) => {
        const kept = tabs.filter((t) =>
          ENTERPRISE_GLOBAL_DOCK_KINDS.has(t.kind),
        );
        if (kept.length === 0) {
          setDockOpen(false);
          setActiveTabId(null);
        } else {
          setActiveTabId((current) =>
            current && kept.some((t) => t.id === current)
              ? current
              : (kept[0]?.id ?? null),
          );
        }
        return kept;
      });
      return;
    }
    setDockOpen(false);
    setOpenTabs([]);
    setActiveTabId(null);
  }, [agentId]);

  const openDock = useCallback(() => {
    setDockOpen(true);
    if (isMobile) {
      setDockMode("bottom");
    }
  }, [isMobile]);

  const handleClose = useCallback(() => {
    setDockOpen(false);
    // Closing the dock restores tool UIs to the message stream.
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.kind !== "toolUi");
      setActiveTabId((current) => {
        if (current == null) return null;
        if (next.some((t) => t.id === current)) return current;
        return next[0]?.id ?? null;
      });
      return next;
    });
  }, []);

  const openFileList = useCallback(() => {
    setOpenTabs((prev) => ensureFilesTab(prev));
    setActiveTabId("files");
    openDock();
  }, [openDock]);

  const openFileAt = useCallback(
    (path?: string | null, fileAgentId?: string | null) => {
      if (!path?.trim()) {
        openFileList();
        return;
      }
      // Prefer agents/<id>/ when the path names a workspace; otherwise the
      // caller/room host. Team dispatch writes to the host, so chat passes
      // the room agent — not the speaking member.
      const pathAgent = agentIdFromWorkspacePath(path);
      const ownerId =
        (pathAgent || fileAgentId || agentId || "").trim() || null;
      const hostAbs = normalizeDockFilePath(path);
      // Keep host-absolute tool paths. Collapsing ``~/.octop/agents/<id>/…`` to a
      // relative key breaks virtual ``root_dir`` nests (bytes live under
      // ``{root}/Users/…/.octop/agents/<id>/…``, not the real agent home).
      const tabPath = isHostAbsolutePath(hostAbs)
        ? hostAbs
        : canonicalizeDockFilePath(path, ownerId);
      if (!tabPath) {
        openFileList();
        return;
      }
      const id = dockFileTabId(tabPath, ownerId);
      setOpenTabs((prev) => {
        if (prev.some((t) => t.id === id)) return prev;
        return [
          ...prev,
          {
            id,
            kind: "file" as const,
            path: tabPath,
            ...(ownerId ? { agentId: ownerId } : {}),
          },
        ];
      });
      setActiveTabId(id);
      openDock();
    },
    [agentId, openDock, openFileList],
  );

  const openLauncherTab = useCallback(() => {
    setOpenTabs((prev) => {
      if (prev.some((t) => t.id === "launcher")) return prev;
      return [...prev, { id: "launcher", kind: "launcher" as const }];
    });
    setActiveTabId("launcher");
    openDock();
  }, [openDock]);

  const openWorkspaceTab = useCallback(() => {
    setOpenTabs((prev) => {
      const cleaned = prev.filter((t) => t.id !== "launcher");
      if (cleaned.some((t) => t.id === "workspace")) return cleaned;
      return [...cleaned, { id: "workspace", kind: "workspace" }];
    });
    setActiveTabId("workspace");
    openDock();
  }, [openDock]);

  const openBrowserTab = useCallback(() => {
    setOpenTabs((prev) => {
      const cleaned = prev.filter((t) => t.id !== "launcher");
      if (cleaned.some((t) => t.id === "browser")) return cleaned;
      return [...cleaned, { id: "browser", kind: "browser" }];
    });
    setActiveTabId("browser");
    openDock();
  }, [openDock]);

  const openTerminalTab = useCallback(() => {
    setOpenTabs((prev) => {
      const cleaned = prev.filter((t) => t.id !== "launcher");
      if (cleaned.some((t) => t.id === "terminal")) return cleaned;
      return [...cleaned, { id: "terminal", kind: "terminal" }];
    });
    setActiveTabId("terminal");
    openDock();
  }, [openDock]);

  const openPhoneTab = useCallback(() => {
    setOpenTabs((prev) => {
      const cleaned = prev.filter((t) => t.id !== "launcher");
      if (cleaned.some((t) => t.id === "phone")) return cleaned;
      return [...cleaned, { id: "phone", kind: "phone" as const }];
    });
    setActiveTabId("phone");
    openDock();
  }, [openDock]);

  const openDesktopTab = useCallback(() => {
    setOpenTabs((prev) => {
      const cleaned = prev.filter((t) => t.id !== "launcher");
      if (cleaned.some((t) => t.id === "desktop")) return cleaned;
      return [...cleaned, { id: "desktop", kind: "desktop" as const }];
    });
    setActiveTabId("desktop");
    openDock();
  }, [openDock]);

  const openTrajectoryTab = useCallback(() => {
    setOpenTabs((prev) => {
      if (prev.some((t) => t.id === "trajectory")) return prev;
      return [...prev, { id: "trajectory", kind: "trajectory" }];
    });
    setActiveTabId("trajectory");
    openDock();
  }, [openDock]);

  const openGitTab = useCallback(
    (focusPath?: string) => {
      const focus = focusPath?.trim() || undefined;
      setOpenTabs((prev) => {
        const existing = prev.find(
          (t): t is Extract<DockTab, { kind: "git" }> => t.kind === "git",
        );
        if (existing) {
          if (!focus) return prev;
          // Bump focusSeq so the panel re-selects the file even when the
          // path repeats.
          return prev.map((t) =>
            t.id === "git"
              ? {
                  ...t,
                  focusPath: focus,
                  focusSeq: (existing.focusSeq ?? 0) + 1,
                }
              : t,
          );
        }
        return [
          ...prev,
          { id: "git", kind: "git" as const, focusPath: focus, focusSeq: 1 },
        ];
      });
      setActiveTabId("git");
      openDock();
    },
    [openDock],
  );

  const openGitHistoryTab = useCallback(() => {
    setOpenTabs((prev) => {
      if (prev.some((t) => t.id === "gitHistory")) return prev;
      return [...prev, { id: "gitHistory", kind: "gitHistory" as const }];
    });
    setActiveTabId("gitHistory");
    openDock();
  }, [openDock]);

  const openTurnDiffTab = useCallback(
    (
      agentId: string,
      threadId: string,
      messageId: string,
      path: string,
      displayPath?: string,
    ) => {
      const target = path.trim();
      if (!target) return;
      const id = `turndiff:${messageId}:${target}`;
      setOpenTabs((prev) => {
        if (prev.some((t) => t.id === id)) return prev;
        return [
          ...prev,
          {
            id,
            kind: "turnDiff" as const,
            agentId,
            threadId,
            messageId,
            path: target,
            displayPath: displayPath?.trim() || target,
          },
        ];
      });
      setActiveTabId(id);
      openDock();
    },
    [openDock],
  );

  const openKnowledgeCitation = useCallback(
    (citation: KnowledgeCitation) => {
      const kbId = citation.kbId?.trim();
      const docId = citation.docId?.trim();
      if (!kbId || !docId) return;
      const id = dockKnowledgeTabId(kbId, docId);
      setOpenTabs((prev) => {
        const existing = prev.find((t) => t.id === id);
        if (existing?.kind === "knowledge") {
          return prev.map((t) => (t.id === id ? { ...t, citation } : t));
        }
        if (existing) return prev;
        return [...prev, { id, kind: "knowledge" as const, citation }];
      });
      setActiveTabId(id);
      openDock();
    },
    [openDock],
  );

  const openToolUiTab = useCallback(
    (opts: { callId: string; title?: string; toolName?: string }) => {
      const callId = opts.callId?.trim();
      if (!callId) return;
      const id = dockToolUiTabId(callId);
      setOpenTabs((prev) => {
        if (prev.some((t) => t.id === id)) return prev;
        return [
          ...prev,
          {
            id,
            kind: "toolUi" as const,
            callId,
            title: opts.title,
            toolName: opts.toolName,
          },
        ];
      });
      setActiveTabId(id);
      openDock();
    },
    [openDock],
  );

  const focusToolUiTab = useCallback(
    (callId: string) => {
      const id = dockToolUiTabId(callId);
      setActiveTabId(id);
      openDock();
    },
    [openDock],
  );

  /** Toggle dock open/closed around a dedicated tab. */
  const toggleDockTab = useCallback(
    (
      tab: Extract<
        DockTab,
        { kind: "browser" | "terminal" | "workspace" | "trajectory" }
      >,
    ) => {
      setDockOpen((prevOpen) => {
        if (prevOpen && activeTabId === tab.id) {
          return false;
        }
        setOpenTabs((prev) => {
          if (prev.some((t) => t.id === tab.id)) return prev;
          return [...prev, tab];
        });
        setActiveTabId(tab.id);
        return true;
      });
      if (isMobile) {
        setDockMode("bottom");
      }
    },
    [activeTabId, isMobile],
  );

  const toggleWorkspacePanel = useCallback(() => {
    toggleDockTab({ id: "workspace", kind: "workspace" });
  }, [toggleDockTab]);

  /** Corner control: open the launcher (enterprise) / workspace, or close whatever dock is showing. */
  const toggleSidePanel = useCallback(() => {
    if (dockOpen) {
      handleClose();
      return;
    }
    if (isEnterpriseDesktopShell()) {
      if (openTabs.length > 0) {
        openDock();
      } else {
        openLauncherTab();
      }
      return;
    }
    openWorkspaceTab();
  }, [
    dockOpen,
    handleClose,
    openDock,
    openLauncherTab,
    openTabs.length,
    openWorkspaceTab,
  ]);

  const toggleBrowserPanel = useCallback(() => {
    toggleDockTab({ id: "browser", kind: "browser" });
  }, [toggleDockTab]);

  const toggleTerminalPanel = useCallback(() => {
    toggleDockTab({ id: "terminal", kind: "terminal" });
  }, [toggleDockTab]);

  const toggleTrajectoryPanel = useCallback(() => {
    toggleDockTab({ id: "trajectory", kind: "trajectory" });
  }, [toggleDockTab]);

  const closeTab = useCallback((id: DockTabId) => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.id !== id);
      setActiveTabId((current) => {
        const nextActive = fallbackActiveId(next, id, current);
        if (next.length === 0) {
          setDockOpen(false);
        }
        return nextActive;
      });
      return next;
    });
  }, []);

  const setActiveTab = useCallback((id: DockTabId) => {
    setActiveTabId(id);
    setDockOpen(true);
  }, []);

  const handleModeChange = useCallback(
    (mode: PanelMode) => {
      if (isMobile && mode === "right") {
        setDockMode("bottom");
        return;
      }
      setDockMode(mode);
    },
    [isMobile],
  );

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_MODE_KEY, dockMode);
    } catch {
      /* ignore */
    }
  }, [dockMode]);

  const activeTab =
    openTabs.find((t) => t.id === activeTabId) ?? openTabs[0] ?? null;
  const filePath = activeTab?.kind === "file" ? activeTab.path : null;

  return {
    dockOpen,
    dockMode,
    filePath,
    openTabs,
    activeTabId,
    activeTab,
    panelSizes,
    commitPanelSize,
    handleClose,
    handleModeChange,
    openFileAt,
    openFileList,
    openKnowledgeCitation,
    openLauncherTab,
    openWorkspaceTab,
    toggleWorkspacePanel,
    toggleSidePanel,
    openBrowserTab,
    toggleBrowserPanel,
    openTerminalTab,
    toggleTerminalPanel,
    openPhoneTab,
    openDesktopTab,
    openTrajectoryTab,
    toggleTrajectoryPanel,
    openGitTab,
    openGitHistoryTab,
    openTurnDiffTab,
    openToolUiTab,
    focusToolUiTab,
    closeTab,
    setActiveTab,
  };
}
