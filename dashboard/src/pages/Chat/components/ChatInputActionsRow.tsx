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
import {
  ArrowUp,
  Send,
  Square,
  ListPlus,
  AtSign,
  MessageSquarePlus,
  Paperclip,
  FileUp,
  FolderUp,
  Upload,
  X,
  Zap,
  Link2,
  Sparkles,
  Wand2,
  Mic,
  CircleDot,
  Play,
  Loader2,
  Cpu,
  Brain,
  GraduationCap,
  BookOpen,
  Bot,
  Plus,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Layers,
  Route,
  Info,
  Search,
} from "lucide-react";
import { Tooltip, Popover } from "antd";
import cx from "classnames";
import { message } from "@/utils/antdMessage";
import {
  catalogOffersUnattendedMode,
  type AcpSessionMode,
} from "../../../api/modules/acp";
import { acpSessionModeText } from "../../../api/modules/acp";
import {
  preferencesApi,
  type UserPreferences,
} from "../../../api/modules/preferences";
import type { ResolvedModel } from "../../../api/types";
import type { KnowledgeBase } from "../../../api/modules/knowledgeBases";
import type { SkillSpec } from "../../Agent/Skills/useSkills";
import type { ChatAgentOption } from "./ExpertAgentAvatar";
import type { AgentSubagentSummary } from "../../../api/modules/subagents";
import {
  modelNameLabel,
  modelOptionLabel,
  modelOptionValue,
  providerDisplayLabel,
} from "../../../utils/modelOptions";
import { customProviderLogo, getProviderLogo } from "../../../assets/providers";
import ContextWindowRing from "./ContextWindowRing";
import SkillPickerPopover from "./SkillPickerPopover";
import ExpertPickerPopover from "./ExpertPickerPopover";
import SubagentPickerPopover from "./SubagentPickerPopover";
import ConnectorPickerPopover from "./ConnectorPickerPopover";
import KnowledgePickerPopover from "./KnowledgePickerPopover";
import {
  ConversationModeMenu,
  conversationModeIcon,
} from "./ConversationModePicker";
import HitlPolicyPicker from "./HitlPolicyPicker";
import { SessionModeMenu, sessionModeIcon } from "./SessionModeMenu";
import ManagedApprovalPicker from "./ManagedApprovalPicker";
import SlashCommandMenu from "./SlashCommandMenu";
import type { SlashMenuGroup } from "../../../utils/slashCategories";
import type { SlashMenuItem } from "../hooks/useSlashMentionInput";
import type { HitlSessionPolicy } from "../utils/hitlSessionPolicy";
import { SHORTCUT_ICON_TONE_CLASS } from "../utils/slashShortcutStyles";
import { isSttAvailable } from "../../../hooks/useVoiceInput";
import { parseSkillSlugsInText } from "../utils/skillSlash";
import { useSkillDisplayName } from "../../Agent/Skills/skillDisplayNames";
import {
  mentionedExpertIds,
  mentionedSubagentSlugs,
} from "../utils/expertMention";
import styles from "../index.module.less";

/** Picker opened from the composer plus menu. */
type CompactPickerKey =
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

function resolveModelLogo(model: {
  provider_name: string;
  provider_kind: string;
}): string {
  const name = model.provider_name;
  const slug = name.toLowerCase().replace(/\s+/g, "-");
  return (
    getProviderLogo(name) ??
    getProviderLogo(name.toLowerCase()) ??
    getProviderLogo(slug) ??
    getProviderLogo(model.provider_kind) ??
    customProviderLogo
  );
}

// These browser APIs never change at runtime — compute once.
const _sttAvailable = isSttAvailable();
const PICKER_PANEL_TARGET_HEIGHT = 400;
const PICKER_PANEL_VIEWPORT_GUTTER = 16;

function capPickerPanelHeight(menuHeight: number): number {
  const available = window.innerHeight - PICKER_PANEL_VIEWPORT_GUTTER;
  return Math.max(menuHeight, Math.min(PICKER_PANEL_TARGET_HEIGHT, available));
}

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

interface ChatInputActionsRowProps {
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

export default function ChatInputActionsRow({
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

  const modelQueryNormalized = modelQuery.trim().toLowerCase();
  const filteredModels = useMemo(
    () =>
      (availableModels ?? []).filter((model) => {
        if (!modelQueryNormalized) return true;
        return (
          modelOptionLabel(model)
            .toLowerCase()
            .includes(modelQueryNormalized) ||
          model.model.toLowerCase().includes(modelQueryNormalized) ||
          model.provider_name.toLowerCase().includes(modelQueryNormalized) ||
          (model.provider_display_name ?? "")
            .toLowerCase()
            .includes(modelQueryNormalized)
        );
      }),
    [availableModels, modelQueryNormalized],
  );
  const groupedFilteredModels = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        provider_name: string;
        provider_kind: string;
        providerLabel: string;
        models: ResolvedModel[];
      }
    >();
    for (const model of filteredModels) {
      const key = `${model.provider_id}:${model.provider_name}`;
      let group = groups.get(key);
      if (!group) {
        group = {
          key,
          provider_name: model.provider_name,
          provider_kind: model.provider_kind,
          providerLabel: providerDisplayLabel(model),
          models: [],
        };
        groups.set(key, group);
      }
      group.models.push(model);
    }
    return Array.from(groups.values());
  }, [filteredModels]);
  const autoLabel = t("chat.modelAuto", "Auto");
  const preferredModel = (availableModels ?? []).find(
    (model) => modelOptionValue(model) === preferredModelRef,
  );
  const autoHint = preferredModel
    ? t("chat.modelAutoPreferredHint", {
        model: modelOptionLabel(preferredModel),
      })
    : t("chat.modelAutoHint", "Use agent default");

  const showAutoModel = !modelQueryNormalized
    ? true
    : autoLabel.toLowerCase().includes(modelQueryNormalized) ||
      autoHint.toLowerCase().includes(modelQueryNormalized);

  const effectiveModelReasoning = modelReasoning ?? localModelReasoning;

  const reasoningSummary = (model: ResolvedModel, active: boolean) => {
    const capability = model.reasoning_config;
    if (!capability) return null;
    if (capability.adapter === "status_only") {
      return t("chat.reasoningAlways", "始终推理");
    }
    if (active) {
      return reasoningMode === "disabled"
        ? reasoningModeLabel("disabled")
        : reasoningEffort || reasoningModeLabel(reasoningMode);
    }
    const saved = effectiveModelReasoning[modelOptionValue(model)];
    if (saved) {
      return saved.mode === "disabled"
        ? reasoningModeLabel("disabled")
        : saved.effort || reasoningModeLabel(saved.mode);
    }
    const defaultMode = capability.default_mode || "auto";
    return defaultMode === "disabled"
      ? reasoningModeLabel("disabled")
      : capability.default_effort || reasoningModeLabel(defaultMode);
  };

  const openModelReasoning = (modelRef: string) => {
    setReasoningModelRef(modelRef);
  };

  const isEditingSelectedModel =
    Boolean(reasoningModelRef) && reasoningModelRef === selectedModel;
  const savedReasoning = reasoningModelRef
    ? effectiveModelReasoning[reasoningModelRef]
    : undefined;
  const activeReasoningMode: "auto" | "enabled" | "disabled" =
    isEditingSelectedModel
      ? reasoningMode
      : savedReasoning?.mode ||
        reasoningModelCapability?.default_mode ||
        "auto";
  const activeReasoningEffort: string | null = isEditingSelectedModel
    ? reasoningEffort
    : savedReasoning !== undefined
    ? savedReasoning.effort ?? null
    : reasoningModelCapability?.default_effort ?? null;

  const applyModelReasoningChange = (
    nextMode: "auto" | "enabled" | "disabled",
    nextEffort: string | null,
  ) => {
    if (!reasoningModelRef || lockThreadSettings) return;
    if (isEditingSelectedModel) {
      reasoningChange?.(nextMode, nextEffort);
      return;
    }
    const prevMap = effectiveModelReasoning;
    const nextMap: UserPreferences["model_reasoning"] = {
      ...prevMap,
      [reasoningModelRef]: { mode: nextMode, effort: nextEffort },
    };
    const seq = ++reasoningSaveSeqRef.current;
    setLocalModelReasoning(nextMap);
    onModelReasoningChange?.(nextMap);
    void preferencesApi
      .patch({ model_reasoning: nextMap })
      .then((prefs) => {
        if (seq !== reasoningSaveSeqRef.current) return;
        const synced = prefs.model_reasoning ?? nextMap;
        setLocalModelReasoning(synced);
        onModelReasoningChange?.(synced);
      })
      .catch(() => {
        if (seq !== reasoningSaveSeqRef.current) return;
        setLocalModelReasoning(prevMap);
        onModelReasoningChange?.(prevMap);
        message.error(t("common.saveFailed"));
      });
  };

  const reasoningMenu = reasoningModelCapability ? (
    <div className={styles.reasoningMenuPanel}>
      <div className={styles.reasoningMenuHeader}>
        <button
          type="button"
          className={styles.reasoningMenuBack}
          onClick={() => setReasoningModelRef(null)}
          aria-label={t("common.back", "返回")}
        >
          <ChevronLeft size={16} />
        </button>
        {reasoningModel ? (
          <div className={styles.reasoningMenuTitle}>
            <span className={styles.reasoningMenuModelName}>
              {reasoningModel.name || reasoningModel.model}
            </span>
            <span className={styles.reasoningMenuProviderName}>
              {providerDisplayLabel(reasoningModel)}
            </span>
          </div>
        ) : null}
      </div>
      {reasoningModelCapability.adapter === "status_only" ? (
        <div className={styles.reasoningStatusRow}>
          <Brain size={16} />
          <span>{t("chat.reasoningAlways", "始终推理")}</span>
          <Check size={16} />
        </div>
      ) : (
        <>
          <div className={styles.reasoningMenuSectionLabel}>
            {t("chat.reasoningMode", "思考模式")}
          </div>
          {(reasoningModelCapability.toggle
            ? (["auto", "enabled", "disabled"] as const)
            : (["auto", "enabled"] as const)
          ).map((mode) => (
            <button
              key={mode}
              type="button"
              className={cx(
                styles.reasoningMenuChoice,
                activeReasoningMode === mode &&
                  styles.reasoningMenuChoiceActive,
              )}
              onClick={() =>
                applyModelReasoningChange(mode, activeReasoningEffort)
              }
            >
              <span>{reasoningModeLabel(mode)}</span>
              {activeReasoningMode === mode && <Check size={16} />}
            </button>
          ))}
          {reasoningModelCapability.efforts.length > 0 && (
            <>
              <div className={styles.reasoningMenuDivider} />
              <div className={styles.reasoningMenuSectionLabel}>
                {t("chat.reasoningEffort", "思考强度")}
              </div>
              {reasoningModelCapability.efforts.map((effort) => (
                <button
                  key={effort}
                  type="button"
                  className={cx(
                    styles.reasoningMenuChoice,
                    activeReasoningEffort === effort &&
                      styles.reasoningMenuChoiceActive,
                  )}
                  onClick={() =>
                    applyModelReasoningChange(
                      activeReasoningMode === "disabled"
                        ? "enabled"
                        : activeReasoningMode,
                      effort,
                    )
                  }
                >
                  <span>{effort}</span>
                  {activeReasoningEffort === effort && <Check size={16} />}
                </button>
              ))}
            </>
          )}
        </>
      )}
    </div>
  ) : null;

  const modelMenu = (
    <div className={styles.modelPickerPanel}>
      {!reasoningMenu && (
        <div className={styles.modelMenuColumn}>
          <div className={styles.skillPickerSearch}>
            <input
              type="search"
              className={styles.skillPickerSearchInput}
              placeholder={t("chat.modelPickerSearch", "Search models")}
              value={modelQuery}
              onChange={(event) => setModelQuery(event.target.value)}
            />
            <Search
              size={15}
              className={styles.skillPickerSearchIcon}
              aria-hidden
            />
          </div>
          <div className={styles.modelMenu}>
            {showAutoModel ? (
              <button
                type="button"
                className={cx(
                  styles.modelMenuItem,
                  !selectedModel && styles.modelMenuItemActive,
                )}
                onClick={() => {
                  modelChange?.(null);
                  closePlusMenu();
                }}
              >
                <span className={styles.modelMenuTitle}>
                  <Route size={16} aria-hidden />
                  <span className={styles.modelMenuLabel}>{autoLabel}</span>
                </span>
                <span className={styles.modelMenuHint}>{autoHint}</span>
              </button>
            ) : null}
            {groupedFilteredModels.map((group) => (
              <div
                key={group.key}
                className={styles.modelMenuGroup}
                role="group"
                aria-label={group.providerLabel}
              >
                <div className={styles.modelMenuGroupHeader}>
                  <img
                    src={resolveModelLogo(group)}
                    alt=""
                    className={styles.modelMenuGroupIcon}
                  />
                  <span className={styles.modelMenuGroupLabel}>
                    {group.providerLabel}
                  </span>
                </div>
                {group.models.map((model) => {
                  const value = modelOptionValue(model);
                  const active = selectedModel === value;
                  const capability = model.reasoning_config;
                  const summary = reasoningSummary(model, active);
                  const modelDisplayName = model.name || model.model;
                  return (
                    <div
                      key={value}
                      className={cx(
                        styles.modelMenuRow,
                        active && styles.modelMenuItemActive,
                      )}
                    >
                      <button
                        type="button"
                        className={styles.modelMenuSelect}
                        onClick={() => {
                          modelChange?.(active ? null : value);
                          closePlusMenu();
                        }}
                      >
                        <span className={styles.modelMenuLabel}>
                          {modelDisplayName}
                        </span>
                      </button>
                      {capability && onReasoningChange && (
                        <button
                          type="button"
                          className={styles.modelMenuReasoning}
                          onClick={() => openModelReasoning(value)}
                          aria-label={`${modelOptionLabel(model)} ${t(
                            "chat.reasoningMode",
                            "思考模式",
                          )}`}
                        >
                          <Brain size={14} />
                          {summary && <span>{summary}</span>}
                          {capability.adapter !== "status_only" && (
                            <ChevronRight size={15} />
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            {!showAutoModel && groupedFilteredModels.length === 0 ? (
              <div className={styles.skillPickerEmpty}>
                {t("chat.modelPickerEmpty", "No matching models")}
              </div>
            ) : null}
          </div>
          <div className={styles.modelMenuDivider} />
          <button
            type="button"
            className={cx(
              styles.modelMenuFooter,
              remoteManaged && styles.modelMenuFooterMuted,
            )}
            onClick={() => {
              if (remoteManaged) {
                message.info(t("chat.remoteExpert.manageToast"));
                return;
              }
              closePlusMenu();
              if (enterpriseShell) {
                openSettings("models");
              } else {
                navigate("/admin/models");
              }
            }}
          >
            {remoteManaged ? (
              <Info size={15} aria-hidden />
            ) : (
              <Cpu size={15} aria-hidden />
            )}
            <span>
              {remoteManaged
                ? t("chat.remoteExpert.manageOnPeer")
                : t("chat.modelPickerManage")}
            </span>
          </button>
        </div>
      )}
      {reasoningMenu}
    </div>
  );

  const shortcutMenu = (
    <div className={styles.shortcutPickerPanel}>
      <div className={styles.skillPickerList}>
        <SlashCommandMenu
          groups={slashPickerGroups}
          flatItems={slashMenuItems}
          activeIndex={-1}
          disabled={isStreaming || uploading || disabled}
          variant="popover"
          itemsGridClassName={styles.slashMenuGrid}
          itemClassName={styles.slashPickerItem}
          activeClassName=""
          categoryClassName={styles.slashMenuCategory}
          labelClassName={styles.skillPickerText}
          nameClassName={styles.skillPickerName}
          cmdClassName={styles.skillPickerDesc}
          iconWrapClassName={(tone) =>
            cx(
              styles.shortcutPickerIcon,
              SHORTCUT_ICON_TONE_CLASS[tone] ?? styles.shortcutPickerIconBlue,
            )
          }
          onSelect={(command) => {
            closePlusMenu();
            onSlashShortcutSelect(command);
          }}
          onHover={() => undefined}
        />
      </div>
    </div>
  );

  const ModeIcon = showManagedModes
    ? sessionModeIcon(sessionMode)
    : conversationModeIcon(conversationMode);
  const modeLabel = showManagedModes
    ? activeSessionMode
      ? acpSessionModeText(activeSessionMode, i18n.language, "name")
      : sessionMode
    : t(`chat.conversationMode.${conversationMode}`);

  const managedApproval =
    onHitlPolicyChange &&
    managed &&
    !catalogOffersUnattendedMode(sessionModes ?? []) ? (
      <ManagedApprovalPicker
        policy={hitlPolicy ?? { mode: "ask" }}
        onChange={hitlChange ?? onHitlPolicyChange}
        disabled={lockThreadSettings}
        disabledHint={settingsLockedHint}
      />
    ) : null;
  // Tabby shows approval as its own chip next to the workspace chip.
  const hitlPicker =
    onHitlPolicyChange && !managed && (enterpriseShell || !workspaceChip) ? (
      <HitlPolicyPicker
        policy={hitlPolicy ?? { mode: "ask" }}
        onChange={hitlChange ?? onHitlPolicyChange}
        disabled={lockThreadSettings}
        disabledHint={settingsLockedHint}
        variant={enterpriseShell ? "chip" : "icon"}
      />
    ) : null;
  const workspaceControls =
    managedApproval || workspaceChip || hitlPicker ? (
      <>
        {managedApproval}
        {workspaceChip}
        {hitlPicker}
      </>
    ) : null;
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
