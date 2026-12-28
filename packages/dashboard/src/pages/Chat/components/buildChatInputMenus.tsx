import { type ReactNode } from "react";
import {
  Square,
  Paperclip,
  FileUp,
  FolderUp,
  Upload,
  Zap,
  Link2,
  Sparkles,
  Wand2,
  CircleDot,
  Play,
  Loader2,
  Cpu,
  GraduationCap,
  BookOpen,
  Bot,
  ChevronRight,
} from "lucide-react";
import cx from "classnames";
import styles from "../index.module.less";
import {
  type ChatInputActions,
  type CompactPickerKey,
} from "./useChatInputActions";
import { type useChatModelMenus } from "./useChatModelMenus";

function PlusMenuCount({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <span className={cx(styles.mobileOverflowItemCount, className)}>
      <span className={styles.mobileOverflowItemCountText}>{count}</span>
    </span>
  );
}

export function buildChatInputMenus(
  actions: ChatInputActions,
  model: ReturnType<typeof useChatModelMenus>,
) {
  const {
    disabled,
    polishing,
    uploading,
    browserRecording,
    browserReplayBusy,
    browserLastRecordingId,
    onStartBrowserRecording,
    onStopBrowserRecording,
    onReplayBrowserRecording,
    lockThreadSettings,
    selectedConnectors,
    selectedKnowledgeBaseIds,
    managed,
    onFileSelect,
    onFolderSelect,
    onPolish,
    t,
    settingsLockedHint,
    enterpriseShell,
    showQuickPickers,
    compactPicker,
    useCompactControls,
    showModelPicker,
    showConnectorPicker,
    showKnowledgePicker,
    showSkillPicker,
    showExpertPicker,
    showSubagentPicker,
    mentionedExperts,
    mentionedSubagents,
    activeSkillSlugs,
    showModePicker,
    polishDisabled,
    designChips,
    inPlusMenu,
    cancelHoverPicker,
    closePlusMenu,
    openCompactPicker,
    showPicker,
    hoverPicker,
    selectedModelTriggerLabel,
  } = actions;
  const { ModeIcon, modeLabel } = model;
  const renderPlusMenu = () => (
    <div className={styles.mobileOverflowMenu}>
      {designChips && (
        <>
          <button
            type="button"
            className={styles.mobileOverflowItem}
            disabled={uploading}
            onClick={() => {
              closePlusMenu();
              onFileSelect();
            }}
          >
            <span className={styles.mobileOverflowItemMain}>
              <FileUp size={16} />
              <span>{t("upload.files", "Files")}</span>
            </span>
          </button>
          <button
            type="button"
            className={styles.mobileOverflowItem}
            disabled={uploading}
            onClick={() => {
              closePlusMenu();
              onFolderSelect();
            }}
          >
            <span className={styles.mobileOverflowItemMain}>
              <FolderUp size={16} />
              <span>{t("upload.folder", "Folder")}</span>
            </span>
          </button>
        </>
      )}
      {showModePicker && inPlusMenu("mode") && (
        <button
          type="button"
          className={cx(
            styles.mobileOverflowItem,
            compactPicker === "mode" && styles.mobileOverflowItemActive,
          )}
          title={settingsLockedHint}
          onClick={() => {
            if (lockThreadSettings) return;
            openCompactPicker("mode");
          }}
        >
          <span className={styles.mobileOverflowItemMain}>
            <ModeIcon size={16} />
            <span>{t("chat.conversationMode.picker")}</span>
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <span className={styles.mobileOverflowItemMetaLabel}>
              {modeLabel}
            </span>
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {showModelPicker && inPlusMenu("model") && (
        <button
          type="button"
          className={cx(
            styles.mobileOverflowItem,
            compactPicker === "model" && styles.mobileOverflowItemActive,
          )}
          title={settingsLockedHint}
          onClick={() => {
            if (lockThreadSettings) return;
            openCompactPicker("model");
          }}
        >
          <span className={styles.mobileOverflowItemMain}>
            <Cpu size={16} />
            <span>{t("chat.selectModel", "Model")}</span>
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <span className={styles.mobileOverflowItemMetaLabel}>
              {selectedModelTriggerLabel}
            </span>
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {showConnectorPicker && inPlusMenu("connector") && (
        <button
          type="button"
          className={cx(
            styles.mobileOverflowItem,
            compactPicker === "connector" && styles.mobileOverflowItemActive,
          )}
          onClick={() => openCompactPicker("connector")}
        >
          <span className={styles.mobileOverflowItemMain}>
            <Link2 size={16} />
            <span>{t("connectors.chatPicker")}</span>
            <PlusMenuCount count={selectedConnectors.length} />
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {showKnowledgePicker && inPlusMenu("knowledge") && (
        <button
          type="button"
          className={cx(
            styles.mobileOverflowItem,
            compactPicker === "knowledge" && styles.mobileOverflowItemActive,
          )}
          onClick={() => openCompactPicker("knowledge")}
        >
          <span className={styles.mobileOverflowItemMain}>
            <BookOpen size={16} />
            <span>{t("chat.knowledgePicker")}</span>
            <PlusMenuCount count={selectedKnowledgeBaseIds.length} />
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {showExpertPicker && !showQuickPickers && (
        <button
          type="button"
          className={cx(
            styles.mobileOverflowItem,
            compactPicker === "expert" && styles.mobileOverflowItemActive,
          )}
          onClick={() => openCompactPicker("expert")}
        >
          <span className={styles.mobileOverflowItemMain}>
            <GraduationCap size={16} />
            <span>{t("chat.expertPicker")}</span>
            <PlusMenuCount
              count={mentionedExperts.length}
              className={styles.mobileOverflowItemCountExpert}
            />
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {showSkillPicker && !showQuickPickers && (
        <button
          type="button"
          className={cx(
            styles.mobileOverflowItem,
            compactPicker === "skill" && styles.mobileOverflowItemActive,
          )}
          onClick={() => openCompactPicker("skill")}
        >
          <span className={styles.mobileOverflowItemMain}>
            <Sparkles size={16} />
            <span>{t("chat.skillPicker")}</span>
            <PlusMenuCount count={activeSkillSlugs.length} />
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {showSubagentPicker && (
        <button
          type="button"
          className={cx(
            styles.mobileOverflowItem,
            compactPicker === "subagent" && styles.mobileOverflowItemActive,
          )}
          onClick={() => openCompactPicker("subagent")}
        >
          <span className={styles.mobileOverflowItemMain}>
            <Bot size={16} />
            <span>{t("chat.subagentPicker")}</span>
            <PlusMenuCount
              count={mentionedSubagents.length}
              className={styles.mobileOverflowItemCountSubagent}
            />
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {!managed && (
        <button
          type="button"
          className={cx(
            styles.mobileOverflowItem,
            compactPicker === "shortcut" && styles.mobileOverflowItemActive,
          )}
          onClick={() => openCompactPicker("shortcut")}
        >
          <span className={styles.mobileOverflowItemMain}>
            <Zap size={16} />
            <span>{t("shortcut.title", "快捷指令")}</span>
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {!designChips && (
        <button
          type="button"
          className={cx(
            styles.mobileOverflowItem,
            compactPicker === "upload" && styles.mobileOverflowItemActive,
          )}
          onClick={() => openCompactPicker("upload")}
        >
          <span className={styles.mobileOverflowItemMain}>
            <Paperclip size={16} />
            <span>{t("upload.action", "Upload")}</span>
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <ChevronRight size={16} />
          </span>
        </button>
      )}
      {useCompactControls && (
        <button
          type="button"
          className={styles.mobileOverflowItem}
          disabled={polishDisabled}
          onClick={() => {
            onPolish();
            closePlusMenu();
          }}
        >
          <span className={styles.mobileOverflowItemMain}>
            <Wand2
              size={16}
              className={polishing ? styles.spinIcon : undefined}
            />
            <span>{t("chat.polish.tooltip")}</span>
          </span>
        </button>
      )}
      {renderBrowserRecordingItems()}
    </div>
  );

  const renderBrowserRecordingItems = () => {
    const onHover = enterpriseShell ? () => hoverPicker(null) : undefined;
    return (
      <>
        {(onStartBrowserRecording || onStopBrowserRecording) && (
          <button
            type="button"
            className={styles.mobileOverflowItem}
            disabled={disabled || browserReplayBusy}
            onMouseEnter={onHover}
            onClick={() => {
              if (browserRecording) onStopBrowserRecording?.();
              else onStartBrowserRecording?.();
              closePlusMenu();
            }}
          >
            <span className={styles.mobileOverflowItemMain}>
              {browserRecording ? (
                <Square size={16} />
              ) : (
                <CircleDot size={16} />
              )}
              <span>
                {browserRecording
                  ? t("browser.recordReplay.stop", "停止浏览器录制")
                  : t("browser.recordReplay.start", "开始浏览器录制")}
              </span>
            </span>
          </button>
        )}
        {onReplayBrowserRecording && (
          <button
            type="button"
            className={styles.mobileOverflowItem}
            disabled={
              disabled ||
              browserRecording ||
              browserReplayBusy ||
              !browserLastRecordingId
            }
            onMouseEnter={onHover}
            onClick={() => {
              onReplayBrowserRecording();
              closePlusMenu();
            }}
          >
            <span className={styles.mobileOverflowItemMain}>
              {browserReplayBusy ? (
                <Loader2 size={16} className={styles.spinIcon} />
              ) : (
                <Play size={16} />
              )}
              <span>
                {browserLastRecordingId
                  ? t("browser.recordReplay.replay", "回放最近一次浏览器录制")
                  : t(
                      "browser.recordReplay.noRecording",
                      "请先完成一次浏览器录制",
                    )}
              </span>
            </span>
          </button>
        )}
      </>
    );
  };

  /** One plus-menu row that opens a submenu (hover on desktop, tap on narrow). */
  const submenuRow = (
    key: CompactPickerKey,
    icon: ReactNode,
    label: string,
    options: {
      count?: number;
      countClassName?: string;
      meta?: string;
      locked?: boolean;
    } = {},
  ) => {
    const active =
      compactPicker === key ||
      (key === "upload" && compactPicker === "knowledge");
    return (
      <button
        key={key}
        type="button"
        className={cx(
          styles.mobileOverflowItem,
          active && styles.mobileOverflowItemActive,
        )}
        title={options.locked ? settingsLockedHint : undefined}
        aria-haspopup="menu"
        aria-expanded={active}
        data-testid={`composer-plus-${key}`}
        onMouseEnter={options.locked ? undefined : () => hoverPicker(key)}
        onMouseLeave={cancelHoverPicker}
        onClick={() => {
          if (!options.locked) showPicker(key);
        }}
      >
        <span className={styles.mobileOverflowItemMain}>
          {icon}
          <span>{label}</span>
          <PlusMenuCount
            count={options.count ?? 0}
            className={options.countClassName}
          />
        </span>
        <span className={styles.mobileOverflowItemMeta}>
          {options.meta ? (
            <span className={styles.mobileOverflowItemMetaLabel}>
              {options.meta}
            </span>
          ) : null}
          <ChevronRight size={16} aria-hidden />
        </span>
      </button>
    );
  };

  /**
   * Tabby plus menu (WorkBuddy-style): what to add to the message first,
   * then who and what does the work. Workspace and approval live under the card.
   */
  const renderEnterprisePlusMenu = () => {
    const capabilities = [
      showModePicker &&
        submenuRow("mode", <ModeIcon size={16} />, t("chat.composerMode"), {
          meta: modeLabel,
          locked: lockThreadSettings,
        }),
      showExpertPicker &&
        submenuRow(
          "expert",
          <GraduationCap size={16} />,
          t("chat.composerExperts"),
          {
            count: mentionedExperts.length,
            countClassName: styles.mobileOverflowItemCountExpert,
          },
        ),
      showSkillPicker &&
        submenuRow("skill", <Sparkles size={16} />, t("chat.composerSkills"), {
          count: activeSkillSlugs.length,
        }),
      showConnectorPicker &&
        submenuRow(
          "connector",
          <Link2 size={16} />,
          t("connectors.chatPicker"),
          {
            count: selectedConnectors.length,
          },
        ),
      showSubagentPicker &&
        submenuRow("subagent", <Bot size={16} />, t("chat.subagentPicker"), {
          count: mentionedSubagents.length,
          countClassName: styles.mobileOverflowItemCountSubagent,
        }),
    ].filter(Boolean);
    const hasBrowserRecording = Boolean(
      onStartBrowserRecording ||
      onStopBrowserRecording ||
      onReplayBrowserRecording,
    );
    return (
      <div
        className={cx(styles.mobileOverflowMenu, styles.composerPlusMenu)}
        role="menu"
      >
        {submenuRow(
          "upload",
          <Paperclip size={16} />,
          t("chat.composerAddFile"),
          {
            count: selectedKnowledgeBaseIds.length,
          },
        )}
        {!managed &&
          submenuRow("shortcut", <Zap size={16} />, t("shortcut.title"))}
        {capabilities.length > 0 && (
          <div className={styles.composerPlusDivider} role="separator" />
        )}
        {capabilities}
        {hasBrowserRecording && (
          <div className={styles.composerPlusDivider} role="separator" />
        )}
        {renderBrowserRecordingItems()}
      </div>
    );
  };

  const renderEnterpriseUploadMenu = () => (
    <div
      className={cx(styles.mobileOverflowMenu, styles.composerPlusMenu)}
      role="menu"
    >
      <button
        type="button"
        role="menuitem"
        className={styles.mobileOverflowItem}
        disabled={uploading || disabled}
        onClick={() => {
          closePlusMenu();
          onFileSelect();
        }}
      >
        <span className={styles.mobileOverflowItemMain}>
          <Upload size={16} />
          <span>{t("chat.composerLocalFiles")}</span>
        </span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.mobileOverflowItem}
        disabled={uploading || disabled}
        onClick={() => {
          closePlusMenu();
          onFolderSelect();
        }}
      >
        <span className={styles.mobileOverflowItemMain}>
          <FolderUp size={16} />
          <span>{t("upload.folder")}</span>
        </span>
      </button>
      {showKnowledgePicker && (
        <button
          type="button"
          role="menuitem"
          className={styles.mobileOverflowItem}
          onClick={() => showPicker("knowledge")}
        >
          <span className={styles.mobileOverflowItemMain}>
            <BookOpen size={16} />
            <span>{t("chat.composerLibrary")}</span>
            <PlusMenuCount count={selectedKnowledgeBaseIds.length} />
          </span>
          <span className={styles.mobileOverflowItemMeta}>
            <ChevronRight size={16} aria-hidden />
          </span>
        </button>
      )}
    </div>
  );

  const renderUploadMenu = (close: () => void) => (
    <div className={styles.mobileOverflowMenu} role="menu">
      <button
        type="button"
        role="menuitem"
        className={styles.mobileOverflowItem}
        onClick={() => {
          close();
          onFileSelect();
        }}
      >
        <span className={styles.mobileOverflowItemMain}>
          <FileUp size={16} />
          <span>{t("upload.files", "Files")}</span>
        </span>
      </button>
      <button
        type="button"
        role="menuitem"
        className={styles.mobileOverflowItem}
        onClick={() => {
          close();
          onFolderSelect();
        }}
      >
        <span className={styles.mobileOverflowItemMain}>
          <FolderUp size={16} />
          <span>{t("upload.folder", "Folder")}</span>
        </span>
      </button>
    </div>
  );

  return {
    renderPlusMenu,
    renderEnterprisePlusMenu,
    renderEnterpriseUploadMenu,
    renderUploadMenu,
  };
}
