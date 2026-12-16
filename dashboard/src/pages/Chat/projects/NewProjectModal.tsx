import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Input, Modal } from "antd";
import { Folder, X } from "lucide-react";
import { message } from "@/utils/antdMessage";
import { apiErrorMessage } from "../../../utils/apiError";
import { getDesktopBridge } from "../../../utils/desktopBridge";
import type { Project } from "../../../api/modules/projects";
import RootDirSelect from "../../Experts/components/RootDirSelect";
import { fetchFilesystemDefaults } from "../../Experts/components/agentBackendForm";
import { HOST_FS_ROOT } from "../../Experts/components/rootDirTree";
import { createProject, folderName } from "./projectStore";
import styles from "../index.module.less";

interface NewProjectModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (project: Project) => void;
  /** Start with this folder linked (from "选择本地文件夹"). */
  initialFolder?: string;
}

/** Desktop opens the system folder dialog; the browser uses the host tree. */
export async function pickLocalFolder(): Promise<string | null | undefined> {
  const bridge = getDesktopBridge();
  if (!bridge?.openDirectoryPicker) return undefined;
  try {
    return await bridge.openDirectoryPicker();
  } catch {
    // An older shell exposes the call without a handler behind it.
    return undefined;
  }
}

export default function NewProjectModal({
  open,
  onClose,
  onCreated,
  initialFolder = "",
}: NewProjectModalProps) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [folder, setFolder] = useState(initialFolder);
  const [saving, setSaving] = useState(false);
  /** Browser fallback: show the host directory tree. */
  const [treeRoots, setTreeRoots] = useState<string[] | null>(null);

  useEffect(() => {
    if (!open) return;
    setFolder(initialFolder);
    setName(initialFolder ? folderName(initialFolder) : "");
    setTreeRoots(null);
  }, [open, initialFolder]);

  const linkFolder = async () => {
    const picked = await pickLocalFolder();
    if (picked === undefined) {
      try {
        const defaults = await fetchFilesystemDefaults();
        setTreeRoots(
          defaults.browse_roots?.length
            ? defaults.browse_roots
            : [defaults.tree_root || HOST_FS_ROOT],
        );
      } catch {
        setTreeRoots([HOST_FS_ROOT]);
      }
      return;
    }
    if (picked) chooseFolder(picked);
  };

  const chooseFolder = (path: string) => {
    setFolder(path);
    setTreeRoots(null);
    if (!name.trim()) setName(folderName(path));
  };

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      const project = await createProject({ name: trimmed, folder });
      onCreated(project);
      onClose();
    } catch (error) {
      message.error(apiErrorMessage(error, t("chat.projects.createFailed"), t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t("chat.projects.newTitle")}
      onCancel={onClose}
      width={480}
      centered
      destroyOnHidden
      footer={[
        <Button key="cancel" onClick={onClose}>
          {t("common.cancel")}
        </Button>,
        <Button
          key="save"
          type="primary"
          loading={saving}
          disabled={!name.trim()}
          onClick={() => void save()}
        >
          {t("common.save")}
        </Button>,
      ]}
    >
      <div className={styles.projectModalBody}>
        <Input
          autoFocus
          size="large"
          maxLength={60}
          placeholder={t("chat.projects.namePlaceholder")}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onPressEnter={() => void save()}
          aria-label={t("chat.projects.namePlaceholder")}
        />
        <p className={styles.projectModalHint}>
          {t("chat.projects.hintBefore")}
          <button
            type="button"
            className={styles.projectModalLink}
            onClick={() => void linkFolder()}
          >
            <Folder size={14} aria-hidden />
            {t("chat.projects.linkFolder")}
          </button>
          {t("chat.projects.hintAfter")}
        </p>
        {treeRoots ? (
          <RootDirSelect
            treeRoots={treeRoots}
            autoOpen
            placeholder={t("chat.projects.linkFolder")}
            onChange={chooseFolder}
          />
        ) : null}
        {folder ? (
          <div className={styles.projectModalFolder} title={folder}>
            <Folder size={14} aria-hidden />
            <span>{folder}</span>
            <button
              type="button"
              aria-label={t("chat.projects.unlinkFolder")}
              onClick={() => setFolder("")}
            >
              <X size={14} aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
