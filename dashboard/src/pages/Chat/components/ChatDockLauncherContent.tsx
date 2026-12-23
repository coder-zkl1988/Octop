import {
  ArrowUpRight,
  FilePen,
  FolderOpen,
  GitBranch,
  Globe,
  Monitor,
  Smartphone,
  Terminal,
} from "lucide-react";
import cx from "classnames";
import { useTranslation } from "react-i18next";
import type { ChatDockAddTabHandlers } from "./ChatDockPanel";
import styles from "./ChatDockLauncherContent.module.less";

interface ChatDockLauncherContentProps {
  addTab?: ChatDockAddTabHandlers;
}

type Tone =
  | "indigo"
  | "amber"
  | "slate"
  | "violet"
  | "sky"
  | "emerald"
  | "rose";

interface LauncherAction {
  key: string;
  label: string;
  description: string;
  icon: typeof Globe;
  tone: Tone;
  onClick: () => void;
  disabled: boolean;
  title?: string;
}

/**
 * WorkBuddy-style "新标签页" card-grid launcher inside the right extension panel,
 * exposing Browser, Workspace Files, Terminal, Phone, Remote Desktop, Artifacts, and Git.
 */
export default function ChatDockLauncherContent({
  addTab,
}: ChatDockLauncherContentProps) {
  const { t } = useTranslation();

  const rawActions: Array<LauncherAction | null> = [
    addTab?.onOpenBrowser
      ? {
          key: "browser",
          label: t("enterpriseShell.dock.openBrowser", "打开浏览器"),
          description: t(
            "enterpriseShell.dock.openBrowserDesc",
            "预览网页、调试界面与标注元素",
          ),
          icon: Globe,
          tone: "indigo" as const,
          onClick: addTab.onOpenBrowser,
          disabled: false,
        }
      : null,
    addTab?.onOpenWorkspace
      ? {
          key: "workspace",
          label: t("enterpriseShell.dock.openFolder", "查看文件夹"),
          description: t(
            "enterpriseShell.dock.openFolderDesc",
            "浏览与预览当前工作区文件",
          ),
          icon: FolderOpen,
          tone: "amber" as const,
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
          description: t(
            "enterpriseShell.dock.openTerminalDesc",
            "在工作区执行命令与查看输出",
          ),
          icon: Terminal,
          tone: "slate" as const,
          onClick: addTab.onOpenTerminal,
          disabled: false,
        }
      : null,
    addTab?.onOpenPhone
      ? {
          key: "phone",
          label: t("enterpriseShell.dock.openPhone", "连接手机"),
          description: t(
            "enterpriseShell.dock.openPhoneDesc",
            "扫码配对真机、投屏与辅助操作",
          ),
          icon: Smartphone,
          tone: "violet" as const,
          onClick: addTab.onOpenPhone,
          disabled: false,
        }
      : null,
    addTab?.onOpenDesktop
      ? {
          key: "desktop",
          label: t("enterpriseShell.dock.openDesktop", "远程桌面"),
          description: t(
            "enterpriseShell.dock.openDesktopDesc",
            "查看远程桌面画面并人工接管",
          ),
          icon: Monitor,
          tone: "sky" as const,
          onClick: addTab.onOpenDesktop,
          disabled: false,
        }
      : null,
    addTab?.onOpenFiles
      ? {
          key: "files",
          label: t("chat.dockFileList", "制品"),
          description: t(
            "enterpriseShell.dock.openFilesDesc",
            "查看本轮对话生成与修改的文件",
          ),
          icon: FilePen,
          tone: "emerald" as const,
          onClick: addTab.onOpenFiles,
          disabled: false,
        }
      : null,
    addTab?.onOpenGit
      ? {
          key: "git",
          label: t("git.title", "Git"),
          description: t(
            "enterpriseShell.dock.openGitDesc",
            "查看代码改动、差异与提交记录",
          ),
          icon: GitBranch,
          tone: "rose" as const,
          onClick: addTab.onOpenGit,
          disabled: false,
        }
      : null,
  ];
  const actions = rawActions.filter(
    (item): item is LauncherAction => item !== null,
  );

  return (
    <div className={styles.wrap}>
      <div className={styles.inner}>
        <div className={styles.header}>
          <div className={styles.heading}>
            {t("enterpriseShell.dock.launcherTitle", "扩展工作台")}
          </div>
          <div className={styles.subheading}>
            {t(
              "enterpriseShell.dock.launcherSubtitle",
              "选择工具在右侧面板打开，边对话边操作",
            )}
          </div>
        </div>
        <div className={styles.grid}>
          {actions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                className={styles.card}
                disabled={item.disabled}
                title={item.title}
                onClick={item.onClick}
              >
                <div className={styles.cardTop}>
                  <span
                    className={cx(styles.iconBox, styles[`tone_${item.tone}`])}
                    aria-hidden
                  >
                    <Icon size={18} strokeWidth={1.85} />
                  </span>
                  <ArrowUpRight
                    size={15}
                    strokeWidth={1.8}
                    className={styles.arrow}
                    aria-hidden
                  />
                </div>
                <div className={styles.cardTitle}>{item.label}</div>
                <div className={styles.cardDesc}>{item.description}</div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
