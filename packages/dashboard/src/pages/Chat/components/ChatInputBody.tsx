import { Maximize2, Minimize2, Wand2, Loader2 } from "lucide-react";
import cx from "classnames";
import SlashCommandMenu from "./SlashCommandMenu";
import MentionPickerMenu from "./MentionPickerMenu";
import ChatInputPreviewBar from "./ChatInputPreviewBar";
import ChatInputActionsRow from "./ChatInputActionsRow";
import ChatQueuedMessages from "./ChatQueuedMessages";
import { isSlashCommandText } from "../utils/slashText";
import wavingTabby from "../assets/tabby-wave.webp";
import styles from "../index.module.less";
import { type ChatInputState } from "./useChatInput";
import { type useChatInputSubmit } from "./useChatInputSubmit";

export function ChatInputBody({
  state,
  submit,
}: {
  state: ChatInputState;
  submit: ReturnType<typeof useChatInputSubmit>;
}) {
  const {
    onSend,
    queuedItems,
    onRemoveQueued,
    onReclaimQueued,
    onSteerQueued,
    onCancel,
    onNewChat,
    browserRecording,
    browserReplayBusy,
    browserLastRecordingId,
    onStartBrowserRecording,
    onStopBrowserRecording,
    onReplayBrowserRecording,
    isTeam,
    disabled,
    availableModels,
    selectedModel,
    onModelChange,
    reasoningMode,
    reasoningEffort,
    modelReasoning,
    onModelReasoningChange,
    onReasoningChange,
    conversationMode,
    onConversationModeChange,
    sessionModes,
    sessionMode,
    onSessionModeChange,
    hitlPolicy,
    onHitlPolicyChange,
    workspaceChip,
    lockThreadSettings,
    availableConnectors,
    selectedConnectors,
    onConnectorsChange,
    availableKnowledgeBases,
    selectedKnowledgeBaseIds,
    onKnowledgeBaseIdsChange,
    availableSkills,
    availableExperts,
    availableSubagents,
    agentId,
    threadId,
    defaultModel,
    contextUsedTokens,
    contextMaxTokens,
    leading,
    showPeekingMascot,
    taskDock,
    decisionSaved,
    managed,
    t,
    isMobile,
    shellRef,
    text,
    polishing,
    expanded,
    setExpanded,
    shouldQueue,
    busy,
    userHasEditedRef,
    recording,
    transcribing,
    realtimeVoice,
    startVoice,
    stopVoice,
    toggleVoice,
    textareaRef,
    attachments,
    uploading,
    uploadProgress,
    fileInputRef,
    folderInputRef,
    handleFileSelect,
    handleFolderSelect,
    handleFileChange,
    removeAttachment,
    handlePaste,
    handleDragEnter,
    handleDragLeave,
    handleDragOver,
    handleDrop,
    slashMenuOpen,
    slashMenuIndex,
    setSlashMenuIndex,
    mentionMenuOpen,
    mentionMenuIndex,
    setMentionMenuIndex,
    mentionQuery,
    mentionAgents,
    slashMenuFlat,
    slashMenuGroups,
    slashPickerGroups,
    slashMenuItems,
    mentionItems,
    filesLoading,
    filesError,
    filesTruncated,
    handleMentionSelect,
    handleSlashSelect,
    handleTextChange,
    handleKeyDown,
    insertSkillCommand,
    insertExpertMention,
    insertSubagentMention,
  } = state;
  const {
    submitMessage,
    handleReclaimQueued,
    handlePolish,
    canSend,
    showDrop,
    expandLabel,
    enterprise,
    promptHint,
  } = submit;
  return (
    <div
      ref={shellRef}
      id="octop-chat-file-drop"
      data-file-drop-target=""
      data-octop-chat-drop="1"
      className={cx(styles.chatInput, showDrop && styles.dropActive)}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      {leading ? <div className={styles.composerLeading}>{leading}</div> : null}
      {taskDock ? (
        <div className={styles.composerTaskDock}>{taskDock}</div>
      ) : null}
      <div className={styles.inputWrapper}>
        {showPeekingMascot &&
        !disabled &&
        !isMobile &&
        !expanded &&
        !showDrop &&
        !leading &&
        !taskDock ? (
          <img
            src={wavingTabby}
            alt=""
            aria-hidden
            draggable={false}
            className={styles.composerPeekingMascot}
          />
        ) : null}
        {showDrop && (
          <div className={styles.dropOverlay} data-testid="chat-drop-overlay">
            {t("upload.dropHint", "Drop files or a folder to upload")}
          </div>
        )}
        {onRemoveQueued && onReclaimQueued && (
          <ChatQueuedMessages
            items={queuedItems}
            onRemove={onRemoveQueued}
            onReclaim={handleReclaimQueued}
            onSteer={onSteerQueued}
          />
        )}
        <ChatInputPreviewBar
          attachments={attachments}
          uploading={uploading}
          uploadProgress={uploadProgress}
          selectedConnectors={selectedConnectors}
          selectedModel={selectedModel}
          availableModels={availableModels}
          availableConnectors={availableConnectors}
          availableKnowledgeBases={availableKnowledgeBases}
          onRemoveAttachment={removeAttachment}
          onConnectorsChange={onConnectorsChange}
          selectedKnowledgeBaseIds={selectedKnowledgeBaseIds}
          onKnowledgeBaseIdsChange={onKnowledgeBaseIdsChange}
          onModelChange={onModelChange}
          hideModel={enterprise || !isMobile}
        />

        <div className={styles.inputRow}>
          <textarea
            ref={textareaRef}
            className={cx(
              styles.textarea,
              expanded && styles.textareaExpanded,
              expanded &&
                (mentionMenuOpen || slashMenuOpen) &&
                styles.textareaWithMenu,
            )}
            aria-label={t("chat.composerLabel")}
            value={text}
            onChange={(e) => {
              userHasEditedRef.current = true;
              handleTextChange(e.target.value);
            }}
            onKeyDown={(event) => {
              if (
                expanded &&
                !event.nativeEvent.isComposing &&
                event.keyCode !== 229 &&
                !mentionMenuOpen &&
                !slashMenuOpen
              ) {
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  submitMessage();
                  return;
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  setExpanded(false);
                  return;
                }
              }
              handleKeyDown(event);
            }}
            onPaste={handlePaste}
            placeholder={promptHint}
            rows={1}
            disabled={disabled}
            enterKeyHint={isMobile ? "enter" : undefined}
          />
          {(!enterprise || expanded || text.trim()) && (
            <div className={styles.editorTools}>
              {isSlashCommandText(text) && (
                <span className={styles.commandMark} data-testid="slash-badge">
                  {t("chat.composerCommand")}
                </span>
              )}
              {text.trim() &&
                agentId &&
                !busy &&
                !slashMenuOpen &&
                !mentionMenuOpen &&
                !isSlashCommandText(text) && (
                  <button
                    type="button"
                    className={styles.editorTool}
                    aria-label={t("chat.polish.tooltip")}
                    title={t("chat.polish.tooltip")}
                    disabled={polishing || disabled}
                    onClick={() => void handlePolish()}
                  >
                    {polishing ? (
                      <Loader2 className={styles.spinIcon} size={16} />
                    ) : (
                      <Wand2 size={16} />
                    )}
                  </button>
                )}

              <button
                type="button"
                className={styles.editorTool}
                aria-expanded={expanded}
                aria-label={expandLabel}
                title={expandLabel}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setExpanded((v) => !v);
                  textareaRef.current?.focus();
                }}
              >
                {expanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              </button>
            </div>
          )}
        </div>

        {expanded && !isMobile && !mentionMenuOpen && !slashMenuOpen && (
          <div className={styles.expandedHint}>{t("chat.expandedHint")}</div>
        )}
        {mentionMenuOpen && (
          <MentionPickerMenu
            items={mentionItems}
            query={mentionQuery}
            connectors={availableConnectors}
            agents={mentionAgents}
            subagents={availableSubagents}
            filesLoading={filesLoading}
            filesError={filesError}
            filesTruncated={filesTruncated}
            activeIndex={mentionMenuIndex}
            onSelect={handleMentionSelect}
            onHover={setMentionMenuIndex}
          />
        )}

        {/* Slash command inline menu */}
        {slashMenuOpen && slashMenuFlat.length > 0 && (
          <div className={styles.slashMenu}>
            <SlashCommandMenu
              groups={slashMenuGroups}
              flatItems={slashMenuFlat}
              activeIndex={slashMenuIndex}
              disabled={busy || uploading || disabled}
              variant="inline"
              itemsGridClassName={styles.slashMenuGrid}
              itemClassName={styles.slashMenuItem}
              activeClassName={styles.slashMenuItemActive}
              categoryClassName={styles.slashMenuCategory}
              labelClassName={styles.slashMenuLabel}
              cmdClassName={styles.slashMenuCmd}
              onSelect={handleSlashSelect}
              onHover={setSlashMenuIndex}
              footer={
                <div className={styles.slashMenuHint}>
                  {t(
                    "slash.menuHint",
                    "↑↓ navigate · Enter confirm · Esc close",
                  )}
                </div>
              }
            />
          </div>
        )}

        <ChatInputActionsRow
          isMobile={isMobile}
          isStreaming={busy}
          shouldQueue={shouldQueue}
          isTeam={isTeam}
          disabled={disabled}
          canSend={canSend}
          text={text}
          polishing={polishing}
          uploading={uploading}
          recording={recording}
          transcribing={transcribing}
          voiceHoldToTalk={realtimeVoice}
          onVoiceStart={() => void startVoice()}
          onVoiceStop={() => void stopVoice()}
          browserRecording={browserRecording}
          browserReplayBusy={browserReplayBusy}
          browserLastRecordingId={browserLastRecordingId}
          onStartBrowserRecording={onStartBrowserRecording}
          onStopBrowserRecording={onStopBrowserRecording}
          onReplayBrowserRecording={onReplayBrowserRecording}
          agentId={agentId}
          threadId={threadId}
          contextUsedTokens={contextUsedTokens}
          contextMaxTokens={contextMaxTokens}
          decisionSaved={decisionSaved}
          onCompact={() => onSend("/compact")}
          availableModels={availableModels}
          selectedModel={selectedModel}
          onModelChange={onModelChange}
          reasoningMode={reasoningMode}
          reasoningEffort={reasoningEffort}
          modelReasoning={modelReasoning}
          onModelReasoningChange={onModelReasoningChange}
          onReasoningChange={onReasoningChange}
          conversationMode={conversationMode}
          onConversationModeChange={onConversationModeChange}
          sessionModes={sessionModes}
          sessionMode={sessionMode}
          onSessionModeChange={onSessionModeChange}
          hitlPolicy={hitlPolicy}
          onHitlPolicyChange={onHitlPolicyChange}
          workspaceChip={workspaceChip}
          lockThreadSettings={lockThreadSettings}
          defaultModel={defaultModel}
          availableConnectors={availableConnectors}
          selectedConnectors={selectedConnectors}
          onConnectorsChange={onConnectorsChange}
          availableKnowledgeBases={availableKnowledgeBases}
          selectedKnowledgeBaseIds={selectedKnowledgeBaseIds}
          onKnowledgeBaseIdsChange={onKnowledgeBaseIdsChange}
          availableSkills={availableSkills}
          onInsertSkillCommand={insertSkillCommand}
          availableExperts={availableExperts.filter(
            (a) => a.agent_id !== agentId,
          )}
          onInsertExpertMention={insertExpertMention}
          availableSubagents={availableSubagents}
          onInsertSubagentMention={insertSubagentMention}
          slashPickerGroups={slashPickerGroups}
          slashMenuItems={slashMenuItems}
          onSlashShortcutSelect={handleSlashSelect}
          managed={managed}
          onFileSelect={handleFileSelect}
          onFolderSelect={handleFolderSelect}
          onNewChat={onNewChat}
          onPolish={() => void handlePolish()}
          onToggleVoice={() => toggleVoice()}
          onCancel={onCancel}
          onSubmit={submitMessage}
        />

        <input
          ref={fileInputRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={handleFileChange}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          style={{ display: "none" }}
          onChange={handleFileChange}
        />
      </div>
      {!isMobile && (
        <p className={styles.aiDisclaimer}>{t("chatWelcome.aiDisclaimer")}</p>
      )}
    </div>
  );
}
