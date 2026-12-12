import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Input, Modal, Spin, Tooltip } from "antd";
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
  Pencil,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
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
  const [docsByKb, setDocsByKb] = useState<Record<string, KnowledgeDocument[]>>(
    {},
  );
  const [loadingKbIds, setLoadingKbIds] = useState<Set<string>>(new Set());
  const [expandedKbs, setExpandedKbs] = useState<Set<string>>(new Set());
  const [mineOpen, setMineOpen] = useState(true);
  const [teamOpen, setTeamOpen] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");

  const [activeKbId, setActiveKbId] = useState<string | null>(null);
  const [activeDoc, setActiveDoc] = useState<KnowledgeDocument | null>(null);
  const [docText, setDocText] = useState<string | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [saving, setSaving] = useState(false);

  // Create KB / Create Text Doc modals
  const [createKbOpen, setCreateKbOpen] = useState(false);
  const [newKbName, setNewKbName] = useState("");
  const [newKbShared, setNewKbShared] = useState(false);
  const [creatingKb, setCreatingKb] = useState(false);

  const [createDocOpen, setCreateDocOpen] = useState(false);
  const [newDocName, setNewDocName] = useState("");
  const [creatingDoc, setCreatingDoc] = useState(false);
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

  const myBases = useMemo(
    () => bases.filter((kb) => !kb.shared || kb.owner_user_id === user?.id),
    [bases, user?.id],
  );
  const teamBases = useMemo(
    () => bases.filter((kb) => kb.shared && kb.owner_user_id !== user?.id),
    [bases, user?.id],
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

  const handleCreateKb = async () => {
    const trimmed = newKbName.trim();
    if (!trimmed || creatingKb) return;
    setCreatingKb(true);
    try {
      const created = await knowledgeBasesApi.create({
        name: trimmed,
        shared: newKbShared,
      });
      setBases((prev) => [created, ...prev]);
      setActiveKbId(created.id);
      setExpandedKbs((prev) => new Set(prev).add(created.id));
      setDocsByKb((prev) => ({ ...prev, [created.id]: [] }));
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

  const handleCreateDoc = async () => {
    const trimmed = newDocName.trim();
    const targetKbId = activeKbId ?? bases[0]?.id;
    if (!trimmed || !targetKbId || creatingDoc) return;
    setCreatingDoc(true);
    try {
      const created = await knowledgeBasesApi.createTextDocument(targetKbId, {
        name: trimmed.replace(/\.md$/i, ""),
        format: "md",
        content: `# ${trimmed.replace(/\.md$/i, "")}\n\n`,
      });
      await loadDocuments(targetKbId);
      setActiveKbId(targetKbId);
      setExpandedKbs((prev) => new Set(prev).add(targetKbId));
      startInEditRef.current = true;
      setActiveDoc(created);
      setCreateDocOpen(false);
      setNewDocName("");
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("common.createFailed", "创建失败"), t),
      );
    } finally {
      setCreatingDoc(false);
    }
  };

  const handleUploadFile = async (file: File) => {
    const targetKbId = activeKbId ?? bases[0]?.id;
    if (!targetKbId) {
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
    try {
      const blob = await knowledgeBasesApi.fetchDocumentFile(
        activeKbId,
        activeDoc.id,
        "attachment",
      );
      saveBlobAsFile(blob, docBasename(activeDoc));
    } catch (err) {
      message.error(
        apiErrorMessage(err, t("common.downloadFailed", "下载失败"), t),
      );
    }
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
  const isOwnerOfActive = activeKb
    ? activeKb.owner_user_id === user?.id
    : false;
  const canEditActive =
    Boolean(activeDoc) &&
    isOwnerOfActive &&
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

      return (
        <div key={kb.id} className={styles.treeNode}>
          <button
            type="button"
            className={cx(
              styles.kbRow,
              activeKbId === kb.id && !activeDoc && styles.rowActive,
            )}
            onClick={() => void handleToggleKb(kb)}
          >
            {expanded ? (
              <ChevronDown size={13} className={styles.chevron} />
            ) : (
              <ChevronRight size={13} className={styles.chevron} />
            )}
            <BookOpen size={14} className={styles.kbIcon} />
            <span className={styles.rowText}>{kb.name}</span>
            <span className={styles.rowCount}>{kb.doc_count}</span>
          </button>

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
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      className={cx(
                        styles.docRow,
                        selected && styles.rowActive,
                      )}
                      onClick={() => {
                        if (selected) return;
                        const switchDoc = () => {
                          setActiveKbId(kb.id);
                          setActiveDoc(doc);
                        };
                        if (
                          editing &&
                          docText !== null &&
                          draftText !== docText
                        ) {
                          Modal.confirm({
                            title: t(
                              "enterpriseShell.library.unsavedTitle",
                              "放弃未保存的修改？",
                            ),
                            content: t(
                              "enterpriseShell.library.unsavedDesc",
                              "当前文档有尚未保存的编辑内容，切换文档将丢失这些更改。",
                            ),
                            okText: t("common.confirm", "确认"),
                            cancelText: t("common.cancel", "取消"),
                            onOk: switchDoc,
                          });
                          return;
                        }
                        switchDoc();
                      }}
                    >
                      <FileText size={13} className={styles.docIcon} />
                      <span className={styles.rowText}>{docBasename(doc)}</span>
                    </button>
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
            onClick={() => {
              if (!activeKbId && bases.length === 0) {
                setCreateKbOpen(true);
              } else {
                setCreateDocOpen(true);
              }
            }}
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

      {/* Right Immersive Document Reader / Editor */}
      <main className={styles.canvas}>
        <header className={styles.breadcrumbBar}>
          <div className={styles.breadcrumb}>
            <BookOpen size={14} className={styles.breadcrumbIcon} />
            <span>
              {activeKb
                ? activeKb.shared && activeKb.owner_user_id !== user?.id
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
                  onClick={() =>
                    bases.length === 0
                      ? setCreateKbOpen(true)
                      : setCreateDocOpen(true)
                  }
                >
                  <FilePlus2 size={15} />
                  <span>
                    {bases.length === 0
                      ? t(
                          "enterpriseShell.library.createMySpace",
                          "创建第一个资料库",
                        )
                      : t("enterpriseShell.library.newDoc", "新建文档")}
                  </span>
                </button>
                {bases.length > 0 && (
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
        onCancel={() => setCreateDocOpen(false)}
        onOk={() => void handleCreateDoc()}
        confirmLoading={creatingDoc}
        okButtonProps={{ disabled: !newDocName.trim() }}
      >
        <Input
          autoFocus
          value={newDocName}
          onChange={(e) => setNewDocName(e.target.value)}
          onPressEnter={() => void handleCreateDoc()}
          placeholder={t(
            "enterpriseShell.library.docNamePlaceholder",
            "输入文档标题（.md）",
          )}
        />
      </Modal>
    </div>
  );
}
