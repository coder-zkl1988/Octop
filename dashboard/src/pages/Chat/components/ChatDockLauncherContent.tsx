import {
  FilePen,
  FolderOpen,
  GitBranch,
  Globe,
  Monitor,
  Smartphone,
  Terminal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ChatDockAddTabHandlers } from "./ChatDockPanel";
import styles from "./ChatDockLauncherContent.module.less";

interface ChatDockLauncherContentProps {
  addTab?: ChatDockAddTabHandlers;
}

/**
 * WorkBuddy-style "新标签页" launcher inside the right extension panel,
 * exposing Browser, Workspace Files, Terminal, Phone, Remote Desktop, and Git.
 */
export default function ChatDockLauncherContent({
  addTab,
}: ChatDockLauncherContentProps) {
  const { t } = useTranslation();

  const actions = [
    addTab?.onOpenBrowser
      ? {
          key: "browser",
          label: t("enterpriseShell.dock.openBrowser", "打开浏览器"),
          icon: Globe,
          onClick: addTab.onOpenBrowser,
          disabled: false,
        }
      : null,
    addTab?.onOpenWorkspace
      ? {
          key: "workspace",
          label: t("enterpriseShell.dock.openFolder", "查看文件夹"),
          icon: FolderOpen,
          onClick: addTab.onOpenWorkspace,
          disabled: Boolean(addTab.workspaceDisabled),
          title: addTab.workspaceDisabled
            ? addTab.workspaceDisabledHint
            : undefined,
        }
      : null,
    addTab?.onOpenTerminal
      ? {
          key: "terminal",
          label: t("enterpriseShell.dock.openTerminal", "打开终端"),
          icon: Terminal,
          onClick: addTab.onOpenTerminal,
          disabled: false,
        }
      : null,
    addTab?.onOpenPhone
      ? {
          key: "phone",
          label: t("enterpriseShell.dock.openPhone", "连接手机"),
          icon: Smartphone,
          onClick: addTab.onOpenPhone,
          disabled: false,
        }
      : null,
    addTab?.onOpenDesktop
      ? {
          key: "desktop",
          label: t("enterpriseShell.dock.openDesktop", "远程桌面"),
          icon: Monitor,
          onClick: addTab.onOpenDesktop,
          disabled: false,
        }
      : null,
    addTab?.onOpenFiles
      ? {
          key: "files",
          label: t("chat.dockFileList", "文件变更"),
          icon: FilePen,
          onClick: addTab.onOpenFiles,
          disabled: false,
        }
      : null,
    addTab?.onOpenGit
      ? {
          key: "git",
          label: t("git.title", "Git 变更"),
          icon: GitBranch,
          onClick: addTab.onOpenGit,
          disabled: false,
        }
      : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);

  return (
    <div className={styles.wrap}>
      <div className={styles.list}>
        {actions.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              className={styles.row}
              disabled={item.disabled}
              title={item.title}
              onClick={item.onClick}
            >
              <Icon size={16} strokeWidth={1.8} className={styles.icon} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
