import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Modal } from "antd";
import type { InputRef } from "antd";
import { message } from "@/utils/antdMessage";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  knowledgeBasesApi,
  type KnowledgeBase,
  type KnowledgeDocument,
} from "../../api/modules/knowledgeBases";
import { useCurrentUser } from "../../hooks/useCurrentUser";
import { getDocKind } from "../../utils/docKind";
import { saveBlobAsFile } from "../../utils/saveBlobAsFile";
import { apiErrorMessage } from "../../utils/apiError";
import { setPendingAttachKnowledgeBaseId } from "../Chat/utils/pendingAttachKnowledgeBase";
import { setPendingPrefillText } from "../Chat/hooks/chatStore";

function isEditableTextDoc(filename: string): boolean {
  const lower = filename.toLowerCase();
  return (
    lower.endsWith(".md") ||
    lower.endsWith(".markdown") ||
    lower.endsWith(".txt")
  );
}

export function docBasename(doc: KnowledgeDocument): string {
  const raw = doc.path || doc.filename;
  const parts = raw.split("/").filter(Boolean);
  return parts[parts.length - 1] || doc.filename;
}

export function useEnterpriseLibrary() {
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

  const wordCount = (editing ? draftText : (docText ?? "")).replace(
    /\s+/g,
    "",
  ).length;
  const canManageActive = canManageKb(activeKb);
  const canEditActive =
    Boolean(activeDoc) &&
    canManageActive &&
    isEditableTextDoc(activeDoc?.filename ?? "");

  return {
    t,
    bases,
    loadingBases,
    basesLoadFailed,
    docsByKb,
    loadingKbIds,
    expandedKbs,
    mineOpen,
    setMineOpen,
    teamOpen,
    setTeamOpen,
    searchOpen,
    setSearchOpen,
    query,
    setQuery,
    railOpen,
    setRailOpen,
    openMenuKey,
    setOpenMenuKey,
    activeKbId,
    setActiveKbId,
    activeDoc,
    setActiveDoc,
    docText,
    docLoading,
    editing,
    setEditing,
    draftText,
    setDraftText,
    saving,
    createKbOpen,
    setCreateKbOpen,
    newKbName,
    setNewKbName,
    newKbShared,
    setNewKbShared,
    creatingKb,
    renameKbTarget,
    setRenameKbTarget,
    renameKbName,
    setRenameKbName,
    renamingKb,
    createDocOpen,
    setCreateDocOpen,
    newDocName,
    setNewDocName,
    setNewDocKbId,
    firstSpaceName,
    setFirstSpaceName,
    creatingDoc,
    renameDocTarget,
    setRenameDocTarget,
    renameDocName,
    setRenameDocName,
    renamingDoc,
    docTitleRef,
    uploadInputRef,
    fetchBases,
    myBases,
    teamBases,
    canManageKb,
    activeKb,
    activeDocKind,
    fetchPreviewBlob,
    handleToggleKb,
    handleCreateKb,
    writableBases,
    openCreateDoc,
    confirmLeaveDraft,
    docTarget,
    canCreateDoc,
    submitNewDoc,
    handleUploadFile,
    handleRenameKb,
    handleToggleKbShared,
    handleDeleteKb,
    handleRenameDoc,
    handleDeleteDoc,
    handleDownloadDoc,
    handleSaveText,
    handleDownload,
    handleAskInChat,
    totalDocs,
    normalizedQuery,
    matchesQuery,
    wordCount,
    canEditActive,
  };
}
