import { Dropdown } from "antd";
import type { MenuProps } from "antd";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Download,
  FilePlus2,
  FileText,
  Lock,
  MoreHorizontal,
  Pencil,
  Trash2,
  Users,
} from "lucide-react";
import cx from "classnames";
import { type KnowledgeBase } from "../../api/modules/knowledgeBases";
import styles from "./EnterpriseLibraryView.module.less";
import { type useEnterpriseLibrary, docBasename } from "./useEnterpriseLibrary";

export function EnterpriseLibraryTree({
  library,
  items,
  isTeam,
}: {
  library: ReturnType<typeof useEnterpriseLibrary>;
  items: KnowledgeBase[];
  isTeam: boolean;
}) {
  const {
    t,
    docsByKb,
    loadingKbIds,
    expandedKbs,
    openMenuKey,
    setOpenMenuKey,
    activeKbId,
    setActiveKbId,
    activeDoc,
    setActiveDoc,
    setCreateKbOpen,
    setNewKbShared,
    setRenameKbTarget,
    setRenameKbName,
    setRenameDocTarget,
    setRenameDocName,
    canManageKb,
    handleToggleKb,
    openCreateDoc,
    confirmLeaveDraft,
    handleToggleKbShared,
    handleDeleteKb,
    handleDeleteDoc,
    handleDownloadDoc,
    normalizedQuery,
    matchesQuery,
  } = library;

  if (items.length === 0) {
    return (
      <button
        type="button"
        className={styles.emptySpaceBtn}
        onClick={() => {
          setNewKbShared(isTeam);
          setCreateKbOpen(true);
        }}
      >
        +{" "}
        {isTeam
          ? t("enterpriseShell.library.createTeamSpace", "创建第一个空间")
          : t("enterpriseShell.library.createMySpace", "创建第一个资料库")}
      </button>
    );
  }
  return items.map((kb) => {
    const expanded = expandedKbs.has(kb.id);
    const docs = (docsByKb[kb.id] ?? []).filter((d) =>
      matchesQuery(docBasename(d)),
    );
    const kbMatches = matchesQuery(kb.name);
    if (normalizedQuery && !kbMatches && docs.length === 0) return null;
    const manageable = canManageKb(kb);
    const kbMenuKey = `kb:${kb.id}`;
    const kbMenuItems: MenuProps["items"] = manageable
      ? [
          {
            key: "new-doc",
            icon: <FilePlus2 size={14} />,
            label: t("enterpriseShell.library.newDoc", "新建文档"),
            onClick: () => openCreateDoc(kb.id),
          },
          {
            key: "rename",
            icon: <Pencil size={14} />,
            label: t("enterpriseShell.library.renameSpace", "重命名空间"),
            onClick: () => {
              setRenameKbTarget(kb);
              setRenameKbName(kb.name);
            },
          },
          {
            key: "toggle-shared",
            icon: kb.shared ? <Lock size={14} /> : <Users size={14} />,
            label: kb.shared
              ? t("enterpriseShell.library.makePrivate", "转为我的资料")
              : t("enterpriseShell.library.shareToTeam", "共享到团队空间"),
            onClick: () => void handleToggleKbShared(kb),
          },
          { type: "divider" },
          {
            key: "delete",
            danger: true,
            icon: <Trash2 size={14} />,
            label: t("enterpriseShell.library.deleteSpace", "删除空间"),
            onClick: () => handleDeleteKb(kb),
          },
        ]
      : [];

    return (
      <div key={kb.id} className={styles.treeNode}>
        <div
          className={cx(
            styles.kbRow,
            manageable && styles.rowHasMenu,
            activeKbId === kb.id && !activeDoc && styles.rowActive,
            openMenuKey === kbMenuKey && styles.rowMenuOpen,
          )}
        >
          <button
            type="button"
            className={styles.rowMainBtn}
            onClick={() => void handleToggleKb(kb)}
          >
            {expanded ? (
              <ChevronDown size={13} className={styles.chevron} />
            ) : (
              <ChevronRight size={13} className={styles.chevron} />
            )}
            <BookOpen size={14} className={styles.kbIcon} />
            <span className={styles.rowText}>{kb.name}</span>
          </button>
          <span className={styles.rowCount}>{kb.doc_count}</span>
          {manageable ? (
            <Dropdown
              menu={{ items: kbMenuItems }}
              trigger={["click"]}
              placement="bottomRight"
              open={openMenuKey === kbMenuKey}
              onOpenChange={(next) => setOpenMenuKey(next ? kbMenuKey : null)}
            >
              <button
                type="button"
                className={styles.rowMoreBtn}
                onClick={(e) => e.stopPropagation()}
                aria-label={t("common.more", "更多")}
                title={t("common.more", "更多")}
              >
                <MoreHorizontal size={14} />
              </button>
            </Dropdown>
          ) : null}
        </div>

        {expanded && (
          <div className={styles.docList}>
            {loadingKbIds.has(kb.id) ? (
              <div className={styles.treeHint}>
                {t("common.loading", "加载中…")}
              </div>
            ) : docs.length === 0 ? (
              <div className={styles.treeHint}>
                {t("enterpriseShell.library.noDocs", "暂无文档")}
              </div>
            ) : (
              docs.map((doc) => {
                const selected =
                  activeDoc?.id === doc.id && activeKbId === kb.id;
                const docMenuKey = `doc:${kb.id}:${doc.id}`;
                const docMenuItems: MenuProps["items"] = [];
                if (manageable) {
                  docMenuItems.push({
                    key: "rename",
                    icon: <Pencil size={14} />,
                    label: t("common.rename", "重命名"),
                    onClick: () => {
                      setRenameDocTarget({ kbId: kb.id, doc });
                      setRenameDocName(docBasename(doc));
                    },
                  });
                }
                if (doc.has_original !== false) {
                  docMenuItems.push({
                    key: "download",
                    icon: <Download size={14} />,
                    label: t("common.download", "下载"),
                    onClick: () => void handleDownloadDoc(kb.id, doc),
                  });
                }
                if (manageable) {
                  if (docMenuItems.length > 0) {
                    docMenuItems.push({ type: "divider" });
                  }
                  docMenuItems.push({
                    key: "delete",
                    danger: true,
                    icon: <Trash2 size={14} />,
                    label: t("common.delete", "删除"),
                    onClick: () => handleDeleteDoc(kb.id, doc),
                  });
                }

                return (
                  <div
                    key={doc.id}
                    className={cx(
                      styles.docRow,
                      selected && styles.rowActive,
                      openMenuKey === docMenuKey && styles.rowMenuOpen,
                    )}
                  >
                    <button
                      type="button"
                      className={styles.rowMainBtn}
                      onClick={() => {
                        if (selected) return;
                        confirmLeaveDraft(() => {
                          setActiveKbId(kb.id);
                          setActiveDoc(doc);
                        });
                      }}
                    >
                      <FileText size={13} className={styles.docIcon} />
                      <span className={styles.rowText}>{docBasename(doc)}</span>
                    </button>
                    {docMenuItems.length > 0 ? (
                      <Dropdown
                        menu={{ items: docMenuItems }}
                        trigger={["click"]}
                        placement="bottomRight"
                        open={openMenuKey === docMenuKey}
                        onOpenChange={(next) =>
                          setOpenMenuKey(next ? docMenuKey : null)
                        }
                      >
                        <button
                          type="button"
                          className={styles.rowMoreBtn}
                          onClick={(e) => e.stopPropagation()}
                          aria-label={t("common.more", "更多")}
                          title={t("common.more", "更多")}
                        >
                          <MoreHorizontal size={13} />
                        </button>
                      </Dropdown>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    );
  });
}
