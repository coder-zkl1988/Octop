import { useMemo } from "react";
import {
  Cpu,
  Brain,
  Check,
  ChevronLeft,
  ChevronRight,
  Route,
  Info,
  Search,
} from "lucide-react";
import cx from "classnames";
import { message } from "@/utils/antdMessage";
import { catalogOffersUnattendedMode } from "../../../api/modules/acp";
import { acpSessionModeText } from "../../../api/modules/acp";
import {
  preferencesApi,
  type UserPreferences,
} from "../../../api/modules/preferences";
import type { ResolvedModel } from "../../../api/types";
import {
  modelOptionLabel,
  modelOptionValue,
  providerDisplayLabel,
} from "../../../utils/modelOptions";
import { customProviderLogo, getProviderLogo } from "../../../assets/providers";
import { conversationModeIcon } from "./ConversationModePicker";
import HitlPolicyPicker from "./HitlPolicyPicker";
import { sessionModeIcon } from "./SessionModeMenu";
import ManagedApprovalPicker from "./ManagedApprovalPicker";
import SlashCommandMenu from "./SlashCommandMenu";
import { SHORTCUT_ICON_TONE_CLASS } from "../utils/slashShortcutStyles";
import styles from "../index.module.less";
import { type ChatInputActions } from "./useChatInputActions";

export function resolveModelLogo(model: {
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

export function useChatModelMenus(actions: ChatInputActions) {
  const {
    isStreaming,
    disabled,
    uploading,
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
    hitlPolicy,
    onHitlPolicyChange,
    workspaceChip,
    lockThreadSettings,
    slashPickerGroups,
    slashMenuItems,
    onSlashShortcutSelect,
    managed,
    t,
    i18n,
    settingsLockedHint,
    modelChange,
    reasoningChange,
    hitlChange,
    navigate,
    openSettings,
    enterpriseShell,
    remoteManaged,
    modelQuery,
    setModelQuery,
    preferredModelRef,
    reasoningModelRef,
    setReasoningModelRef,
    localModelReasoning,
    setLocalModelReasoning,
    reasoningSaveSeqRef,
    showManagedModes,
    activeSessionMode,
    closePlusMenu,
    reasoningModel,
    reasoningModelCapability,
    reasoningModeLabel,
  } = actions;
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
      ? (savedReasoning.effort ?? null)
      : (reasoningModelCapability?.default_effort ?? null);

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
  return { modelMenu, shortcutMenu, ModeIcon, modeLabel, workspaceControls };
}
