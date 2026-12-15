import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Dropdown, Input, Modal, Select, Spin, Tooltip } from "antd";
import type { InputRef, MenuProps } from "antd";
import { message } from "@/utils/antdMessage";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  FilePlus2,
  FileText,
  FolderPlus,
  Lock,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Users,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import {
  knowledgeBasesApi,
  type KnowledgeBase,
  type KnowledgeDocument,
} from "../../api/modules/knowledgeBases";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import DocumentPreviewCore from "../../components/DocumentPreviewCore";
import Markdown from "../../components/Markdown";
import { getDocKind } from "../../utils/docKind";
import { saveBlobAsFile } from "../../utils/saveBlobAsFile";
import { apiErrorMessage } from "../../utils/apiError";
import { setPendingAttachKnowledgeBaseId } from "../Chat/utils/pendingAttachKnowledgeBase";
import { setPendingPrefillText } from "../Chat/hooks/chatStore";
import styles from "./EnterpriseLibraryView.module.less";

function isEditableTextDoc(filename: string): boolean {
  const lower = filename.toLowerCase();
  return (
    lower.endsWith(".md") ||
    lower.endsWith(".markdown") ||
    lower.endsWith(".txt")
  );
}

function docBasename(doc: KnowledgeDocument): string {
  const raw = doc.path || doc.filename;
  const parts = raw.split("/").filter(Boolean);
  return parts[parts.length - 1] || doc.filename;
}

interface EnterpriseLibraryViewProps {
  onSwitchToClassic: () => void;
}

/**
 * WorkBuddy-inspired 3-column Library workspace (left tree rail + pure white
 * Notion-like document viewer/editor) for Tabby enterprise desktop.
 */
export default function EnterpriseLibraryView({
  onSwitchToClassic,
}: EnterpriseLibraryViewProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const user = useCurrentUser();

  const [bases, setBases] = useState<KnowledgeBase[]>([]);
  const [loadingBases, setLoadingBases] = useState(true);
  const [basesLoadFailed, setBasesLoadFailed] = useState(false);
  const [docsByKb, setDocsByKb] = useState<Record<string, KnowledgeDocument[]>>(
    {},
  );
  const [loadingKbIds, setLoadingKbIds] = useState<Set<string>>(new Set());
  const [expandedKbs, setExpandedKbs] = useState<Set<string>>(new Set());
  const [mineOpen, setMineOpen] = useState(true);
  const [teamOpen, setTeamOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [railOpen, setRailOpen] = useState(() =>
    typeof window === "undefined" ? true : window.innerWidth >= 880,
  );
  const [openMenuKey, setOpenMenuKey] = useState<string | null>(null);

  const [activeKbId, setActiveKbId] = useState<string | null>(null);
  const [activeDoc, setActiveDoc] = useState<KnowledgeDocument | null>(null);
  const [docText, setDocText] = useState<string | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [saving, setSaving] = useState(false);

  // Create / Rename KB & Doc modals
  const [createKbOpen, setCreateKbOpen] = useState(false);
  const [newKbName, setNewKbName] = useState("");
  const [newKbShared, setNewKbShared] = useState(false);
  const [creatingKb, setCreatingKb] = useState(false);

  const [renameKbTarget, setRenameKbTarget] = useState<KnowledgeBase | null>(
    null,
  );
  const [renameKbName, setRenameKbName] = useState("");
  const [renamingKb, setRenamingKb] = useState(false);

  const [createDocOpen, setCreateDocOpen] = useState(false);
  const [newDocName, setNewDocName] = useState("");
  const [newDocKbId, setNewDocKbId] = useState<string | null>(null);
  const [firstSpaceName, setFirstSpaceName] = useState("");
  const [creatingDoc, setCreatingDoc] = useState(false);

  const [renameDocTarget, setRenameDocTarget] = useState<{
    kbId: string;
    doc: KnowledgeDocument;
  } | null>(null);
  const [renameDocName, setRenameDocName] = useState("");
  const [renamingDoc, setRenamingDoc] = useState(false);

  const docTitleRef = useRef<InputRef>(null);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const startInEditRef = useRef(false);

  const loadDocuments = useCallback(async (kbId: string) => {
    setLoadingKbIds((prev) => new Set(prev).add(kbId));
    try {
      const list = await knowledgeBasesApi.listDocuments(kbId);
      const files = (list ?? []).filter((d) => !d.is_dir);
      setDocsByKb((prev) => ({ ...prev, [kbId]: files }));
      setBases((prev) =>
        prev.map((b) =>
          b.id === kbId ? { ...b, doc_count: files.length } : b,
        ),
      );
      return files;
    } catch {
      return [];
    } finally {
      setLoadingKbIds((prev) => {
        const next = new Set(prev);
        next.delete(kbId);
        return next;
      });
    }
  }, []);

  const fetchBases = useCallback(async () => {
    setLoadingBases(true);
    setBasesLoadFailed(false);
    try {
      const list = await knowledgeBasesApi.list();
      const rows = list ?? [];
      setBases(rows);
      if (rows.length > 0 && !activeKbId) {
        const first = rows[0];
        setActiveKbId(first.id);
        setExpandedKbs(new Set([first.id]));
        const docs = await loadDocuments(first.id);
        if (docs.length > 0) {
          setActiveDoc(docs[0]);
        }
      }
    } catch (err) {
      setBasesLoadFailed(true);
      message.error(
        apiErrorMessage(err, t("common.loadFailed", "加载失败"), t),
      );
    } finally {
      setLoadingBases(false);
    }
  }, [activeKbId, loadDocuments, t]);

  useEffect(() => {
    void fetchBases();
    // Initial load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Group strictly by shared visibility so a team space created by the current
  // user appears under "团队空间" rather than silently landing in "我的资料".
  const myBases = useMemo(() => bases.filter((kb) => !kb.shared), [bases]);
  const teamBases = useMemo(
    () => bases.filter((kb) => Boolean(kb.shared)),
    [bases],
  );

  const canManageKb = useCallback(
    (kb: KnowledgeBase | null | undefined) =>
      Boolean(
        kb && user && (user.role === "admin" || kb.owner_user_id === user.id),
      ),
    [user],
  );

  const activeKb = useMemo(
    () => bases.find((b) => b.id === activeKbId) ?? null,
    [bases, activeKbId],
  );

  const activeDocKind = useMemo(() => {
    if (!activeDoc) return null;
    if (isEditableTextDoc(activeDoc.filename)) return null;
    return getDocKind(activeDoc.filename);
  }, [activeDoc]);

  useEffect(() => {
    if (!activeDoc || !activeKbId) {
      setDocText(null);
      setEditing(false);
      return;
    }
    if (activeDocKind && activeDoc.has_original !== false) {
      setDocText(null);
      setEditing(false);
      return;
    }
    let cancelled = false;
    const openInEdit = startInEditRef.current;
    startInEditRef.current = false;
    setDocLoading(true);
    setEditing(openInEdit);
    const loader = isEditableTextDoc(activeDoc.filename)
      ? knowledgeBasesApi
          .getTextDocument(activeKbId, activeDoc.id)
          .then((res) => res.text)
      : knowledgeBasesApi
          .previewDocument(activeKbId, activeDoc.id)
          .then((res) => res.text);

    void loader
      .then((text) => {
        if (!cancelled) {
          setDocText(text);
          setDraftText(text);
        }
      })
      .catch(() => {
        if (!cancelled) setDocText("");
      })
      .finally(() => {
        if (!cancelled) setDocLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeDoc, activeKbId, activeDocKind]);

  const fetchPreviewBlob = useCallback(
    async (
      onProgress?: (loaded: number, total: number) => void,
      signal?: AbortSignal,
    ) => {
      if (!activeKbId || !activeDoc) throw new Error("No document selected");
      return knowledgeBasesApi.fetchDocumentFile(
        activeKbId,
        activeDoc.id,
        "inline",
        onProgress,
        signal,
      );
    },
    [activeKbId, activeDoc],
  );

  const handleToggleKb = async (kb: KnowledgeBase) => {
    setActiveKbId(kb.id);
    const nextExpanded = new Set(expandedKbs);
    if (nextExpanded.has(kb.id)) {
      nextExpanded.delete(kb.id);
      setExpandedKbs(nextExpanded);
    } else {
      nextExpanded.add(kb.id);
      setExpandedKbs(nextExpanded);
      if (!docsByKb[kb.id]) {
        await loadDocuments(kb.id);
      }
    }
  };

  const createSpace = async (name: string, shared: boolean) => {
    const created = await knowledgeBasesApi.create({ name, shared });
    setBases((prev) => [created, ...prev]);
    setExpandedKbs((prev) => new Set(prev).add(created.id));
    setDocsByKb((prev) => ({ ...prev, [created.id]: [] }));
    if (shared) setTeamOpen(true);
    else setMineOpen(true);
    return created;
  };

  const handleCreateKb = async () => {
    const trimmed = newKbName.trim();
    if (!trimmed || creatingKb) return;
    setCreatingKb(true);
    try {
      const created = await createSpace(trimmed, newKbShared);
      setActiveKbId(created.id);
      setActiveDoc(null);
      setCreateKbOpen(false);
      setNewKbName("");
      message.success(t("common.createSuccess", "创建成功"));
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("common.createFailed", "创建失败"), t),
      );
    } finally {
      setCreatingKb(false);
    }
  };

  const writableBases = useMemo(
    () => bases.filter(canManageKb),
    [bases, canManageKb],
  );
  const writableKb =
    (canManageKb(activeKb) && activeKb) ||
    writableBases.find((kb) => !kb.shared) ||
    writableBases[0];

  // Selecting a destination in the dialog must not change the open document.
  const openCreateDoc = (kbId: string | null = null) => {
    setNewDocName("");
    setNewDocKbId(kbId);
    setFirstSpaceName(t("enterpriseShell.library.defaultPersonalSpace"));
    setCreateDocOpen(true);
  };

  const confirmLeaveDraft = (action: () => void) => {
    if (!editing || docText === null || draftText === docText) {
      action();
      return;
    }
    Modal.confirm({
      title: t("enterpriseShell.library.unsavedTitle", "放弃未保存的修改？"),
      content: t(
        "enterpriseShell.library.unsavedDesc",
        "当前文档有尚未保存的编辑内容，切换文档将丢失这些更改。",
      ),
      okText: t("common.confirm", "确认"),
      cancelText: t("common.cancel", "取消"),
      onOk: action,
    });
  };

  const docTarget =
    newDocKbId === null
      ? writableKb
      : writableBases.find((kb) => kb.id === newDocKbId);
  const docTitle = newDocName.trim().replace(/\.md$/i, "").trim();
  const canCreateDoc =
    !loadingBases &&
    !basesLoadFailed &&
    !creatingDoc &&
    Boolean(
      docTitle &&
        (docTarget || (!writableBases.length && firstSpaceName.trim())),
    );

  const handleCreateDoc = async () => {
    setCreatingDoc(true);
    try {
      let target = docTarget;
      if (!target) {
        // Keep the created space selected if the document request needs a retry.
        target = await createSpace(firstSpaceName.trim(), false);
        setNewDocKbId(target.id);
      }
      const content = `# ${docTitle}\n\n`;
      const created = await knowledgeBasesApi.createTextDocument(target.id, {
        name: docTitle,
        format: "md",
        content,
      });
      const targetId = target.id;
      await loadDocuments(targetId);
      setActiveKbId(targetId);
      setExpandedKbs((prev) => new Set(prev).add(targetId));
      if (target.shared) setTeamOpen(true);
      else setMineOpen(true);
      setQuery("");
      startInEditRef.current = true;
      setDraftText(content);
      setActiveDoc(created);
      setCreateDocOpen(false);
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("common.createFailed", "创建失败"), t),
      );
    } finally {
      setCreatingDoc(false);
    }
  };

  const submitNewDoc = () => {
    if (canCreateDoc) confirmLeaveDraft(handleCreateDoc);
  };

  const handleUploadFile = async (file: File) => {
    const targetKbId = writableKb?.id;
    if (!targetKbId) {
      setNewKbShared(false);
      setCreateKbOpen(true);
      return;
    }
    try {
      const created = await knowledgeBasesApi.uploadDocument(targetKbId, file);
      await loadDocuments(targetKbId);
      setActiveKbId(targetKbId);
      setExpandedKbs((prev) => new Set(prev).add(targetKbId));
      setActiveDoc(created);
      message.success(t("enterpriseShell.library.uploadDone", "上传成功"));
    } catch (err) {
      message.error(
        apiErrorMessage(
          err,
          t("enterpriseShell.library.uploadFailed", "上传失败"),
          t,
        ),
      );
    }
  };

  const handleRenameKb = async () => {
    const trimmed = renameKbName.trim();
    if (!renameKbTarget || !trimmed || renamingKb) return;
    setRenamingKb(true);
    try {
      const updated = await knowledgeBasesApi.update(renameKbTarget.id, {
        name: trimmed,
      });
      setBases((prev) =>
        prev.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)),
      );
      setRenameKbTarget(null);
      setRenameKbName("");
      message.success(t("common.saved", "已保存"));
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("common.saveFailed", "保存失败"), t),
      );
    } finally {
      setRenamingKb(false);
    }
  };

  const handleToggleKbShared = async (kb: KnowledgeBase) => {
    const nextShared = !kb.shared;
    try {
      const updated = await knowledgeBasesApi.update(kb.id, {
        shared: nextShared,
        visibility: nextShared ? "all" : "owner",
      });
      setBases((prev) =>
        prev.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)),
      );
      if (nextShared) setTeamOpen(true);
      else setMineOpen(true);
      message.success(
        nextShared
          ? t("enterpriseShell.library.movedToTeam", "已共享到团队空间")
          : t("enterpriseShell.library.movedToMine", "已移回我的资料"),
      );
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("common.saveFailed", "保存失败"), t),
      );
    }
  };

  const handleDeleteKb = (kb: KnowledgeBase) => {
    Modal.confirm({
      title: t("enterpriseShell.library.deleteSpaceTitle", "删除资料库"),
      content: t("enterpriseShell.library.deleteSpaceConfirm", {
        name: kb.name,
        defaultValue: `确定删除资料库「${kb.name}」及其中的所有文档吗？此操作不可撤销。`,
      }),
      okText: t("common.delete", "删除"),
      okButtonProps: { danger: true },
      cancelText: t("common.cancel", "取消"),
      onOk: async () => {
        try {
          await knowledgeBasesApi.delete(kb.id);
          setBases((prev) => {
            const next = prev.filter((b) => b.id !== kb.id);
            if (activeKbId === kb.id) {
              setActiveKbId(next[0]?.id ?? null);
              setActiveDoc(null);
            }
            return next;
          });
          setDocsByKb((prev) => {
            const next = { ...prev };
            delete next[kb.id];
            return next;
          });
          setExpandedKbs((prev) => {
            const next = new Set(prev);
            next.delete(kb.id);
            return next;
          });
          message.success(t("common.deleteSuccess", "删除成功"));
        } catch (err) {
          message.error(
            apiErrorMessage(err, t("common.deleteFailed", "删除失败"), t),
          );
        }
      },
    });
  };

  const handleRenameDoc = async () => {
    const trimmed = renameDocName.trim();
    if (!renameDocTarget || !trimmed || renamingDoc) return;
    setRenamingDoc(true);
    try {
      const updated = await knowledgeBasesApi.renameDocument(
        renameDocTarget.kbId,
        renameDocTarget.doc.id,
        trimmed,
      );
      await loadDocuments(renameDocTarget.kbId);
      if (
        activeDoc?.id === renameDocTarget.doc.id &&
        activeKbId === renameDocTarget.kbId
      ) {
        setActiveDoc(updated);
      }
      setRenameDocTarget(null);
      setRenameDocName("");
      message.success(t("common.saved", "已保存"));
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("common.saveFailed", "保存失败"), t),
      );
    } finally {
      setRenamingDoc(false);
    }
  };

  const handleDeleteDoc = (kbId: string, doc: KnowledgeDocument) => {
    Modal.confirm({
      title: t("enterpriseShell.library.deleteDocTitle", "删除文档"),
      content: t("enterpriseShell.library.deleteDocConfirm", {
        name: docBasename(doc),
        defaultValue: `确定删除文档「${docBasename(doc)}」吗？此操作不可撤销。`,
      }),
      okText: t("common.delete", "删除"),
      okButtonProps: { danger: true },
      cancelText: t("common.cancel", "取消"),
      onOk: async () => {
        try {
          await knowledgeBasesApi.deleteDocument(kbId, doc.id);
          await loadDocuments(kbId);
          if (activeDoc?.id === doc.id && activeKbId === kbId) {
            setActiveDoc(null);
          }
          message.success(t("common.deleteSuccess", "删除成功"));
        } catch (err) {
          message.error(
            apiErrorMessage(err, t("common.deleteFailed", "删除失败"), t),
          );
        }
      },
    });
  };

  const handleDownloadDoc = async (kbId: string, doc: KnowledgeDocument) => {
    try {
      const blob = await knowledgeBasesApi.fetchDocumentFile(
        kbId,
        doc.id,
        "attachment",
      );
      saveBlobAsFile(blob, docBasename(doc));
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("common.downloadFailed", "下载失败"), t),
      );
    }
  };

  const handleSaveText = async () => {
    if (!activeKbId || !activeDoc || saving) return;
    setSaving(true);
    try {
      await knowledgeBasesApi.updateTextDocument(
        activeKbId,
        activeDoc.id,
        draftText,
      );
      setDocText(draftText);
      setEditing(false);
      message.success(t("common.saved", "已保存"));
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("common.saveFailed", "保存失败"), t),
      );
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async () => {
    if (!activeKbId || !activeDoc) return;
    await handleDownloadDoc(activeKbId, activeDoc);
  };

  const handleAskInChat = () => {
    if (!activeKbId) return;
    setPendingAttachKnowledgeBaseId(activeKbId);
    const prompt = activeDoc
      ? t("enterpriseShell.library.askDocPrompt", {
          name: docBasename(activeDoc),
          defaultValue: `请结合资料库文档「${docBasename(
            activeDoc,
          )}」帮我分析：`,
        })
      : "";
    if (prompt) setPendingPrefillText(prompt);
    navigate("/chat", { state: { newChat: true, prefillInput: prompt } });
  };

  const totalDocs = useMemo(
    () => bases.reduce((acc, b) => acc + (b.doc_count ?? 0), 0),
    [bases],
  );

  const normalizedQuery = query.trim().toLowerCase();
  const matchesQuery = (text: string) =>
    !normalizedQuery || text.toLowerCase().includes(normalizedQuery);

  const wordCount = (editing ? draftText : docText ?? "").replace(
    /\s+/g,
    "",
  ).length;
  const canManageActive = canManageKb(activeKb);
  const canEditActive =
    Boolean(activeDoc) &&
    canManageActive &&
    isEditableTextDoc(activeDoc?.filename ?? "");

  const renderKbGroup = (items: KnowledgeBase[], isTeam: boolean) => {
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
                        <span className={styles.rowText}>
                          {docBasename(doc)}
                        </span>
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
  };

  return (
    <div className={styles.shell}>
      {/* Left Library Rail */}
      {railOpen ? (
        <aside className={styles.rail}>
          <div className={styles.railHeader}>
            <h1 className={styles.railTitle}>
              {t("enterpriseShell.nav.library", "资料库")}
            </h1>
            <div className={styles.railHeaderActions}>
              <Tooltip title={t("common.search", "搜索")}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  aria-label={t("common.search", "搜索")}
                  onClick={() => setSearchOpen((prev) => !prev)}
                >
                  <Search size={15} />
                </button>
              </Tooltip>
              <Tooltip
                title={t(
                  "enterpriseShell.library.classicManage",
                  "切换高级管理视图（向量 / 图谱 / 权限）",
                )}
              >
                <button
                  type="button"
                  className={styles.iconBtn}
                  aria-label={t(
                    "enterpriseShell.library.classicManage",
                    "切换高级管理视图",
                  )}
                  onClick={onSwitchToClassic}
                >
                  <SlidersHorizontal size={15} />
                </button>
              </Tooltip>
            </div>
          </div>

          {searchOpen && (
            <div className={styles.searchBox}>
              <Input
                size="small"
                allowClear
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t(
                  "enterpriseShell.library.searchPlaceholder",
                  "搜索资料或文档",
                )}
              />
            </div>
          )}

          <div className={styles.quickActions}>
            <button
              type="button"
              className={styles.quickBtn}
              onClick={() => openCreateDoc()}
            >
              <FilePlus2 size={15} />
              <span>{t("enterpriseShell.library.newDoc", "新建文档")}</span>
            </button>
            <button
              type="button"
              className={styles.quickBtn}
              onClick={() => uploadInputRef.current?.click()}
            >
              <Upload size={15} />
              <span>{t("enterpriseShell.library.uploadFile", "上传文档")}</span>
            </button>
            <button
              type="button"
              className={styles.quickBtn}
              onClick={() => {
                setNewKbShared(false);
                setCreateKbOpen(true);
              }}
            >
              <FolderPlus size={15} />
              <span>{t("enterpriseShell.library.newSpace", "新建资料库")}</span>
            </button>
            <input
              ref={uploadInputRef}
              type="file"
              style={{ display: "none" }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void handleUploadFile(file);
              }}
            />
          </div>

          <div className={styles.treeScroll}>
            {loadingBases ? (
              <div className={styles.railLoading}>
                <Spin size="small" />
              </div>
            ) : (
              <>
                <div className={styles.groupBlock}>
                  <div className={styles.groupHead}>
                    <button
                      type="button"
                      className={styles.groupToggle}
                      onClick={() => setMineOpen((v) => !v)}
                    >
                      <span>
                        {t("enterpriseShell.library.myMaterials", "我的资料")}
                      </span>
                      {mineOpen ? (
                        <ChevronDown size={12} />
                      ) : (
                        <ChevronRight size={12} />
                      )}
                    </button>
                    <button
                      type="button"
                      className={styles.groupAdd}
                      aria-label={t(
                        "enterpriseShell.library.newSpace",
                        "新建资料库",
                      )}
                      onClick={() => {
                        setNewKbShared(false);
                        setCreateKbOpen(true);
                      }}
                    >
                      +
                    </button>
                  </div>
                  {mineOpen && renderKbGroup(myBases, false)}
                </div>

                <div className={styles.groupBlock}>
                  <div className={styles.groupHead}>
                    <button
                      type="button"
                      className={styles.groupToggle}
                      onClick={() => setTeamOpen((v) => !v)}
                    >
                      <Users size={12} />
                      <span>
                        {t("enterpriseShell.library.teamSpaces", "团队空间")}
                      </span>
                      {teamOpen ? (
                        <ChevronDown size={12} />
                      ) : (
                        <ChevronRight size={12} />
                      )}
                    </button>
                    <button
                      type="button"
                      className={styles.groupAdd}
                      aria-label={t(
                        "enterpriseShell.library.createTeamSpace",
                        "新建团队空间",
                      )}
                      onClick={() => {
                        setNewKbShared(true);
                        setCreateKbOpen(true);
                      }}
                    >
                      +
                    </button>
                  </div>
                  {teamOpen && renderKbGroup(teamBases, true)}
                </div>
              </>
            )}
          </div>

          <div className={styles.railFooter}>
            <span>
              {t("enterpriseShell.library.footerStats", {
                spaces: bases.length,
                docs: totalDocs,
                defaultValue: `共 ${bases.length} 个空间 · ${totalDocs} 份文档`,
              })}
            </span>
          </div>
        </aside>
      ) : null}

      {/* Right Immersive Document Reader / Editor */}
      <main className={styles.canvas}>
        <header className={styles.breadcrumbBar}>
          <div className={styles.breadcrumb}>
            <Tooltip
              title={
                railOpen
                  ? t("enterpriseShell.library.hideTree", "收起资料目录")
                  : t("enterpriseShell.library.showTree", "展开资料目录")
              }
            >
              <button
                type="button"
                className={styles.iconBtn}
                onClick={() => setRailOpen((v) => !v)}
                aria-label={
                  railOpen
                    ? t("enterpriseShell.library.hideTree", "收起资料目录")
                    : t("enterpriseShell.library.showTree", "展开资料目录")
                }
              >
                {railOpen ? (
                  <PanelLeftClose size={15} />
                ) : (
                  <PanelLeftOpen size={15} />
                )}
              </button>
            </Tooltip>
            <BookOpen size={14} className={styles.breadcrumbIcon} />
            <span>
              {activeKb
                ? activeKb.shared
                  ? t("enterpriseShell.library.teamSpaces", "团队空间")
                  : t("enterpriseShell.library.myMaterials", "我的资料")
                : t("enterpriseShell.nav.library", "资料库")}
            </span>
            {activeKb ? (
              <>
                <span className={styles.sep}>/</span>
                <span>{activeKb.name}</span>
              </>
            ) : null}
            {activeDoc ? (
              <>
                <span className={styles.sep}>/</span>
                <span className={styles.breadcrumbCurrent}>
                  {docBasename(activeDoc)}
                </span>
                <Cloud size={13} className={styles.cloudMark} />
              </>
            ) : null}
          </div>

          <div className={styles.canvasActions}>
            {canEditActive && !editing && (
              <Tooltip title={t("common.edit", "编辑")}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => setEditing(true)}
                >
                  <Pencil size={15} />
                </button>
              </Tooltip>
            )}
            {canEditActive && editing && (
              <button
                type="button"
                className={styles.saveBtn}
                disabled={saving}
                onClick={() => void handleSaveText()}
              >
                <Save size={14} />
                <span>
                  {saving
                    ? t("common.saving", "保存中…")
                    : t("common.save", "保存")}
                </span>
              </button>
            )}
            {activeKbId && (
              <Tooltip
                title={t(
                  "enterpriseShell.library.askWithTabby",
                  "结合此资料向 Tabby 提问",
                )}
              >
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={handleAskInChat}
                >
                  <Sparkles size={15} />
                </button>
              </Tooltip>
            )}
            {activeDoc && activeDoc.has_original !== false && (
              <Tooltip title={t("common.download", "下载")}>
                <button
                  type="button"
                  className={styles.iconBtn}
                  onClick={() => void handleDownload()}
                >
                  <Download size={15} />
                </button>
              </Tooltip>
            )}
          </div>
        </header>

        <div className={styles.readerScroll}>
          {!activeDoc ? (
            <div className={styles.welcomeCard}>
              <h2 className={styles.welcomeTitle}>
                {t(
                  "enterpriseShell.library.welcomeTitle",
                  "在资料库中与 Tabby 一起工作",
                )}
              </h2>
              <p className={styles.welcomeDesc}>
                {t(
                  "enterpriseShell.library.welcomeDesc",
                  "将常用文档、业务规范与对话产物沉淀到资料库，Tabby 在任意任务中都可以直接阅读、引用并持续完善。",
                )}
              </p>
              <div className={styles.welcomeBtns}>
                <button
                  type="button"
                  className={styles.primaryCta}
                  onClick={() => openCreateDoc()}
                >
                  <FilePlus2 size={15} />
                  <span>{t("enterpriseShell.library.newDoc", "新建文档")}</span>
                </button>
                {bases.length === 0 ? (
                  <button
                    type="button"
                    className={styles.secondaryCta}
                    onClick={() => {
                      setNewKbShared(false);
                      setCreateKbOpen(true);
                    }}
                  >
                    <FolderPlus size={15} />
                    <span>
                      {t(
                        "enterpriseShell.library.createMySpace",
                        "创建第一个资料库",
                      )}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.secondaryCta}
                    onClick={() => uploadInputRef.current?.click()}
                  >
                    <Upload size={15} />
                    <span>
                      {t("enterpriseShell.library.uploadFile", "上传文档")}
                    </span>
                  </button>
                )}
              </div>
            </div>
          ) : docLoading ? (
            <div className={styles.readerLoading}>
              <Spin />
            </div>
          ) : activeDocKind && activeDoc.has_original !== false ? (
            <div className={styles.richPreviewWrap}>
              <DocumentPreviewCore
                key={activeDoc.id}
                kind={activeDocKind}
                filename={docBasename(activeDoc)}
                fetchBlob={fetchPreviewBlob}
                onDownload={() => void handleDownload()}
              />
            </div>
          ) : editing ? (
            <div className={styles.editorWrap}>
              <textarea
                className={styles.mdEditor}
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder={t(
                  "enterpriseShell.library.editorPlaceholder",
                  "开始使用 Markdown 撰写内容…",
                )}
              />
            </div>
          ) : (
            <article className={styles.article}>
              <h1 className={styles.articleTitle}>{docBasename(activeDoc)}</h1>
              <div className="markdown-body">
                <Markdown content={docText || ""} />
              </div>
            </article>
          )}
        </div>

        {activeDoc && !activeDocKind && (
          <footer className={styles.wordCountFoot}>
            {t("enterpriseShell.library.wordCount", {
              count: wordCount,
              defaultValue: `${wordCount} 字`,
            })}
          </footer>
        )}
      </main>

      <Modal
        open={createKbOpen}
        title={
          newKbShared
            ? t("enterpriseShell.library.createTeamSpace", "新建团队空间")
            : t("enterpriseShell.library.newSpace", "新建资料库")
        }
        onCancel={() => setCreateKbOpen(false)}
        onOk={() => void handleCreateKb()}
        confirmLoading={creatingKb}
        okButtonProps={{ disabled: !newKbName.trim() }}
      >
        <Input
          autoFocus
          value={newKbName}
          onChange={(e) => setNewKbName(e.target.value)}
          onPressEnter={() => void handleCreateKb()}
          placeholder={t(
            "enterpriseShell.library.spaceNamePlaceholder",
            "输入资料库名称",
          )}
        />
      </Modal>

      <Modal
        open={createDocOpen}
        title={t("enterpriseShell.library.newDoc", "新建文档")}
        afterOpenChange={(open) => {
          if (open) docTitleRef.current?.focus();
        }}
        cancelText={t("common.cancel", "取消")}
        onCancel={() => {
          if (!creatingDoc) setCreateDocOpen(false);
        }}
        onOk={submitNewDoc}
        confirmLoading={creatingDoc}
        cancelButtonProps={{ disabled: creatingDoc }}
        okButtonProps={{ disabled: !canCreateDoc }}
        okText={t("common.create", "创建")}
        destroyOnHidden
      >
        <div className={styles.newDocForm}>
          <label htmlFor="library-doc-title">
            {t("enterpriseShell.library.docTitle")}
          </label>
          <Input
            id="library-doc-title"
            ref={docTitleRef}
            maxLength={200}
            value={newDocName}
            disabled={creatingDoc}
            onChange={(e) => setNewDocName(e.target.value)}
            onPressEnter={submitNewDoc}
            placeholder={t(
              "enterpriseShell.library.docNamePlaceholder",
              "输入文档标题（.md）",
            )}
          />
          {loadingBases ? (
            <Spin size="small" />
          ) : basesLoadFailed ? (
            <Button onClick={() => void fetchBases()}>
              {t("enterpriseShell.library.reloadSpaces")}
            </Button>
          ) : writableBases.length ? (
            <>
              <label htmlFor="library-doc-space">
                {t("enterpriseShell.library.saveTo")}
              </label>
              <Select
                id="library-doc-space"
                disabled={creatingDoc}
                value={docTarget?.id}
                onChange={setNewDocKbId}
                options={writableBases.map((kb) => ({
                  value: kb.id,
                  label: `${t(
                    kb.shared
                      ? "enterpriseShell.library.teamSpaces"
                      : "enterpriseShell.library.myMaterials",
                  )} / ${kb.name}`,
                }))}
              />
            </>
          ) : (
            <>
              <label htmlFor="library-first-space">
                {t("enterpriseShell.library.firstSpace")}
              </label>
              <Input
                id="library-first-space"
                maxLength={200}
                value={firstSpaceName}
                disabled={creatingDoc}
                onChange={(e) => setFirstSpaceName(e.target.value)}
                onPressEnter={submitNewDoc}
                placeholder={t("enterpriseShell.library.spaceNamePlaceholder")}
              />
            </>
          )}
        </div>
      </Modal>

      <Modal
        open={Boolean(renameKbTarget)}
        title={t("enterpriseShell.library.renameSpace", "重命名空间")}
        onCancel={() => setRenameKbTarget(null)}
        onOk={() => void handleRenameKb()}
        confirmLoading={renamingKb}
        okButtonProps={{ disabled: !renameKbName.trim() }}
      >
        <Input
          autoFocus
          value={renameKbName}
          onChange={(e) => setRenameKbName(e.target.value)}
          onPressEnter={() => void handleRenameKb()}
          placeholder={t(
            "enterpriseShell.library.spaceNamePlaceholder",
            "输入资料库名称",
          )}
        />
      </Modal>

      <Modal
        open={Boolean(renameDocTarget)}
        title={t("enterpriseShell.library.renameDoc", "重命名文档")}
        onCancel={() => setRenameDocTarget(null)}
        onOk={() => void handleRenameDoc()}
        confirmLoading={renamingDoc}
        okButtonProps={{ disabled: !renameDocName.trim() }}
      >
        <Input
          autoFocus
          value={renameDocName}
          onChange={(e) => setRenameDocName(e.target.value)}
          onPressEnter={() => void handleRenameDoc()}
          placeholder={t(
            "enterpriseShell.library.docNamePlaceholder",
            "输入文档标题（.md）",
          )}
        />
      </Modal>
    </div>
  );
}
