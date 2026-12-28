import React, { useCallback, useMemo } from "react";
import { Dropdown, Tooltip } from "antd";
import type { MenuProps } from "antd";
import {
  Activity,
  Check,
  FilePen,
  FolderOpen,
  GitBranch,
  Globe,
  LayoutGrid,
  Monitor,
  Plus,
  Smartphone,
  Terminal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PanelMode } from "../../../components/BrowserWorkspace";
import { CHAT_DOCK_POPUP_MENU_Z } from "../../../components/BrowserWorkspace/ChatDockPanelShell";
import { getEmbeddedBrowserBridge } from "../../../utils/desktopBridge";
import type { DockTab } from "../hooks/useChatDockPanel";
import styles from "../index.module.less";

export type ChatDockAddTabHandlers = {
  onOpenLauncher?: () => void;
  onOpenWorkspace?: () => void;
  onOpenBrowser?: () => void;
  onOpenTerminal?: () => void;
  onOpenPhone?: () => void;
  onOpenDesktop?: () => void;
  onOpenFiles?: () => void;
  onOpenGit?: () => void;
  onOpenTrajectory?: () => void;
  workspaceDisabled?: boolean;
  workspaceDisabledHint?: string;
  trajectoryDisabled?: boolean;
  trajectoryDisabledHint?: string;
};

type AddTabKey =
  | "launcher"
  | "workspace"
  | "files"
  | "trajectory"
  | "browser"
  | "terminal"
  | "phone"
  | "desktop"
  | "git";

function hasOpenKind(tabs: readonly DockTab[], kind: DockTab["kind"]): boolean {
  return tabs.some((tab) => tab.kind === kind);
}

/** Title-bar + control: open dock tabs that the float rail normally exposes. */
export const DockAddTabButton: React.FC<{
  mode: PanelMode;
  addTab: ChatDockAddTabHandlers;
  openTabs: readonly DockTab[];
  menuOpen: boolean;
  onMenuOpenChange: (open: boolean) => void;
}> = ({ mode, addTab, openTabs, menuOpen, onMenuOpenChange }) => {
  const { t } = useTranslation();

  const items: MenuProps["items"] = useMemo(() => {
    const check = (kind: DockTab["kind"]) =>
      hasOpenKind(openTabs, kind) ? <Check size={14} /> : undefined;
    const next: NonNullable<MenuProps["items"]> = [];
    if (addTab.onOpenLauncher) {
      next.push({
        key: "launcher",
        label: t("enterpriseShell.dock.newTab", "新标签页"),
        icon: <LayoutGrid size={14} />,
        extra: check("launcher"),
      });
    }
    if (addTab.onOpenWorkspace) {
      next.push({
        key: "workspace",
        label: t("chat.openWorkspace", "工作区"),
        icon: <FolderOpen size={14} />,
        disabled: addTab.workspaceDisabled,
        title: addTab.workspaceDisabled
          ? addTab.workspaceDisabledHint
          : undefined,
        extra: check("workspace"),
      });
    }
    if (addTab.onOpenFiles) {
      next.push({
        key: "files",
        label: t("chat.dockFileList", "制品"),
        icon: <FilePen size={14} />,
        extra: check("files"),
      });
    }
    if (addTab.onOpenTrajectory) {
      next.push({
        key: "trajectory",
        label: t("chat.openTrajectory", "运行轨迹"),
        icon: <Activity size={14} />,
        disabled: addTab.trajectoryDisabled,
        title: addTab.trajectoryDisabled
          ? addTab.trajectoryDisabledHint
          : undefined,
        extra: check("trajectory"),
      });
    }
    if (addTab.onOpenBrowser) {
      next.push({
        key: "browser",
        label: getEmbeddedBrowserBridge()
          ? t("enterpriseShell.browser.tabTitle", "浏览器")
          : t("chat.remoteBrowserTitle", "远程浏览器"),
        icon: <Globe size={14} />,
        extra: check("browser"),
      });
    }
    if (addTab.onOpenTerminal) {
      next.push({
        key: "terminal",
        label: t("chat.dockTerminalTitle", "终端"),
        icon: <Terminal size={14} />,
        extra: check("terminal"),
      });
    }
    if (addTab.onOpenPhone) {
      next.push({
        key: "phone",
        label: t("enterpriseShell.dock.openPhone", "连接手机"),
        icon: <Smartphone size={14} />,
        extra: check("phone"),
      });
    }
    if (addTab.onOpenDesktop) {
      next.push({
        key: "desktop",
        label: t("enterpriseShell.dock.openDesktop", "远程桌面"),
        icon: <Monitor size={14} />,
        extra: check("desktop"),
      });
    }
    if (addTab.onOpenGit) {
      next.push({
        key: "git",
        label: t("git.title", "Git 变更"),
        icon: <GitBranch size={14} />,
        extra: check("git"),
      });
    }
    return next;
  }, [addTab, openTabs, t]);

  const onClick = useCallback<NonNullable<MenuProps["onClick"]>>(
    ({ key }) => {
      const openers: Record<AddTabKey, (() => void) | undefined> = {
        launcher: addTab.onOpenLauncher,
        workspace: addTab.onOpenWorkspace,
        files: addTab.onOpenFiles,
        trajectory: addTab.onOpenTrajectory,
        browser: addTab.onOpenBrowser,
        terminal: addTab.onOpenTerminal,
        phone: addTab.onOpenPhone,
        desktop: addTab.onOpenDesktop,
        git: addTab.onOpenGit,
      };
      openers[key as AddTabKey]?.();
    },
    [addTab],
  );

  if (!items?.length) return null;

  const label = t("chat.dockAddTab", "添加面板");

  return (
    <Dropdown
      menu={{ items, onClick }}
      trigger={["click"]}
      placement="bottomLeft"
      getPopupContainer={() => document.body}
      open={menuOpen}
      onOpenChange={onMenuOpenChange}
      overlayStyle={
        mode === "popup" ? { zIndex: CHAT_DOCK_POPUP_MENU_Z } : undefined
      }
    >
      <Tooltip title={label}>
        <button
          type="button"
          className={styles.dockTabAdd}
          onPointerDown={(e) => e.stopPropagation()}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
        >
          <Plus size={14} strokeWidth={2} />
        </button>
      </Tooltip>
    </Dropdown>
  );
};
