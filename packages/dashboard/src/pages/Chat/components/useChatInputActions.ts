import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { useEnterpriseSettingsModal } from "../../../enterprise/SettingsModalContext";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";
import { type AcpSessionMode } from "../../../api/modules/acp";
import {
  preferencesApi,
  type UserPreferences,
} from "../../../api/modules/preferences";
import type { ResolvedModel } from "../../../api/types";
import type { KnowledgeBase } from "../../../api/modules/knowledgeBases";
import type { SkillSpec } from "../../Agent/Skills/useSkills";
import type { ChatAgentOption } from "./ExpertAgentAvatar";
import type { AgentSubagentSummary } from "../../../api/modules/subagents";
import { modelNameLabel, modelOptionValue } from "../../../utils/modelOptions";
import type { SlashMenuGroup } from "../../../utils/slashCategories";
import type { SlashMenuItem } from "../hooks/useSlashMentionInput";
import type { HitlSessionPolicy } from "@/utils/hitlSessionPolicy";
import { parseSkillSlugsInText } from "../utils/skillSlash";
import { useSkillDisplayName } from "../../Agent/Skills/skillDisplayNames";
import {
  mentionedExpertIds,
  mentionedSubagentSlugs,
} from "../utils/expertMention";

/** Picker opened from the composer plus menu. */
export type CompactPickerKey =
  | "mode"
  | "model"
  | "connector"
  | "knowledge"
  | "skill"
  | "expert"
  | "subagent"
  | "shortcut"
  | "upload";

type ToolbarPickerKey = Exclude<CompactPickerKey, "shortcut" | "upload">;

const PICKER_PANEL_TARGET_HEIGHT = 400;
const PICKER_PANEL_VIEWPORT_GUTTER = 16;

function capPickerPanelHeight(menuHeight: number): number {
  const available = window.innerHeight - PICKER_PANEL_VIEWPORT_GUTTER;
  return Math.max(menuHeight, Math.min(PICKER_PANEL_TARGET_HEIGHT, available));
}

export interface ChatInputActionsRowProps {
  isMobile: boolean;
  isStreaming: boolean;
  shouldQueue?: boolean;
  /** Team host room — stop control uses clearer wording. */
  isTeam?: boolean;
  disabled?: boolean;
  canSend: boolean;
  text: string;
  polishing: boolean;
  uploading: boolean;
  recording: boolean;
  transcribing: boolean;
  /** Realtime STT streams while held down, so the mic is press-and-hold. */
  voiceHoldToTalk?: boolean;
  onVoiceStart?: () => void;
  onVoiceStop?: () => void;
  browserRecording?: boolean;
  browserReplayBusy?: boolean;
  browserLastRecordingId?: string | null;
  onStartBrowserRecording?: () => void;
  onStopBrowserRecording?: () => void;
  onReplayBrowserRecording?: () => void;
  agentId?: string | null;
  threadId?: string | null;
  contextUsedTokens?: number | null;
  contextMaxTokens?: number;
  decisionSaved?: number;
  onCompact?: () => void;
  availableModels?: ResolvedModel[];
  selectedModel?: string | null;
  defaultModel?: string | null;
  onModelChange?: (model: string | null) => void;
  reasoningMode?: "auto" | "enabled" | "disabled";
  reasoningEffort?: string | null;
  modelReasoning?: UserPreferences["model_reasoning"];
  onModelReasoningChange?: (
    modelReasoning: UserPreferences["model_reasoning"],
  ) => void;
  onReasoningChange?: (
    mode: "auto" | "enabled" | "disabled",
    effort: string | null,
  ) => void;
  conversationMode?: "ask" | "plan" | "craft";
  onConversationModeChange?: (mode: "ask" | "plan" | "craft") => void;
  sessionModes?: AcpSessionMode[];
  sessionMode?: string;
  onSessionModeChange?: (modeId: string) => void;
  hitlPolicy?: HitlSessionPolicy;
  onHitlPolicyChange?: (policy: HitlSessionPolicy) => void;
  /** Where this chat runs + tool approval, as one chip; replaces the approval icon. */
  workspaceChip?: ReactNode;
  lockThreadSettings?: boolean;
  availableConnectors?: {
    mcp_server_name: string;
    label: string;
    kind: string;
    avatar_icon?: string | null;
    avatar_url?: string | null;
  }[];
  selectedConnectors?: string[];
  onConnectorsChange?: (names: string[]) => void;
  availableKnowledgeBases?: KnowledgeBase[];
  selectedKnowledgeBaseIds?: string[];
  onKnowledgeBaseIdsChange?: (ids: string[]) => void;
  availableSkills?: SkillSpec[];
  onInsertSkillCommand?: (slug: string) => void;
  availableExperts?: ChatAgentOption[];
  onInsertExpertMention?: (agent: ChatAgentOption) => void;
  availableSubagents?: AgentSubagentSummary[];
  onInsertSubagentMention?: (subagent: AgentSubagentSummary) => void;
  slashPickerGroups: SlashMenuGroup<SlashMenuItem>[] | null;
  slashMenuItems: SlashMenuItem[];
  onSlashShortcutSelect: (command: string) => void;
  /** Hide mode, model, and shortcuts. Experts, subagents, connectors, and knowledge stay. */
  managed?: boolean;
  onFileSelect: () => void;
  onFolderSelect: () => void;
  onNewChat: () => void;
  onPolish: () => void;
  onToggleVoice: () => void;
  onCancel: () => void;
  onSubmit: () => void;
}

export function useChatInputActions({
  isMobile,
  isStreaming,
  shouldQueue,
  isTeam = false,
  disabled,
  canSend,
  text,
  polishing,
  uploading,
  recording,
  transcribing,
  voiceHoldToTalk = false,
  onVoiceStart,
  onVoiceStop,
  browserRecording = false,
  browserReplayBusy = false,
  browserLastRecordingId = null,
  onStartBrowserRecording,
  onStopBrowserRecording,
  onReplayBrowserRecording,
  agentId,
  threadId,
  contextUsedTokens = null,
  decisionSaved = 0,
  contextMaxTokens = 128_000,
  onCompact,
  availableModels,
  selectedModel,
  defaultModel = null,
  onModelChange,
  reasoningMode = "auto",
  reasoningEffort = null,
  modelReasoning,
  onModelReasoningChange,
  onReasoningChange,
  conversationMode = "craft",
  onConversationModeChange,
  sessionModes,
  sessionMode = "",
  onSessionModeChange,
  hitlPolicy,
  onHitlPolicyChange,
  workspaceChip,
  lockThreadSettings = false,
  availableConnectors,
  selectedConnectors = [],
  onConnectorsChange,
  availableKnowledgeBases,
  selectedKnowledgeBaseIds = [],
  onKnowledgeBaseIdsChange,
  availableSkills,
  onInsertSkillCommand,
  availableExperts,
  onInsertExpertMention,
  availableSubagents,
  onInsertSubagentMention,
  slashPickerGroups,
  slashMenuItems,
  onSlashShortcutSelect,
  managed = false,
  onFileSelect,
  onFolderSelect,
  onNewChat,
  onPolish,
  onToggleVoice,
  onCancel,
  onSubmit,
}: ChatInputActionsRowProps) {
  const { t, i18n } = useTranslation();
  const settingsLockedHint = lockThreadSettings
    ? t("chat.threadSettingsOwnerOnly", "只有会话创建人可以改模型和审批设置")
    : undefined;
  const modelChange = lockThreadSettings ? undefined : onModelChange;
  const reasoningChange = lockThreadSettings ? undefined : onReasoningChange;
  const modeChange = lockThreadSettings ? undefined : onConversationModeChange;
  const hitlChange = lockThreadSettings ? undefined : onHitlPolicyChange;
  const navigate = useNavigate();
  const { openSettings } = useEnterpriseSettingsModal();
  const enterpriseShell = isEnterpriseDesktopShell();
  const remoteManaged = Boolean(agentId?.startsWith("bridge:"));
  const skillDisplayName = useSkillDisplayName();
  const actionsRowRef = useRef<HTMLDivElement | null>(null);
  const voiceHeldRef = useRef(false);
  const [plusMenuEl, setPlusMenuEl] = useState<HTMLDivElement | null>(null);
  const [plusPanelEl, setPlusPanelEl] = useState<HTMLDivElement | null>(null);
  const [plusPanelMaxHeight, setPlusPanelMaxHeight] = useState<number | null>(
    null,
  );
  const [plusPanelAlignBottom, setPlusPanelAlignBottom] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const [preferredModelRef, setPreferredModelRef] = useState<string | null>(
    null,
  );
  const [toolbarWidth, setToolbarWidth] = useState(0);
  const isCompact = !isMobile && toolbarWidth > 0 && toolbarWidth <= 560;
  const showQuickPickers =
    !enterpriseShell && (!toolbarWidth ? !isMobile : toolbarWidth >= 320);
  const [contextOpen, setContextOpen] = useState(false);
  const [reasoningModelRef, setReasoningModelRef] = useState<string | null>(
    null,
  );
  const [localModelReasoning, setLocalModelReasoning] = useState<
    UserPreferences["model_reasoning"]
  >({});
  const reasoningSaveSeqRef = useRef(0);

  // Press-and-hold dictation: start on pointerdown, finish on release or when
  // the pointer slides off the button (also covers touch cancel).
  const handleVoicePressStart = () => {
    if (voiceHeldRef.current) return;
    voiceHeldRef.current = true;
    onVoiceStart?.();
  };

  const handleVoicePressEnd = () => {
    if (!voiceHeldRef.current) return;
    voiceHeldRef.current = false;
    onVoiceStop?.();
  };
  /** Plus-button menu (model / skills / …). */
  const [overflowPopoverOpen, setOverflowPopoverOpen] = useState(false);
  /** Picker panel opened from a plus-menu item. */
  const [compactPicker, setCompactPicker] = useState<CompactPickerKey | null>(
    null,
  );
  /** Picker opened from a toolbar button when the plus menu has fewer than 3 items. */
  const [inlinePicker, setInlinePicker] = useState<CompactPickerKey | null>(
    null,
  );
  /** Pending hover-to-open of a plus-menu submenu (desktop flyout). */
  const hoverTimerRef = useRef<number | null>(null);

  const useCompactControls = isMobile || isCompact || enterpriseShell;
  /** Narrow layouts swap the menu for the picker; wide ones fly it out beside. */
  const inPlacePicker = isMobile || isCompact;

  useLayoutEffect(() => {
    if (!plusMenuEl || inPlacePicker) {
      setPlusPanelMaxHeight(null);
      setPlusPanelAlignBottom(false);
      return;
    }
    const sync = () => {
      const menuH = Math.round(plusMenuEl.getBoundingClientRect().height);
      if (menuH > 0) {
        const capped = capPickerPanelHeight(menuH);
        setPlusPanelMaxHeight((prev) => (prev === capped ? prev : capped));
      }
      if (!plusPanelEl) {
        setPlusPanelAlignBottom(false);
        return;
      }
      const panelH = plusPanelEl.getBoundingClientRect().height;
      if (menuH > 0 && panelH > 0) {
        setPlusPanelAlignBottom(panelH > menuH);
      }
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(plusMenuEl);
    if (plusPanelEl) observer.observe(plusPanelEl);
    window.addEventListener("resize", sync);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", sync);
    };
  }, [plusMenuEl, plusPanelEl, inPlacePicker]);

  useEffect(() => {
    const row = actionsRowRef.current;
    if (!row) return;
    // Width 0 means the row has not been laid out yet (tests, first paint).
    const update = (width: number) => setToolbarWidth(Math.round(width));
    update(row.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => {
      if (entry) update(entry.contentRect.width);
    });
    observer.observe(row);
    return () => observer.disconnect();
  }, []);

  const showModelPicker =
    !managed &&
    Boolean(availableModels && availableModels.length > 0 && onModelChange);

  useEffect(() => {
    if (!showModelPicker) return;
    let cancelled = false;
    preferencesApi
      .get()
      .then((prefs) => {
        if (!cancelled) {
          setPreferredModelRef(prefs.preferred_model ?? null);
          setLocalModelReasoning(prefs.model_reasoning ?? {});
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [showModelPicker]);
  const allowWriteTools = conversationMode === "craft";
  const showConnectorPicker = Boolean(
    allowWriteTools && availableConnectors && onConnectorsChange,
  );
  const showKnowledgePicker = Boolean(
    availableKnowledgeBases && onKnowledgeBaseIdsChange,
  );
  const showSkillPicker = Boolean(
    allowWriteTools && availableSkills && onInsertSkillCommand,
  );
  const showExpertPicker = Boolean(
    allowWriteTools &&
    availableExperts &&
    onInsertExpertMention &&
    availableExperts.length > 0,
  );
  const showSubagentPicker = Boolean(
    allowWriteTools &&
    availableSubagents &&
    onInsertSubagentMention &&
    availableSubagents.length > 0,
  );
  const mentionedExperts = mentionedExpertIds(text, availableExperts ?? []);
  const mentionedSubagents = mentionedSubagentSlugs(
    text,
    availableSubagents ?? [],
  );
  const skillTokenRefs = useMemo(
    () =>
      (availableSkills ?? []).map((skill) => ({
        slug: skill.slug,
        label: skillDisplayName(skill),
        emoji: skill.emoji,
      })),
    [availableSkills, skillDisplayName],
  );
  const activeSkillSlugs = parseSkillSlugsInText(text, skillTokenRefs);
  const showManagedModes =
    managed && (sessionModes?.length ?? 0) > 0 && Boolean(onSessionModeChange);
  const showModePicker =
    showManagedModes || (!managed && Boolean(onConversationModeChange));
  const activeSessionMode = sessionModes?.find(
    (mode) => mode.id === sessionMode,
  );
  const polishDisabled =
    !text.trim() || polishing || isStreaming || disabled || !agentId;
  const overflowKeys = (
    [
      showModePicker ? "mode" : null,
      showModelPicker ? "model" : null,
      showConnectorPicker ? "connector" : null,
      showKnowledgePicker ? "knowledge" : null,
      showSkillPicker ? "skill" : null,
      showExpertPicker ? "expert" : null,
      showSubagentPicker ? "subagent" : null,
    ] as const
  ).filter((key): key is ToolbarPickerKey => key !== null);
  // Keep the two quick pickers accessible after mode and model move into +.
  const designChips = !useCompactControls;
  const CHIP_KEYS: ReadonlySet<ToolbarPickerKey> = new Set([
    "mode",
    "model",
    "connector",
    "knowledge",
  ]);
  const inPlusMenu = (key: ToolbarPickerKey) =>
    !designChips || !CHIP_KEYS.has(key);
  const showContextChip =
    designChips && (showConnectorPicker || showKnowledgePicker);
  const contextCount =
    selectedConnectors.length + selectedKnowledgeBaseIds.length;
  // A narrow dock already folds every control into the plus menu.
  const flattenOverflow = false;
  const showOverflowMenu = true;

  const overflowBadgeCount =
    (showQuickPickers ? 0 : activeSkillSlugs.length + mentionedExperts.length) +
    mentionedSubagents.length;

  const cancelHoverPicker = () => {
    if (hoverTimerRef.current == null) return;
    window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = null;
  };

  useEffect(() => cancelHoverPicker, []);

  const closeCompactPicker = () => {
    cancelHoverPicker();
    setCompactPicker(null);
    setReasoningModelRef(null);
    setModelQuery("");
  };

  const closePlusMenu = () => {
    setOverflowPopoverOpen(false);
    setInlinePicker(null);
    closeCompactPicker();
  };

  const openCompactPicker = (key: CompactPickerKey) => {
    setReasoningModelRef(null);
    if (key !== "model") setModelQuery("");
    setCompactPicker((prev) => (prev === key ? null : key));
  };

  /** Enterprise plus menu: a row always opens its submenu (never toggles). */
  const showPicker = (key: CompactPickerKey | null) => {
    cancelHoverPicker();
    setReasoningModelRef(null);
    setModelQuery("");
    setCompactPicker(key);
  };

  /** Hovering a flyout row opens its submenu after a short intent delay. */
  const hoverPicker = (key: CompactPickerKey | null) => {
    if (inPlacePicker) return;
    cancelHoverPicker();
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      // The library list opens from 添加文件; hovering that row keeps it.
      if (key === "upload" && compactPicker === "knowledge") return;
      showPicker(key);
    }, 120);
  };

  const handleExpertSelect = (agent: ChatAgentOption) => {
    onInsertExpertMention?.(agent);
    closePlusMenu();
  };

  const handleSubagentSelect = (subagent: AgentSubagentSummary) => {
    onInsertSubagentMention?.(subagent);
    closePlusMenu();
  };

  const compactPickerTitle: Record<CompactPickerKey, string> = {
    mode: t("chat.conversationMode.picker"),
    model: t("chat.selectModel", "Model"),
    connector: t("connectors.chatPicker"),
    knowledge: t(
      enterpriseShell ? "chat.composerLibrary" : "chat.knowledgePicker",
    ),
    skill: t("chat.skillPicker"),
    expert: t("chat.expertPicker"),
    subagent: t("chat.subagentPicker"),
    shortcut: t("shortcut.title", "快捷指令"),
    upload: enterpriseShell
      ? t("chat.composerAddFile")
      : t("upload.action", "Upload"),
  };

  const reasoningModel = availableModels?.find(
    (model) => modelOptionValue(model) === reasoningModelRef,
  );
  const reasoningModelCapability = reasoningModel?.reasoning_config;

  const reasoningModeLabel = (mode: "auto" | "enabled" | "disabled") =>
    mode === "auto"
      ? t("chat.reasoningAuto", "自动")
      : mode === "enabled"
        ? t("chat.reasoningEnabled", "开启")
        : t("chat.reasoningDisabled", "关闭");

  const shownModelRef = selectedModel || defaultModel;
  const shownModel = shownModelRef
    ? availableModels?.find((m) => modelOptionValue(m) === shownModelRef)
    : undefined;
  const selectedModelChipLabel = shownModelRef
    ? modelNameLabel(shownModelRef, availableModels)
    : enterpriseShell
      ? t("chat.composerAutoModel")
      : t("chat.modelAuto", "Auto");
  const selectedModelTriggerLabel = shownModelRef
    ? modelNameLabel(shownModelRef, availableModels)
    : t("chat.modelAuto", "Auto");

  return {
    isMobile,
    isStreaming,
    shouldQueue,
    isTeam,
    disabled,
    canSend,
    polishing,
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
    availableModels,
    selectedModel,
    reasoningMode,
    reasoningEffort,
    modelReasoning,
    onModelReasoningChange,
    onReasoningChange,
    conversationMode,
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
    onInsertSkillCommand,
    availableExperts,
    availableSubagents,
    slashPickerGroups,
    slashMenuItems,
    onSlashShortcutSelect,
    managed,
    onFileSelect,
    onFolderSelect,
    onNewChat,
    onPolish,
    onToggleVoice,
    onCancel,
    onSubmit,
    t,
    i18n,
    settingsLockedHint,
    modelChange,
    reasoningChange,
    modeChange,
    hitlChange,
    navigate,
    openSettings,
    enterpriseShell,
    remoteManaged,
    actionsRowRef,
    setPlusMenuEl,
    setPlusPanelEl,
    plusPanelMaxHeight,
    plusPanelAlignBottom,
    modelQuery,
    setModelQuery,
    preferredModelRef,
    isCompact,
    showQuickPickers,
    contextOpen,
    setContextOpen,
    reasoningModelRef,
    setReasoningModelRef,
    localModelReasoning,
    setLocalModelReasoning,
    reasoningSaveSeqRef,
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
    showSubagentPicker,
    mentionedExperts,
    mentionedSubagents,
    activeSkillSlugs,
    showManagedModes,
    showModePicker,
    activeSessionMode,
    polishDisabled,
    overflowKeys,
    designChips,
    inPlusMenu,
    showContextChip,
    contextCount,
    flattenOverflow,
    showOverflowMenu,
    overflowBadgeCount,
    cancelHoverPicker,
    closeCompactPicker,
    closePlusMenu,
    openCompactPicker,
    showPicker,
    hoverPicker,
    handleExpertSelect,
    handleSubagentSelect,
    compactPickerTitle,
    reasoningModel,
    reasoningModelCapability,
    reasoningModeLabel,
    shownModel,
    selectedModelChipLabel,
    selectedModelTriggerLabel,
  };
}

export type ChatInputActions = ReturnType<typeof useChatInputActions>;
