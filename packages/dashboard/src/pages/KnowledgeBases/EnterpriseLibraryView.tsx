import { Button, Input, Modal, Select, Spin, Tooltip } from "antd";
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  FilePlus2,
  FolderPlus,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Save,
  Search,
  SlidersHorizontal,
  Sparkles,
  Upload,
  Users,
} from "lucide-react";
import DocumentPreviewCore from "../../components/DocumentPreviewCore";
import Markdown from "../../components/Markdown";
import styles from "./EnterpriseLibraryView.module.less";
import { useEnterpriseLibrary, docBasename } from "./useEnterpriseLibrary";
import { EnterpriseLibraryTree } from "./EnterpriseLibraryTree";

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
  const library = useEnterpriseLibrary();
  const {
    t,
    bases,
    loadingBases,
    basesLoadFailed,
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
    activeKbId,
    activeDoc,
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
    activeKb,
    activeDocKind,
    fetchPreviewBlob,
    handleCreateKb,
    writableBases,
    openCreateDoc,
    docTarget,
    canCreateDoc,
    submitNewDoc,
    handleUploadFile,
    handleRenameKb,
    handleRenameDoc,
    handleSaveText,
    handleDownload,
    handleAskInChat,
    totalDocs,
    wordCount,
    canEditActive,
  } = library;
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
                  {mineOpen && (
                    <EnterpriseLibraryTree
                      library={library}
                      items={myBases}
                      isTeam={false}
                    />
                  )}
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
                  {teamOpen && (
                    <EnterpriseLibraryTree
                      library={library}
                      items={teamBases}
                      isTeam
                    />
                  )}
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
