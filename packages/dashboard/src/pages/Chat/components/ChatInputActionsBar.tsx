import {
  ArrowUp,
  Send,
  Square,
  ListPlus,
  AtSign,
  MessageSquarePlus,
  Paperclip,
  X,
  Zap,
  Link2,
  Sparkles,
  Mic,
  CircleDot,
  Play,
  Loader2,
  Cpu,
  GraduationCap,
  BookOpen,
  Bot,
  Plus,
  ChevronLeft,
  ChevronDown,
  Layers,
} from "lucide-react";
import { Tooltip, Popover } from "antd";
import cx from "classnames";
import { acpSessionModeText } from "../../../api/modules/acp";
import ContextWindowRing from "./ContextWindowRing";
import SkillPickerPopover from "./SkillPickerPopover";
import ExpertPickerPopover from "./ExpertPickerPopover";
import SubagentPickerPopover from "./SubagentPickerPopover";
import ConnectorPickerPopover from "./ConnectorPickerPopover";
import KnowledgePickerPopover from "./KnowledgePickerPopover";
import { ConversationModeMenu } from "./ConversationModePicker";
import { SessionModeMenu } from "./SessionModeMenu";
import { isSttAvailable } from "../../../hooks/useVoiceInput";
import styles from "../index.module.less";
import {
  type ChatInputActions,
  type CompactPickerKey,
} from "./useChatInputActions";
import { type useChatModelMenus, resolveModelLogo } from "./useChatModelMenus";
import { type buildChatInputMenus } from "./buildChatInputMenus";

// These browser APIs never change at runtime — compute once.
const _sttAvailable = isSttAvailable();
export function ChatInputActionsBar({
  actions,
  model,
  menus,
}: {
  actions: ChatInputActions;
  model: ReturnType<typeof useChatModelMenus>;
  menus: ReturnType<typeof buildChatInputMenus>;
}) {
  const {
    isMobile,
    isStreaming,
    shouldQueue,
    isTeam,
    disabled,
    canSend,
    uploading,
    recording,
    transcribing,
    voiceHoldToTalk,
    browserRecording,
    browserReplayBusy,
    browserLastRecordingId,
    onStartBrowserRecording,
    onStopBrowserRecording,
    onReplayBrowserRecording,
    agentId,
    threadId,
    contextUsedTokens,
    decisionSaved,
    contextMaxTokens,
    onCompact,
    conversationMode,
    sessionModes,
    sessionMode,
    onSessionModeChange,
    lockThreadSettings,
    availableConnectors,
    selectedConnectors,
    onConnectorsChange,
    availableKnowledgeBases,
    selectedKnowledgeBaseIds,
    onKnowledgeBaseIdsChange,
    availableSkills,
    onInsertSkillCommand,
    availableExperts,
    availableSubagents,
    managed,
    onNewChat,
    onToggleVoice,
    onCancel,
    onSubmit,
    t,
    i18n,
    settingsLockedHint,
    modeChange,
    enterpriseShell,
    remoteManaged,
    actionsRowRef,
    setPlusMenuEl,
    setPlusPanelEl,
    plusPanelMaxHeight,
    plusPanelAlignBottom,
    isCompact,
    showQuickPickers,
    contextOpen,
    setContextOpen,
    handleVoicePressStart,
    handleVoicePressEnd,
    overflowPopoverOpen,
    setOverflowPopoverOpen,
    compactPicker,
    inlinePicker,
    setInlinePicker,
    useCompactControls,
    inPlacePicker,
    showModelPicker,
    showConnectorPicker,
    showKnowledgePicker,
    showSkillPicker,
    showExpertPicker,
    mentionedExperts,
    mentionedSubagents,
    activeSkillSlugs,
    showManagedModes,
    showModePicker,
    activeSessionMode,
    overflowKeys,
    designChips,
    showContextChip,
    contextCount,
    flattenOverflow,
    showOverflowMenu,
    overflowBadgeCount,
    cancelHoverPicker,
    closeCompactPicker,
    closePlusMenu,
    handleExpertSelect,
    handleSubagentSelect,
    compactPickerTitle,
    shownModel,
    selectedModelChipLabel,
    selectedModelTriggerLabel,
  } = actions;
  const { modelMenu, shortcutMenu, ModeIcon, workspaceControls } = model;
  const {
    renderPlusMenu,
    renderEnterprisePlusMenu,
    renderEnterpriseUploadMenu,
    renderUploadMenu,
  } = menus;
  const renderPickerBody = (key: CompactPickerKey) => {
    switch (key) {
      case "mode":
        return showManagedModes ? (
          <SessionModeMenu
            modes={sessionModes ?? []}
            modeId={sessionMode}
            language={i18n.language}
            onChange={(modeId) => {
              onSessionModeChange?.(modeId);
              closePlusMenu();
            }}
          />
        ) : (
          <ConversationModeMenu
            conversationMode={conversationMode}
            onChange={(mode) => {
              modeChange?.(mode);
              closePlusMenu();
            }}
          />
        );
      case "model":
        return modelMenu;
      case "connector":
        return (
          <ConnectorPickerPopover
            connectors={availableConnectors ?? []}
            selectedConnectors={selectedConnectors}
            onConnectorsChange={onConnectorsChange!}
            onNavigateAway={closePlusMenu}
          />
        );
      case "knowledge":
        return (
          <KnowledgePickerPopover
            knowledgeBases={availableKnowledgeBases ?? []}
            selectedKnowledgeBaseIds={selectedKnowledgeBaseIds}
            onKnowledgeBaseIdsChange={onKnowledgeBaseIdsChange!}
            onNavigateAway={closePlusMenu}
            remoteManaged={remoteManaged}
          />
        );
      case "skill":
        return (
          <SkillPickerPopover
            skills={availableSkills ?? []}
            activeSlugs={activeSkillSlugs}
            onSelectSkill={(slug) => {
              onInsertSkillCommand?.(slug);
              closePlusMenu();
            }}
            onNavigateAway={closePlusMenu}
            remoteManaged={remoteManaged}
          />
        );
      case "expert":
        return (
          <ExpertPickerPopover
            agents={availableExperts ?? []}
            selectedAgentIds={mentionedExperts}
            onSelect={handleExpertSelect}
            onNavigateAway={closePlusMenu}
            remoteManaged={remoteManaged}
          />
        );
      case "subagent":
        return (
          <SubagentPickerPopover
            subagents={availableSubagents ?? []}
            selectedSlugs={mentionedSubagents}
            onSelect={handleSubagentSelect}
            onNavigateAway={closePlusMenu}
            remoteManaged={remoteManaged}
          />
        );
      case "shortcut":
        return shortcutMenu;
      case "upload":
        return enterpriseShell
          ? renderEnterpriseUploadMenu()
          : renderUploadMenu(closePlusMenu);
      default:
        return null;
    }
  };

  const renderCompactPickerContent = () =>
    compactPicker ? renderPickerBody(compactPicker) : null;

  const quickPicker = (key: "expert" | "skill") => {
    const expert = key === "expert";
    const label = t(expert ? "chat.composerExperts" : "chat.composerSkills");
    const active = expert
      ? mentionedExperts.length > 0
      : activeSkillSlugs.length > 0;
    return (
      <Popover
        trigger="click"
        placement="top"
        arrow={false}
        destroyOnHidden
        open={inlinePicker === key}
        onOpenChange={(open) => setInlinePicker(open ? key : null)}
        overlayClassName={styles.skillPickerPopover}
        styles={{ body: { padding: 0, overflow: "hidden" } }}
        content={renderPickerBody(key)}
      >
        <button
          type="button"
          className={cx(
            styles.composerChip,
            styles.quickPicker,
            active && styles.composerChipActive,
          )}
          disabled={disabled}
          data-testid={`composer-${key}`}
          aria-label={label}
          aria-expanded={inlinePicker === key}
          title={label}
        >
          {expert ? (
            <AtSign size={15} aria-hidden />
          ) : (
            <span className={styles.quickSlash} aria-hidden>
              /
            </span>
          )}
          <span className={styles.quickPickerLabel}>{label}</span>
        </button>
      </Popover>
    );
  };

  const voiceLabel = !_sttAvailable
    ? t("voice.sttNotAvailable", "此设备不支持语音输入（需要 HTTPS）")
    : voiceHoldToTalk
      ? recording
        ? t("voice.releaseToStop", "松开结束")
        : t("voice.holdToTalk", "按住说话")
      : recording
        ? t("voice.stopRecording", "停止录音")
        : transcribing
          ? t("voice.transcribing", "识别中…")
          : t("voice.startRecording", "语音输入");
  const queueDraft = shouldQueue ?? (isStreaming && !isTeam);
  const sendLabel = uploading
    ? t("chat.composerWaitUpload")
    : queueDraft
      ? t("chat.queue.action")
      : t("chat.send", "Send");
  const renderSecondaryActions = () => {
    const plusButton = (
      <button
        className={cx(
          styles.secondaryBtn,
          enterpriseShell && styles.composerPlusBtn,
          overflowBadgeCount > 0 && styles.secondaryBtnActive,
        )}
        type="button"
        aria-label={t("chat.composerMore", "更多工具")}
        aria-expanded={overflowPopoverOpen}
        data-testid="composer-plus"
      >
        {enterpriseShell && overflowPopoverOpen ? (
          <X size={18} strokeWidth={1.6} aria-hidden />
        ) : (
          <Plus size={18} strokeWidth={1.5} aria-hidden />
        )}
        {overflowBadgeCount > 0 && (
          <span className={styles.toolbarBadge}>{overflowBadgeCount}</span>
        )}
      </button>
    );

    const overflowIcon = (key: CompactPickerKey) => {
      switch (key) {
        case "mode":
          return <ModeIcon size={16} />;
        case "model":
          return <Cpu size={16} />;
        case "connector":
          return <Link2 size={16} />;
        case "knowledge":
          return <BookOpen size={16} />;
        case "skill":
          return <Sparkles size={16} />;
        case "expert":
          return <GraduationCap size={16} />;
        case "subagent":
          return <Bot size={16} />;
        case "shortcut":
          return <Zap size={16} />;
        case "upload":
          return <Paperclip size={16} />;
      }
    };

    return (
      <>
        {flattenOverflow &&
          overflowKeys.map((key) => (
            <Popover
              key={key}
              trigger="click"
              placement="topLeft"
              arrow={false}
              open={inlinePicker === key}
              onOpenChange={(open) => setInlinePicker(open ? key : null)}
              overlayClassName={styles.skillPickerPopover}
              content={renderPickerBody(key)}
            >
              <Tooltip title={compactPickerTitle[key]} mouseEnterDelay={0.4}>
                <button
                  className={styles.secondaryBtn}
                  type="button"
                  aria-label={compactPickerTitle[key]}
                >
                  {overflowIcon(key)}
                </button>
              </Tooltip>
            </Popover>
          ))}
        {showOverflowMenu && (
          <Popover
            trigger="click"
            placement={inPlacePicker ? "top" : "topLeft"}
            arrow={false}
            open={overflowPopoverOpen}
            overlayClassName={styles.plusMenuPopover}
            styles={
              inPlacePicker
                ? { body: { padding: 0, overflow: "hidden" } }
                : undefined
            }
            content={
              <div className={styles.plusFlyout}>
                {!inPlacePicker || !compactPicker ? (
                  <div ref={setPlusMenuEl} className={styles.plusFlyoutMenu}>
                    {enterpriseShell
                      ? renderEnterprisePlusMenu()
                      : renderPlusMenu()}
                  </div>
                ) : null}
                {compactPicker ? (
                  <div
                    ref={inPlacePicker ? undefined : setPlusPanelEl}
                    className={cx(
                      inPlacePicker && styles.plusFlyoutPanelInPlace,
                      !inPlacePicker && styles.plusFlyoutPanel,
                      !inPlacePicker &&
                        plusPanelAlignBottom &&
                        styles.plusFlyoutPanelAlignBottom,
                    )}
                    style={
                      !inPlacePicker && plusPanelMaxHeight
                        ? { maxHeight: plusPanelMaxHeight }
                        : undefined
                    }
                    data-testid="composer-plus-panel"
                    data-align={plusPanelAlignBottom ? "bottom" : "top"}
                    // Moving from a row into its submenu must not re-target hover.
                    onMouseEnter={cancelHoverPicker}
                  >
                    {inPlacePicker ? (
                      <button
                        type="button"
                        className={styles.compactPickerBack}
                        onClick={closeCompactPicker}
                      >
                        <ChevronLeft size={16} />
                        <span>{compactPickerTitle[compactPicker]}</span>
                      </button>
                    ) : null}
                    <div className={styles.plusFlyoutPanelBody}>
                      {renderCompactPickerContent()}
                    </div>
                  </div>
                ) : null}
              </div>
            }
            onOpenChange={(open) => {
              setOverflowPopoverOpen(open);
              if (!open) closeCompactPicker();
            }}
          >
            <Tooltip
              title={
                enterpriseShell && overflowPopoverOpen
                  ? ""
                  : t("chat.composerMore", "更多工具")
              }
              mouseEnterDelay={0.4}
            >
              {plusButton}
            </Tooltip>
          </Popover>
        )}
        {showQuickPickers && showExpertPicker && quickPicker("expert")}
        {showQuickPickers && showSkillPicker && quickPicker("skill")}
        {designChips && showModePicker && (
          <Popover
            trigger="click"
            placement="topLeft"
            arrow={false}
            open={inlinePicker === "mode"}
            onOpenChange={(open) => setInlinePicker(open ? "mode" : null)}
            overlayClassName={styles.skillPickerPopover}
            content={renderPickerBody("mode")}
          >
            <button
              className={styles.composerChip}
              type="button"
              disabled={lockThreadSettings}
              title={settingsLockedHint}
              data-testid="composer-mode-chip"
            >
              <span>
                {showManagedModes
                  ? activeSessionMode
                    ? acpSessionModeText(
                        activeSessionMode,
                        i18n.language,
                        "name",
                      )
                    : sessionMode
                  : t(`chat.conversationMode.${conversationMode}Short`)}
              </span>
              <ChevronDown size={14} aria-hidden />
            </button>
          </Popover>
        )}
        {showContextChip && (
          <Popover
            trigger="click"
            placement="topLeft"
            arrow={false}
            open={contextOpen}
            onOpenChange={setContextOpen}
            overlayClassName={styles.skillPickerPopover}
            content={
              <div className={styles.contextChipPanel}>
                {showConnectorPicker && renderPickerBody("connector")}
                {showKnowledgePicker && renderPickerBody("knowledge")}
              </div>
            }
          >
            <button
              className={cx(
                styles.composerChip,
                contextCount > 0 && styles.composerChipActive,
              )}
              type="button"
              data-testid="composer-context-chip"
            >
              <Layers size={14} aria-hidden />
              <span>
                {t(contextCount ? "chat.contextChip" : "chat.contextAdd", {
                  count: contextCount,
                })}
              </span>
              <ChevronDown size={14} aria-hidden />
            </button>
          </Popover>
        )}
        {!enterpriseShell && workspaceControls}
      </>
    );
  };

  const actionsRow = (
    <div
      ref={actionsRowRef}
      className={cx(
        styles.actionsRow,
        (isMobile || isCompact) && styles.actionsRowCompact,
        enterpriseShell && styles.simpleComposer,
      )}
    >
      <div className={styles.secondaryActions}>{renderSecondaryActions()}</div>
      {conversationMode !== "craft" && !isCompact ? (
        <p className={styles.modeHint} data-testid="conversation-mode-hint">
          <ModeIcon size={14} aria-hidden />
          <span>{t(`chat.conversationMode.${conversationMode}Reminder`)}</span>
        </p>
      ) : null}
      <div className={styles.inputActions}>
        {!managed && (
          <ContextWindowRing
            alwaysVisible={enterpriseShell}
            usedTokens={contextUsedTokens}
            usageEstimated={contextUsedTokens == null}
            maxTokens={contextMaxTokens}
            agentId={agentId}
            threadId={threadId}
            selectedConnectors={selectedConnectors}
            isMobile={isMobile}
            decisionSaved={decisionSaved}
            onCompact={onCompact}
            compactDisabled={isStreaming || disabled}
          />
        )}
        {(enterpriseShell || designChips) && showModelPicker ? (
          <Popover
            trigger="click"
            placement={enterpriseShell ? "top" : "topRight"}
            styles={enterpriseShell ? { body: { padding: 6 } } : undefined}
            arrow={false}
            open={inlinePicker === "model"}
            onOpenChange={(open) => setInlinePicker(open ? "model" : null)}
            overlayClassName={styles.skillPickerPopover}
            content={renderPickerBody("model")}
          >
            <button
              className={styles.composerChip}
              type="button"
              disabled={lockThreadSettings}
              title={
                settingsLockedHint ||
                (enterpriseShell ? selectedModelTriggerLabel : undefined)
              }
              aria-label={
                enterpriseShell
                  ? t("chat.composerModel", { model: selectedModelChipLabel })
                  : undefined
              }
              aria-expanded={inlinePicker === "model"}
              data-testid="composer-model-chip"
            >
              {enterpriseShell && shownModel ? (
                <img
                  src={resolveModelLogo(shownModel)}
                  alt=""
                  className={styles.composerChipLogo}
                />
              ) : null}
              <span className={styles.composerChipLabel}>
                {selectedModelChipLabel}
              </span>
              <ChevronDown size={14} aria-hidden />
            </button>
          </Popover>
        ) : null}
        {!enterpriseShell && useCompactControls ? (
          <Tooltip title={t("chatWelcome.newChat")} mouseEnterDelay={0.4}>
            <button
              aria-label={t("chatWelcome.newChat")}
              className={styles.newChatBtn}
              onClick={onNewChat}
              type="button"
            >
              <MessageSquarePlus size={15} strokeWidth={1.6} />
            </button>
          </Tooltip>
        ) : null}
        <Tooltip title={voiceLabel} mouseEnterDelay={0.4}>
          <button
            className={cx(
              styles.secondaryBtn,
              (recording || transcribing) && styles.secondaryBtnActive,
            )}
            type="button"
            aria-label={voiceLabel}
            // Dictation only fills the composer, so it stays available while a
            // reply is still streaming.
            disabled={disabled || transcribing || !_sttAvailable}
            onClick={voiceHoldToTalk ? undefined : onToggleVoice}
            onPointerDown={
              voiceHoldToTalk
                ? (event) => {
                    event.preventDefault();
                    handleVoicePressStart();
                  }
                : undefined
            }
            onPointerUp={voiceHoldToTalk ? handleVoicePressEnd : undefined}
            onPointerLeave={voiceHoldToTalk ? handleVoicePressEnd : undefined}
            onPointerCancel={voiceHoldToTalk ? handleVoicePressEnd : undefined}
            onContextMenu={
              voiceHoldToTalk ? (event) => event.preventDefault() : undefined
            }
            style={
              voiceHoldToTalk
                ? { touchAction: "none", userSelect: "none" }
                : undefined
            }
          >
            <Mic size={18} strokeWidth={1.5} />
          </button>
        </Tooltip>
        {(onStartBrowserRecording || onStopBrowserRecording) &&
          browserRecording && (
            <Tooltip
              title={
                browserRecording
                  ? t("browser.recordReplay.stop", "停止浏览器录制")
                  : t("browser.recordReplay.start", "开始浏览器录制")
              }
              mouseEnterDelay={0.4}
            >
              <button
                className={cx(
                  styles.secondaryBtn,
                  browserRecording && styles.secondaryBtnRecording,
                )}
                type="button"
                disabled={disabled || browserReplayBusy}
                onClick={
                  browserRecording
                    ? onStopBrowserRecording
                    : onStartBrowserRecording
                }
              >
                {browserRecording ? (
                  <Square size={14} strokeWidth={1.6} />
                ) : (
                  <CircleDot size={17} strokeWidth={1.5} />
                )}
              </button>
            </Tooltip>
          )}
        {onReplayBrowserRecording && browserReplayBusy && (
          <Tooltip
            title={
              browserLastRecordingId
                ? t("browser.recordReplay.replay", "回放最近一次浏览器录制")
                : t(
                    "browser.recordReplay.noRecording",
                    "请先完成一次浏览器录制",
                  )
            }
            mouseEnterDelay={0.4}
          >
            <button
              className={cx(
                styles.secondaryBtn,
                browserReplayBusy && styles.secondaryBtnActive,
              )}
              type="button"
              disabled={
                disabled ||
                browserRecording ||
                browserReplayBusy ||
                !browserLastRecordingId
              }
              onClick={onReplayBrowserRecording}
            >
              {browserReplayBusy ? (
                <Loader2 size={16} className={styles.spinIcon} />
              ) : (
                <Play size={16} />
              )}
            </button>
          </Tooltip>
        )}
        {isStreaming && (
          <Tooltip
            title={isTeam ? t("chat.stopTeamHint") : t("chat.stop", "Stop")}
            mouseEnterDelay={0.3}
          >
            <button
              className={cx(styles.sendBtn, canSend && styles.stopWhileTyping)}
              onClick={onCancel}
              type="button"
              aria-label={t("chat.stop", "Stop")}
            >
              <Square size={15} fill="currentColor" />
            </button>
          </Tooltip>
        )}
        {(!isStreaming || canSend) && (
          <button
            className={cx(styles.sendBtn, queueDraft && styles.queueSend)}
            type="button"
            onClick={onSubmit}
            disabled={!canSend || uploading}
            aria-label={sendLabel}
            title={sendLabel}
          >
            {queueDraft ? (
              <>
                <ListPlus size={17} />
                <span>{sendLabel}</span>
              </>
            ) : enterpriseShell ? (
              <ArrowUp size={18} strokeWidth={2.2} />
            ) : (
              <Send size={18} />
            )}
          </button>
        )}
      </div>
    </div>
  );

  if (!enterpriseShell || !workspaceControls) return actionsRow;
  // Workspace and approval sit on a tray tucked under the composer card.
  return (
    <>
      {actionsRow}
      <div className={styles.composerFooter} data-testid="composer-footer">
        {workspaceControls}
      </div>
    </>
  );
}
