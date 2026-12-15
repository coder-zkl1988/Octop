import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, LoaderCircle, Scale } from "lucide-react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import Markdown from "../../../components/Markdown/LazyMarkdown";
import type { DecisionNotice } from "../hooks/useChat";
import type {
  AssistantTurnSplit,
  ThinkingProcessItem,
} from "../utils/messageContent";
import { countProcessStats } from "../utils/messageContent";
import { ToolDetailsInline } from "./MessageBubble";
import { useCollapseThinking } from "../hooks/useCollapseThinking";
import {
  isPlaceholderToolName,
  resolveDeferredToolLabel,
  resolveToolLabel,
  useToolDisplayNames,
} from "../hooks/toolDisplayNames";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";
import styles from "../index.module.less";

function decisionTitle(notice: DecisionNotice, t: TFunction): string {
  if (notice.error === "request_failed") {
    return notice.model.trim()
      ? t("chat.decisionRequestFailedBadgeNamed", {
          model: notice.model.trim(),
          defaultValue: "决策模型 {{model}} 请求失败",
        })
      : t("chat.decisionRequestFailedBadge", {
          defaultValue: "决策请求失败",
        });
  }
  return notice.model.trim()
    ? t("chat.decisionBadgeNamed", {
        model: notice.model.trim(),
        defaultValue: "决策模型 {{model}} 已介入",
      })
    : t("chat.decisionBadge", { defaultValue: "决策模型已介入" });
}

function decisionPartLabel(
  kind: DecisionNotice["parts"][number]["kind"],
  t: TFunction,
): string {
  return t(
    kind === "skill"
      ? "chat.decisionSkill"
      : kind === "tool"
      ? "chat.decisionTool"
      : kind === "member"
      ? "chat.decisionMember"
      : "chat.decisionResult",
    {
      defaultValue:
        kind === "skill"
          ? "技能"
          : kind === "tool"
          ? "工具"
          : kind === "member"
          ? "成员"
          : "结果评估",
    },
  );
}

function decisionPartBody(
  part: DecisionNotice["parts"][number],
  t: TFunction,
): string {
  if (part.kept == null) {
    return t("chat.decisionPartUnchanged", {
      label: "",
      defaultValue: "保持原样",
    }).trim();
  }
  if (part.kept.length === 0) {
    if (part.kind === "tool") {
      return t("chat.decisionToolsBasic", { defaultValue: "只保留基本工具" });
    }
    if (part.kind === "member") {
      return t("chat.decisionMembersNone", { defaultValue: "不再派工" });
    }
    return t("chat.decisionPartUnchanged", {
      label: "",
      defaultValue: "保持原样",
    }).trim();
  }
  return part.kept
    .map((item) =>
      typeof item.score === "number"
        ? `${item.name}  ${item.score.toFixed(2)}`
        : item.name,
    )
    .join("\n");
}

/** Same chrome as a built-in tool row, for one decision-model pass. */
export function DecisionToolRow({ notice }: { notice: DecisionNotice }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const title = decisionTitle(notice, t);
  const parts = notice.empty ? [] : notice.parts;
  return (
    <div className={styles.inlineToolBlock}>
      <button
        type="button"
        className={styles.inlineToolSummary}
        onClick={() => setExpanded((open) => !open)}
        aria-expanded={expanded}
      >
        <span
          className={styles.inlineToolIcon}
          aria-label={t("chat.decisionBadge", {
            defaultValue: "决策模型已介入",
          })}
        >
          <Scale size={14} strokeWidth={2.2} aria-hidden />
        </span>
        <span className={styles.inlineToolName}>{title}</span>
        <span className={styles.inlineToolStatus}>
          {notice.error === "request_failed"
            ? t("chat.decisionRequestFailedStatus", { defaultValue: "失败" })
            : t("common.done", { defaultValue: "完成" })}
        </span>
        <ChevronRight
          size={14}
          className={cx(
            styles.inlineToolChevron,
            expanded && styles.inlineToolChevronOpen,
          )}
        />
      </button>
      {expanded ? (
        <div className={styles.inlineToolDetails}>
          {notice.empty ? (
            <div className={styles.inlineToolSection}>
              <pre className={styles.inlineToolCode}>
                {notice.error === "request_failed"
                  ? t("chat.decisionRequestFailed", {
                      detail: notice.errorDetail || "unknown error",
                      defaultValue:
                        "决策服务多次请求失败（{{detail}}），本轮保持原样",
                    })
                  : t("chat.decisionEmpty", { defaultValue: "本轮保持原样" })}
              </pre>
            </div>
          ) : (
            parts.map((part) => (
              <div key={part.kind} className={styles.inlineToolSection}>
                <span className={styles.inlineToolSectionLabel}>
                  {decisionPartLabel(part.kind, t)}
                </span>
                <pre className={styles.inlineToolCode}>
                  {decisionPartBody(part, t)}
                </pre>
              </div>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

interface AssistantProcessSummaryProps {
  /** Fold body: thinking + plain tools (pinned rich-UI tools excluded). */
  split: AssistantTurnSplit;
  /**
   * Full turn used for the summary counts. Pinned plugin UIs are siblings of
   * this fold, but they still count as tool calls in the headline.
   */
  statsSplit?: AssistantTurnSplit;
  isStreaming?: boolean;
  isTeam?: boolean;
  onAcpPermissionSelect?: (message: string) => void;
  hideToolMedia?: boolean;
  agentId?: string | null;
}

function resolveLiveProcessHint(
  split: AssistantTurnSplit,
  isStreaming: boolean,
  t: (key: string, opts?: Record<string, unknown>) => string,
  displayName?: (name?: string) => string,
): string | null {
  if (!isStreaming) return null;

  const runningTool = split.processSteps.find(
    (step) =>
      step.kind === "tool" &&
      step.message.status === "streaming" &&
      !step.message.toolData?.errorCode &&
      step.message.toolData?.output === undefined,
  );
  if (runningTool && runningTool.kind === "tool") {
    const data = runningTool.message.toolData;
    if (
      displayName &&
      data &&
      (!isPlaceholderToolName(data.name) || data.displayName?.trim())
    ) {
      const name =
        resolveDeferredToolLabel(data.name, data.arguments, displayName) ??
        resolveToolLabel(data.name, data.displayName, displayName);
      return t("chat.processRunningTool", { name });
    }
    return t("chat.processRunningTools", {
      defaultValue: "正在调用工具",
    });
  }

  const thinkingLive = split.processSteps.some(
    (step) => step.kind === "thinking" && step.item.isStreaming,
  );
  if (thinkingLive) {
    return t("chat.processThinkingLive", { defaultValue: "深度思考中" });
  }

  // Tool finished, next tokens not yet — keep the fold "alive" so it does
  // not look stuck on a static count between ReAct rounds. Once the answer
  // text is on screen, the count is the status; don't keep saying we're
  // still organizing.
  const hasProcess =
    split.tools.length > 0 ||
    split.thinkings.length > 0 ||
    split.processSteps.length > 0;
  const answerText = (split.answerMessage?.content || "").trim();
  if (hasProcess && !answerText) {
    return t("chat.processOrganizing", { defaultValue: "整理结果中" });
  }

  return null;
}

/** Each step in an expanded activity log opens independently. Classic
 * chat uses a single shared toggle for all reasoning in the turn. */
function ThinkingStep({
  item,
  streaming,
  open,
  onToggle,
  standalone,
}: {
  item: ThinkingProcessItem;
  streaming: boolean;
  open: boolean;
  onToggle?: () => void;
  standalone: boolean;
}) {
  const { t } = useTranslation();
  const [localOpen, setLocalOpen] = useState(standalone || open);
  const expanded = standalone || (onToggle ? open : localOpen);
  const live = streaming && !!item.isStreaming;
  return (
    <div className={styles.processThinking}>
      {!standalone && (
        <button
          type="button"
          className={styles.processThinkingToggle}
          onClick={onToggle ?? (() => setLocalOpen((v) => !v))}
          aria-expanded={expanded}
        >
          <ChevronRight
            size={12}
            aria-hidden
            className={cx(
              styles.processSummaryChevron,
              expanded && styles.processSummaryChevronOpen,
            )}
          />
          {live
            ? t("chat.processThinkingLive", { defaultValue: "深度思考中" })
            : t("chat.thinkingProcess", { defaultValue: "思考过程" })}
        </button>
      )}
      {expanded && (
        <div className={styles.processThinkingItem}>
          <Markdown content={item.content} isStreaming={live} />
        </div>
      )}
    </div>
  );
}

/** Thinking (foldable) + plain tool rows only (no rich plugin UI). */
function AssistantProcessSummary({
  split,
  statsSplit,
  isStreaming = false,
  isTeam = false,
  onAcpPermissionSelect,
  hideToolMedia = false,
  agentId = null,
}: AssistantProcessSummaryProps) {
  const { t } = useTranslation();
  const enterprise = isEnterpriseDesktopShell();
  const displayName = useToolDisplayNames();
  const [collapseThinking] = useCollapseThinking(isTeam);
  const [expanded, setExpanded] = useState(isStreaming && !collapseThinking);
  const prevStreaming = useRef(isStreaming);
  const prevCollapseThinking = useRef(collapseThinking);
  const { toolCount, thinkingCount } = useMemo(
    () => countProcessStats(statsSplit ?? split),
    [statsSplit, split],
  );
  const liveHint = resolveLiveProcessHint(
    split,
    isStreaming,
    t,
    enterprise ? displayName : undefined,
  );
  const decisionOnly =
    toolCount === 0 && thinkingCount === 0
      ? split.processSteps.find((step) => step.kind === "decision")
      : undefined;

  // Manual toggles hold until streaming or the display preference changes.
  // History stays collapsed, and generation respects the saved preference.
  // Only collapse when streaming ends — never flicker closed between tool rounds.
  useEffect(() => {
    if (
      prevStreaming.current === isStreaming &&
      prevCollapseThinking.current === collapseThinking
    )
      return;
    const wasStreaming = prevStreaming.current;
    prevStreaming.current = isStreaming;
    prevCollapseThinking.current = collapseThinking;
    if (isStreaming) {
      setExpanded(!collapseThinking);
      return;
    }
    if (wasStreaming) {
      setExpanded(false);
    } else if (collapseThinking) {
      setExpanded(false);
    }
  }, [isStreaming, collapseThinking]);

  if (toolCount === 0 && thinkingCount === 0) {
    // While the reply is still coming in, a lone decision would paint its own
    // line and then jump into the tool rows. Wait until the turn settles.
    if (isStreaming) return null;
    return decisionOnly?.kind === "decision" ? (
      <DecisionToolRow notice={decisionOnly.notice} />
    ) : null;
  }

  // One settled tool is already a disclosure. Keep its details one click away.
  const singleTool =
    !isStreaming &&
    toolCount === 1 &&
    split.processSteps.length === 1 &&
    split.processSteps[0].kind === "tool";
  const grouped = enterprise && !singleTool;
  const singleThinking =
    split.processSteps.length === 1 &&
    split.processSteps[0].kind === "thinking";
  const failures = grouped
    ? split.processSteps.filter(
        (step) =>
          (step.kind === "tool" &&
            (step.message.status === "error" ||
              step.message.toolData?.errorCode)) ||
          (step.kind === "decision" && step.notice.error === "request_failed"),
      ).length
    : 0;
  const stopped =
    grouped &&
    !isStreaming &&
    split.tools.some((tool) => tool.toolData?.output === undefined);
  const counts =
    grouped &&
    !(singleThinking && !toolCount) &&
    [
      thinkingCount > 0 &&
        (!liveHint || !toolCount) &&
        t("chat.processThoughts", { count: thinkingCount }),
      toolCount > 0 && t("chat.processTools", { count: toolCount }),
    ]
      .filter(Boolean)
      .join(" · ");
  const toggle = () => setExpanded((v) => !v);
  // Leave tool renderers and markdown unmounted until the log is opened.
  const steps =
    (!grouped || expanded) &&
    split.processSteps.map((step, idx) =>
      step.kind === "decision" ? (
        <DecisionToolRow key="decision" notice={step.notice} />
      ) : step.kind === "thinking" ? (
        <ThinkingStep
          key={step.item.messageId + "-thinking-" + idx}
          item={step.item}
          streaming={isStreaming}
          standalone={grouped && singleThinking}
          open={grouped ? isStreaming && !collapseThinking : expanded}
          onToggle={grouped ? undefined : toggle}
        />
      ) : (
        <div key={step.message.id} className={styles.processToolItem}>
          {step.message.toolData && (
            <ToolDetailsInline
              toolData={step.message.toolData}
              failed={step.message.status === "error"}
              isStreaming={step.message.status === "streaming" && isStreaming}
              onAcpPermissionSelect={onAcpPermissionSelect}
              hideMediaPreview={hideToolMedia}
              agentId={agentId}
            />
          )}
        </div>
      ),
    );
  return (
    <div
      className={cx(
        styles.processSummary,
        enterprise && styles.processActivity,
        grouped &&
          !isTeam &&
          liveHint &&
          !expanded &&
          styles.processActivityLive,
      )}
    >
      {grouped && (
        <button
          type="button"
          className={styles.processSummaryToggle}
          onClick={toggle}
          aria-expanded={expanded}
        >
          <ChevronRight
            size={14}
            aria-hidden
            className={cx(
              styles.processSummaryChevron,
              expanded && styles.processSummaryChevronOpen,
            )}
          />
          {liveHint && (
            <LoaderCircle
              size={13}
              aria-hidden
              className={styles.processSpinner}
            />
          )}
          <span
            className={styles.processActivityTitle}
            role={liveHint ? "status" : undefined}
            title={liveHint ?? undefined}
          >
            {liveHint ??
              (singleThinking && !toolCount
                ? t("chat.thinkingProcess")
                : t("chat.processActivity"))}
          </span>
          {failures > 0 ? (
            <span className={styles.processFailure}>
              {t("chat.processFailures", { count: failures })}
            </span>
          ) : stopped ? (
            <span>{t("chat.toolStopped")}</span>
          ) : null}
          {counts && <span className={styles.processCounts}>{counts}</span>}
        </button>
      )}
      {grouped
        ? expanded && <div className={styles.processSummaryBody}>{steps}</div>
        : steps}
      {!enterprise && liveHint ? (
        <div className={styles.processLiveHint} role="status" aria-busy="true">
          <span className={styles.processLiveLabel}>{liveHint}</span>
          <span className={styles.processLiveDots} aria-hidden="true">
            <span className={styles.thinkingDot} />
            <span className={styles.thinkingDot} />
            <span className={styles.thinkingDot} />
          </span>
        </div>
      ) : null}
    </div>
  );
}

export default memo(AssistantProcessSummary);
