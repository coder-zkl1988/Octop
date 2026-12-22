import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dropdown, Input, Modal, type MenuProps } from "antd";
import cx from "classnames";
import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Folder,
  MessageSquarePlus,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { message } from "@/utils/antdMessage";
import {
  projectsApi,
  type Project,
  type ProjectThread,
} from "../../../api/modules/projects";
import { relativeTimeLabel } from "../../../enterprise/relativeTime";
import { apiErrorMessage } from "../../../utils/apiError";
import { formatThreadTitle } from "../utils/threadTitle";
import NewProjectModal from "./NewProjectModal";
import {
  deleteProject,
  setDraftProjectId,
  updateProject,
  useProjectStore,
} from "./projectStore";
import styles from "../index.module.less";

interface ProjectNavSectionProps {
  activeThreadId: string | null;
  activeAgentId: string | null;
  hidden?: boolean;
  onActiveVisibleChange?: (visible: boolean) => void;
  /** Experts this user can open; conversations on others are hidden. */
  visibleAgentIds: ReadonlySet<string>;
  onSelect: (threadId: string, agentId: string) => void;
  /** Start a new conversation with this expert (filed by the draft group). */
  onNewChat: (agentId: string) => void;
}

/**
 * Tabby sidebar "分组": the user's groups, each listing its conversations
 * across experts. An open group takes selection priority over Recents.
 */
export default function ProjectNavSection({
  activeThreadId,
  activeAgentId,
  hidden,
  onActiveVisibleChange,
  visibleAgentIds,
  onSelect,
  onNewChat,
}: ProjectNavSectionProps) {
  const { t } = useTranslation();
  const { projects, threadsVersion } = useProjectStore();
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [threads, setThreads] = useState<Record<string, ProjectThread[]>>({});
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<Project | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Wait for the actual row before taking the highlight from Recents.
  const activeGroup =
    activeAgentId && visibleAgentIds.has(activeAgentId)
      ? projects.find(
          ({ project_id }) =>
            expanded.has(project_id) &&
            threads[project_id]?.some(
              (row) =>
                row.thread_id === activeThreadId &&
                row.agent_id === activeAgentId,
            ),
        )?.project_id
      : undefined;
  useLayoutEffect(() => {
    onActiveVisibleChange?.(Boolean(activeGroup));
  }, [activeGroup, onActiveVisibleChange]);

  const loadThreads = useCallback((projectId: string) => {
    projectsApi
      .threads(projectId)
      .then((rows) => setThreads((prev) => ({ ...prev, [projectId]: rows })))
      .catch(() => undefined);
  }, []);

  // Refresh open groups whenever a conversation joins or leaves one.
  useEffect(() => {
    expanded.forEach((projectId) => loadThreads(projectId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadsVersion, loadThreads]);

  const toggle = (projectId: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(projectId)) {
        next.delete(projectId);
      } else {
        next.add(projectId);
        loadThreads(projectId);
      }
      return next;
    });
  };

  const confirmDelete = (project: Project) => {
    Modal.confirm({
      title: t("chat.projects.delete"),
      content: t("chat.projects.deleteConfirm", { name: project.name }),
      okButtonProps: { danger: true },
      okText: t("common.delete"),
      cancelText: t("common.cancel"),
      onOk: async () => {
        try {
          await deleteProject(project.project_id);
        } catch (error) {
          message.error(
            apiErrorMessage(error, t("chat.projects.deleteFailed"), t),
          );
        }
      },
    });
  };

  const commitRename = async () => {
    const project = renaming;
    const name = renameValue.trim();
    setRenaming(null);
    if (!project || !name || name === project.name) return;
    try {
      await updateProject(project.project_id, { name });
    } catch (error) {
      message.error(apiErrorMessage(error, t("chat.projects.renameFailed"), t));
    }
  };

  const menuFor = (project: Project): MenuProps["items"] => [
    ...(activeAgentId
      ? [
          {
            key: "new",
            label: t("chat.projects.newChat"),
            icon: <MessageSquarePlus size={14} />,
            onClick: () => {
              setDraftProjectId(project.project_id);
              onNewChat(activeAgentId);
            },
          },
        ]
      : []),
    {
      key: "rename",
      label: t("chat.projects.rename"),
      icon: <Pencil size={14} />,
      onClick: () => {
        setRenameValue(project.name);
        setRenaming(project);
      },
    },
    {
      key: "delete",
      label: t("chat.projects.delete"),
      icon: <Trash2 size={14} />,
      danger: true,
      onClick: () => confirmDelete(project),
    },
  ];

  if (hidden) return null;
  return (
    <div className={styles.entRecentSection} data-testid="project-nav">
      <div className={cx(styles.entSectionLabel, styles.projectNavLabel)}>
        <span>{t("enterpriseShell.sidebar.groups", "分组")}</span>
        <button
          type="button"
          className={styles.projectNavAdd}
          aria-label={t("chat.projects.new")}
          title={t("chat.projects.new")}
          onClick={() => setCreating(true)}
        >
          <Plus size={14} aria-hidden />
        </button>
      </div>
      <div className={styles.entRecentList}>
        {projects.map((project) => {
          const open = expanded.has(project.project_id);
          const rows = (threads[project.project_id] ?? []).filter((row) =>
            visibleAgentIds.has(row.agent_id),
          );
          return (
            <div key={project.project_id}>
              {renaming?.project_id === project.project_id ? (
                <Input
                  autoFocus
                  size="small"
                  maxLength={60}
                  value={renameValue}
                  onChange={(event) => setRenameValue(event.target.value)}
                  onPressEnter={() => void commitRename()}
                  onBlur={() => void commitRename()}
                  aria-label={t("chat.projects.rename")}
                />
              ) : (
                <div
                  role="button"
                  tabIndex={0}
                  className={cx(styles.entRecentRow, styles.projectNavRow)}
                  aria-expanded={open}
                  title={
                    project.folder
                      ? t("chat.projects.folderLinked", {
                          folder: project.folder,
                        })
                      : undefined
                  }
                  onClick={() => toggle(project.project_id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      toggle(project.project_id);
                    }
                  }}
                >
                  {open ? (
                    <ChevronDown size={14} aria-hidden />
                  ) : (
                    <ChevronRight size={14} aria-hidden />
                  )}
                  <Folder size={15} aria-hidden />
                  <span className={styles.entRecentTitle}>{project.name}</span>
                  <Dropdown
                    menu={{ items: menuFor(project) }}
                    trigger={["click"]}
                    placement="bottomRight"
                  >
                    <button
                      type="button"
                      className={styles.projectNavMore}
                      aria-label={t("common.more", "更多")}
                      onClick={(event) => event.stopPropagation()}
                    >
                      <Ellipsis size={14} aria-hidden />
                    </button>
                  </Dropdown>
                </div>
              )}
              {open ? (
                rows.length === 0 ? (
                  <div
                    className={cx(styles.entRecentEmpty, styles.projectNavNest)}
                  >
                    {t("chat.projects.sectionEmpty")}
                  </div>
                ) : (
                  rows.map((row) => {
                    const active =
                      project.project_id === activeGroup &&
                      row.thread_id === activeThreadId &&
                      row.agent_id === activeAgentId;
                    const ts = row.last_active || row.created_at;
                    return (
                      <button
                        key={row.thread_id}
                        type="button"
                        aria-current={active ? "page" : undefined}
                        className={cx(
                          styles.entRecentRow,
                          styles.projectNavNest,
                          active && styles.entRecentRowActive,
                        )}
                        onClick={() => onSelect(row.thread_id, row.agent_id)}
                      >
                        <span className={styles.entRecentTitle}>
                          {formatThreadTitle(row.title) ||
                            t("chat.projects.untitled")}
                        </span>
                        {ts > 0 ? (
                          <span className={styles.entRecentTime}>
                            {relativeTimeLabel(
                              t,
                              new Date(ts * 1000).toISOString(),
                            )}
                          </span>
                        ) : null}
                      </button>
                    );
                  })
                )
              ) : null}
            </div>
          );
        })}
      </div>
      <NewProjectModal
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={() => undefined}
      />
    </div>
  );
}
