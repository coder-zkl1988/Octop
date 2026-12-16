import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Popover, Tooltip } from "antd";
import cx from "classnames";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Folder,
  FolderPlus,
  FolderX,
  Search,
} from "lucide-react";
import { message } from "@/utils/antdMessage";
import { octopThreadsApi } from "../../../api/modules/octopThreads";
import { apiErrorMessage } from "../../../utils/apiError";
import { patchStoredSession } from "../hooks/useSessions";
import NewProjectModal, { pickLocalFolder } from "./NewProjectModal";
import {
  createProject,
  folderName,
  notifyProjectThreadsChanged,
  setDraftProjectId,
  touchProject,
  uniqueProjectName,
  useProjectStore,
} from "./projectStore";
import styles from "../index.module.less";

interface ProjectChipProps {
  agentId: string;
  /** Saved conversation; null while the chat is still a draft. */
  threadId: string | null;
  /** Group of the saved conversation. */
  projectId?: string | null;
  /** Only the owner files a conversation. */
  owned?: boolean;
}

function samePath(a: string, b: string): boolean {
  const norm = (value: string) =>
    value.trim().replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  return norm(a) === norm(b);
}

/**
 * Composer tray chip (WorkBuddy "选择分组"): file this conversation under a
 * group, optionally linked to a local folder the expert works from.
 */
export default function ProjectChip({
  agentId,
  threadId,
  projectId = null,
  owned = true,
}: ProjectChipProps) {
  const { t } = useTranslation();
  const { projects, draftProjectId } = useProjectStore();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState<{ folder: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const draft = !threadId;
  const currentId = draft ? draftProjectId : projectId;
  const current = projects.find((p) => p.project_id === currentId) ?? null;
  const locked = !draft && !owned;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.name.toLowerCase().includes(q) || p.folder.toLowerCase().includes(q),
    );
  }, [projects, query]);

  const choose = async (nextId: string | null) => {
    setOpen(false);
    setQuery("");
    if (nextId === currentId) return;
    if (draft) {
      setDraftProjectId(nextId);
      return;
    }
    if (!threadId || busy) return;
    setBusy(true);
    try {
      await octopThreadsApi.patch(agentId, threadId, { project_id: nextId });
      patchStoredSession(threadId, { projectId: nextId });
      if (nextId) touchProject(nextId);
      notifyProjectThreadsChanged();
    } catch (error) {
      message.error(apiErrorMessage(error, t("chat.projects.moveFailed"), t));
    } finally {
      setBusy(false);
    }
  };

  const chooseLocalFolder = async () => {
    setOpen(false);
    const picked = await pickLocalFolder();
    if (picked === undefined) {
      // Browser: pick the folder inside the dialog instead.
      setCreating({ folder: "" });
      return;
    }
    if (!picked) return;
    const existing = projects.find(
      (p) => p.folder && samePath(p.folder, picked),
    );
    if (existing) {
      await choose(existing.project_id);
      return;
    }
    try {
      const project = await createProject({
        name: uniqueProjectName(folderName(picked), projects),
        folder: picked,
      });
      await choose(project.project_id);
    } catch (error) {
      message.error(apiErrorMessage(error, t("chat.projects.createFailed"), t));
    }
  };

  const content = (
    <div className={styles.projectMenu} data-testid="project-menu">
      {projects.length > 0 ? (
        <label className={styles.projectMenuSearch}>
          <Search size={16} aria-hidden />
          <input
            type="search"
            value={query}
            placeholder={t("chat.projects.search")}
            aria-label={t("chat.projects.search")}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      ) : null}
      {filtered.length > 0 ? (
        <div className={styles.projectMenuList} role="listbox">
          {filtered.map((project) => {
            const active = project.project_id === currentId;
            const row = (
              <button
                key={project.project_id}
                type="button"
                role="option"
                aria-selected={active}
                className={cx(
                  styles.projectMenuItem,
                  active && styles.projectMenuItemActive,
                )}
                onClick={() => void choose(project.project_id)}
              >
                <Folder size={17} aria-hidden />
                <span className={styles.projectMenuName}>{project.name}</span>
                {active ? (
                  <Check
                    size={16}
                    className={styles.projectMenuCheck}
                    aria-hidden
                  />
                ) : null}
              </button>
            );
            return project.folder ? (
              <Tooltip
                key={project.project_id}
                title={project.folder}
                placement="right"
                mouseEnterDelay={0.3}
              >
                {row}
              </Tooltip>
            ) : (
              row
            );
          })}
        </div>
      ) : query.trim() ? (
        <div className={styles.projectMenuEmpty}>
          {t("chat.projects.noMatch")}
        </div>
      ) : null}
      {projects.length > 0 ? (
        <div className={styles.projectMenuDivider} role="separator" />
      ) : null}
      <button
        type="button"
        className={styles.projectMenuItem}
        onClick={() => {
          setOpen(false);
          setCreating({ folder: "" });
        }}
      >
        <FolderPlus size={17} aria-hidden />
        <span className={styles.projectMenuName}>{t("chat.projects.new")}</span>
      </button>
      <button
        type="button"
        className={styles.projectMenuItem}
        onClick={() => void chooseLocalFolder()}
      >
        <Folder size={17} aria-hidden />
        <span className={styles.projectMenuName}>
          {t("chat.projects.pickFolder")}
        </span>
      </button>
      {current ? (
        <button
          type="button"
          className={styles.projectMenuItem}
          onClick={() => void choose(null)}
        >
          <FolderX size={17} aria-hidden />
          <span className={styles.projectMenuName}>
            {t("chat.projects.none")}
          </span>
        </button>
      ) : null}
    </div>
  );

  const label = current?.name ?? t("chat.projects.choose");
  return (
    <>
      <Popover
        trigger="click"
        placement="topLeft"
        arrow={false}
        open={locked ? false : open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
        overlayClassName={styles.projectPopover}
        content={content}
      >
        <button
          type="button"
          className={cx(styles.composerChip, current && styles.projectChipSet)}
          aria-label={`${t("chat.projects.label")}: ${label}`}
          aria-expanded={open}
          title={
            locked ? t("chat.projects.ownerOnly") : current?.folder || undefined
          }
          data-testid="composer-project-chip"
          disabled={busy}
        >
          <Folder size={15} aria-hidden />
          <span>{label}</span>
          {open ? (
            <ChevronUp size={14} aria-hidden />
          ) : (
            <ChevronDown size={14} aria-hidden />
          )}
        </button>
      </Popover>
      <NewProjectModal
        open={creating !== null}
        initialFolder={creating?.folder ?? ""}
        onClose={() => setCreating(null)}
        onCreated={(project) => void choose(project.project_id)}
      />
    </>
  );
}
