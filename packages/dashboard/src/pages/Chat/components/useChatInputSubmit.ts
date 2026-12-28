import { useCallback, useEffect } from "react";
import { textAssistApi } from "../../../api/modules/textAssist";
import { stripThinkingTags } from "../utils/chatAttachments";
import { ensureExpertMentions } from "../utils/expertMention";
import { materializeSkillSlashes } from "../utils/skillSlash";
import { writeInputDraft } from "../hooks/chatStore";
import {
  buildComposerContext,
  resolveTurnModelRef,
} from "../utils/chatMessages";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";
import { type ChatInputState } from "./useChatInput";

export function useChatInputSubmit(state: ChatInputState) {
  const {
    onSend,
    onQueue,
    onReclaimQueued,
    onUserInput,
    isStreaming,
    holdSend,
    isTeam,
    disabled,
    initialText,
    onComposerCleared,
    selectedModel,
    onModelChange,
    reasoningMode,
    reasoningEffort,
    onReasoningChange,
    selectedConnectors,
    onConnectorsChange,
    selectedKnowledgeBaseIds,
    onKnowledgeBaseIdsChange,
    availableAgents,
    agentId,
    threadId,
    defaultModel,
    t,
    modal,
    antMessage,
    isMobile,
    nativeDropActive,
    text,
    setText,
    polishing,
    setPolishing,
    expanded,
    setExpanded,
    shouldQueue,
    busy,
    userHasEditedRef,
    ignoreInitialTextRef,
    textRef,
    textareaRef,
    attachments,
    uploading,
    dragOver,
    clearAttachments,
    restoreAttachments,
    prevInitialTextRef,
    prevComposerKeyRef,
    submitRef,
    MIN_TEXTAREA_HEIGHT,
    runSlashCommand,
    matchSlashCommand,
    skillTokenRefs,
    selectedSkillSlugs,
  } = state;
  const resetComposerAfterSubmit = useCallback(
    (prevHeight: number, submittedText: string) => {
      setExpanded(false);
      setText("");
      writeInputDraft(agentId, threadId, "");
      clearAttachments();
      userHasEditedRef.current = false;
      // Parent may re-pass the same prefill as initialText on the next render
      // (skill-card / cron keep it in a ref). Ignore that exact value once.
      ignoreInitialTextRef.current = submittedText;
      prevInitialTextRef.current = initialText;
      onComposerCleared?.();
      requestAnimationFrame(() => {
        const ta = textareaRef.current;
        if (ta && prevHeight > MIN_TEXTAREA_HEIGHT) {
          ta.style.transition = "none";
          ta.style.height = `${prevHeight}px`;
          // eslint-disable-next-line @typescript-eslint/no-unused-expressions
          ta.offsetHeight;
          ta.style.transition = "";
          ta.style.height = `${MIN_TEXTAREA_HEIGHT}px`;
        }
      });
    },
    [
      agentId,
      threadId,
      clearAttachments,
      MIN_TEXTAREA_HEIGHT,
      initialText,
      onComposerCleared,
    ],
  );

  const submitMessage = useCallback(() => {
    const trimmed = text.trim();
    if ((!trimmed && attachments.length === 0) || disabled || uploading) return;
    const wireText = materializeSkillSlashes(trimmed, skillTokenRefs).trim();
    const slashItem = matchSlashCommand(wireText);
    if (slashItem && slashItem.spec.client_action !== "none") {
      // Slash actions are never queued — run immediately or leave input alone.
      if (isStreaming || holdSend) return;
      runSlashCommand(slashItem);
      return;
    }
    const ta = textareaRef.current;
    const prevHeight = ta ? ta.getBoundingClientRect().height : 0;

    if (shouldQueue) {
      if (!onQueue) return;
      const result = onQueue({
        text: wireText,
        attachments: attachments.length > 0 ? attachments : undefined,
        composerContext: buildComposerContext({
          skills: selectedSkillSlugs,
          connectors: selectedConnectors,
          knowledgeBaseIds: selectedKnowledgeBaseIds,
          selectedModel,
          reasoningMode,
          reasoningEffort,
        }),
        modelRef: resolveTurnModelRef(selectedModel, defaultModel),
      });
      if (result === "full") {
        antMessage.warning(t("chat.queue.full"));
        return;
      }
      if (result === "empty") return;
      resetComposerAfterSubmit(prevHeight, trimmed);
      return;
    }

    onSend(wireText, attachments.length > 0 ? attachments : undefined);
    resetComposerAfterSubmit(prevHeight, trimmed);
  }, [
    text,
    attachments,
    onSend,
    onQueue,
    disabled,
    uploading,
    shouldQueue,
    isStreaming,
    holdSend,
    antMessage,
    matchSlashCommand,
    runSlashCommand,
    resetComposerAfterSubmit,
    selectedConnectors,
    selectedKnowledgeBaseIds,
    selectedSkillSlugs,
    skillTokenRefs,
    selectedModel,
    reasoningMode,
    reasoningEffort,
    defaultModel,
    t,
  ]);

  submitRef.current = submitMessage;

  const handleReclaimQueued = useCallback(
    (id: string) => {
      if (!onReclaimQueued) return;
      const apply = () => {
        const item = onReclaimQueued(id);
        if (!item) return;
        userHasEditedRef.current = true;
        const ctx = item.composerContext;
        const restoredText =
          ctx?.targetAgents && ctx.targetAgents.length > 0
            ? ensureExpertMentions(item.text, ctx.targetAgents, availableAgents)
            : item.text;
        setText(restoredText);
        restoreAttachments(item.attachments ?? []);
        if (ctx) {
          onConnectorsChange?.(ctx.connectors ?? []);
          onKnowledgeBaseIdsChange?.(ctx.knowledgeBaseIds ?? []);
          if (ctx.model !== undefined) {
            onModelChange?.(ctx.model);
          } else if (item.modelRef !== undefined) {
            onModelChange?.(item.modelRef);
          }
          if (ctx.reasoningMode !== undefined) {
            onReasoningChange?.(ctx.reasoningMode, ctx.reasoningEffort || null);
          }
        } else if (item.modelRef !== undefined) {
          onModelChange?.(item.modelRef);
        }
        setTimeout(() => {
          const el = textareaRef.current;
          if (el) {
            el.focus();
            el.setSelectionRange(el.value.length, el.value.length);
          }
        }, 50);
      };

      if (uploading || text.trim() || attachments.length > 0) {
        modal.confirm({
          title: t("chat.queue.reclaimOverwriteTitle"),
          content: t("chat.queue.reclaimOverwrite"),
          okText: t("common.confirm", "确认"),
          cancelText: t("common.cancel", "取消"),
          onOk: apply,
        });
        return;
      }
      apply();
    },
    [
      onReclaimQueued,
      uploading,
      modal,
      restoreAttachments,
      text,
      attachments.length,
      t,
      onConnectorsChange,
      onKnowledgeBaseIdsChange,
      onModelChange,
      onReasoningChange,
      availableAgents,
    ],
  );

  // Pixel Avatar: listen for user input.
  useEffect(() => {
    if (onUserInput && text.length > 0) {
      onUserInput();
    }
  }, [text, onUserInput]);

  const adjustHeight = useCallback(() => {
    const ta = textareaRef.current;
    if (!ta || expanded) return;
    // Measure the content height on a detached clone instead of collapsing
    // the live textarea to height:"auto". That transient shrink reflows the
    // flex layout and makes the message list viewport (a sibling above the
    // composer) grow for a moment; browsers clamp the list scrollTop to the
    // larger viewport and the clamp STICKS after the height is restored —
    // while a reply streams, follow-pins then snap the list back down, i.e.
    // the per-keystroke up/down jitter. A clone never touches live layout.
    const target = (() => {
      const clone = ta.cloneNode(false) as HTMLTextAreaElement;
      clone.value = ta.value;
      const rect = ta.getBoundingClientRect();
      clone.style.cssText = [
        "position:fixed",
        "left:-9999px",
        "top:0",
        "visibility:hidden",
        "height:auto",
        "min-height:0",
        "max-height:none",
        "transition:none",
        `width:${rect.width}px`,
      ].join(";");
      document.body.appendChild(clone);
      const h = clone.scrollHeight;
      document.body.removeChild(clone);
      return Math.max(Math.min(h, 160), MIN_TEXTAREA_HEIGHT);
    })();
    const current = ta.getBoundingClientRect().height;
    if (Math.abs(target - current) < 0.5) return; // height unchanged
    // Disable transition during the write so the resize is instant.
    ta.style.transition = "none";
    ta.style.height = `${target}px`;
    // eslint-disable-next-line @typescript-eslint/no-unused-expressions
    ta.offsetHeight; // force reflow
    ta.style.transition = "";
  }, [MIN_TEXTAREA_HEIGHT, expanded]);

  useEffect(() => {
    adjustHeight();
  }, [text, adjustHeight]);

  // A dock panel or another font size can change line wrapping without editing.
  useEffect(() => {
    const input = textareaRef.current;
    if (!input || expanded) return;
    let width = input.clientWidth;
    const observer = new ResizeObserver(() => {
      if (input.clientWidth === width) return;
      width = input.clientWidth;
      adjustHeight();
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [adjustHeight, expanded]);

  const handlePolish = useCallback(async () => {
    const draft = text.trim();
    if (!draft || !agentId || polishing || isStreaming || holdSend || disabled)
      return;
    const key = prevComposerKeyRef.current;
    const isCurrentDraft = () =>
      key === prevComposerKeyRef.current && textRef.current === text;
    setPolishing(true);
    try {
      const modelOverride = resolveTurnModelRef(selectedModel, defaultModel);
      const result = await textAssistApi.assist({
        kind: "chat.prompt",
        text: draft,
        agent_id: agentId,
        // Omit model for automatic routing; pass only an explicit picker choice.
        ...(modelOverride ? { default_model: modelOverride } : {}),
      });
      if (!isCurrentDraft()) return;
      const polished = stripThinkingTags(result.text?.trim() ?? "");
      if (!polished) {
        antMessage.error(t("chat.polish.emptyResult"));
        return;
      }
      userHasEditedRef.current = true;
      setText(polished);
      setTimeout(() => {
        const el = textareaRef.current;
        if (el) {
          el.focus();
          el.setSelectionRange(el.value.length, el.value.length);
        }
      }, 50);
    } catch (err: unknown) {
      if (!isCurrentDraft()) return;
      antMessage.error(
        err instanceof Error ? err.message : t("chat.polish.failed"),
      );
    } finally {
      setPolishing(false);
    }
  }, [
    text,
    agentId,
    antMessage,
    polishing,
    isStreaming,
    holdSend,
    disabled,
    selectedModel,
    defaultModel,
    t,
  ]);

  const canSend = Boolean(
    (text.trim() || attachments.length > 0) && !disabled && !uploading,
  );
  const showDrop = dragOver || nativeDropActive;
  const expandLabel = t(
    expanded ? "chat.composerCollapse" : "chat.composerExpand",
  );
  const enterprise = isEnterpriseDesktopShell();
  const promptHint = shouldQueue
    ? t("chat.steer.placeholder")
    : busy && isTeam
      ? t("chat.composerTeamReply")
      : enterprise
        ? t(
            isMobile
              ? "chat.composerMobilePlaceholder"
              : "enterpriseShell.composer.placeholder",
          )
        : t("chatWelcome.inputPlaceholder", "Message Tabby...");

  return {
    submitMessage,
    handleReclaimQueued,
    handlePolish,
    canSend,
    showDrop,
    expandLabel,
    enterprise,
    promptHint,
  };
}
