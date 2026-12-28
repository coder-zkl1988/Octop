import { useMemo, useState } from "react";
import { Image, Button } from "antd";
import { ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import { builtinToolIcon } from "../../../utils/builtinToolIcons";
import {
  collectToolMediaFromToolData,
  parseStructuredToolOutput,
} from "../../../utils/toolMediaBlocks";
import { formatToolArguments } from "../../../utils/formatToolArguments";
import {
  useToolDisplayNames,
  deferredCallTargetName,
  resolveDeferredToolLabel,
  resolveToolLabel,
} from "@/hooks/useToolDisplayNames";
import {
  buildAcpPermissionRespondMessage,
  parseAcpPermissionPrompt,
} from "../../../utils/parseAcpPermission";
import { dockFileBasename } from "../../../pages/Chat/utils/dockFilePath";
import { MessageFileCard } from "../../../pages/Chat/components/MessageFileCard";
import { parseKnowledgeCitations } from "../../../utils/parseKnowledgeCitations";
import styles from "../../../pages/Chat/index.module.less";
import type { ToolRenderProps } from "../types";

function ImageGallery({
  images,
}: {
  images: Array<{ url: string; filename?: string }>;
}) {
  return (
    <Image.PreviewGroup>
      {images.map((img, idx) => (
        <Image
          key={`${img.url}-${idx}`}
          src={img.url}
          alt={img.filename || "image"}
          style={{ maxWidth: 200, maxHeight: 160, objectFit: "cover" }}
        />
      ))}
    </Image.PreviewGroup>
  );
}

/** Disambiguate repeated file operations in the expanded activity list.
 * Only expose the basename here. Full arguments stay behind the tool button. */
function fileTarget(name: string, args: unknown): string {
  if (
    !["read_file", "ls", "edit_file", "write_file"].includes(name) ||
    !args ||
    typeof args !== "object"
  )
    return "";
  const record = args as Record<string, unknown>;
  const path = record.file_path ?? record.path;
  return typeof path === "string" ? dockFileBasename(path) : "";
}

/**
 * Built-in fallback: collapsible tool chrome + media / text / ACP permission.
 * Preserves prior ``ToolDetailsInline`` behavior for tools without a plugin UI.
 */
export function DefaultToolRenderer({
  toolName,
  displayName: displayNameProp,
  args,
  output,
  status,
  isStreaming,
  hideMediaPreview = false,
  onAcpPermissionSelect,
  agentId = null,
  textFallback,
  data,
}: ToolRenderProps) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const displayName = useToolDisplayNames();

  const toolData = useMemo(
    () => ({
      name: toolName,
      arguments:
        typeof args === "string"
          ? args
          : args !== undefined
            ? JSON.stringify(args)
            : undefined,
      output,
    }),
    [toolName, args, output],
  );

  const structuredOutput = useMemo(() => {
    const parsed = parseStructuredToolOutput(toolData.output, agentId);
    const media = collectToolMediaFromToolData(toolData, agentId);
    return {
      images: media.images,
      videos: media.videos,
      files: parsed.files,
      textOutput: parsed.textOutput,
    };
  }, [toolData, agentId]);

  const formattedArgs = useMemo(
    () => formatToolArguments(toolData.arguments || ""),
    [toolData.arguments],
  );

  let formattedOutput = structuredOutput.textOutput;
  if (!formattedOutput && textFallback) {
    formattedOutput = textFallback;
  }
  if (!formattedOutput && typeof data === "string") {
    formattedOutput = data;
  }
  if (!formattedOutput && toolData.output) {
    formattedOutput = parseKnowledgeCitations(toolData.output).text;
    try {
      formattedOutput = JSON.stringify(JSON.parse(formattedOutput), null, 2);
    } catch {
      // keep as-is
    }
  } else if (formattedOutput) {
    formattedOutput = parseKnowledgeCitations(formattedOutput).text;
  }

  const hasMediaPreview =
    structuredOutput.images.length > 0 || structuredOutput.videos.length > 0;
  const hasResult = toolData.output !== undefined;
  const stopped = status === "cancelled";
  const completed =
    status === "done" ||
    status === "error" ||
    hasResult ||
    (!isStreaming && hasMediaPreview);
  const running =
    !stopped && !completed && (status === "running" || isStreaming);
  const mediaOnly =
    completed &&
    hasMediaPreview &&
    !structuredOutput.textOutput &&
    structuredOutput.files.length === 0;
  const acpPermission = useMemo(
    () =>
      toolName === "acp_runner"
        ? parseAcpPermissionPrompt(toolData.output, toolData.arguments)
        : null,
    [toolData.arguments, toolName, toolData.output],
  );
  const statusLabel =
    acpPermission && onAcpPermissionSelect && !isStreaming
      ? t("common.pending", "Pending")
      : status === "error"
        ? t("chat.toolFailed")
        : stopped
          ? t("chat.toolStopped", "Stopped")
          : completed
            ? t("common.done", "Done")
            : running
              ? t("common.running", "Running")
              : t("common.pending", "Pending");
  const deferredLabel = resolveDeferredToolLabel(toolName, args, displayName);
  const deferredTarget = deferredCallTargetName(args);
  const target = fileTarget(toolName, args);
  const ToolIcon = builtinToolIcon(
    deferredLabel && deferredTarget ? deferredTarget : toolName,
  );

  return (
    <div className={styles.inlineToolBlock}>
      <button
        type="button"
        className={cx(
          styles.inlineToolSummary,
          running && styles.inlineToolSummaryRunning,
        )}
        onClick={() => setExpanded((v) => !v)}
        data-status={status}
        aria-expanded={expanded}
        aria-busy={running || undefined}
      >
        <span
          className={styles.inlineToolIcon}
          aria-label={t("chatUsage.tool", "Tool")}
        >
          <ToolIcon size={14} strokeWidth={2.2} aria-hidden />
        </span>
        <code className={styles.inlineToolName}>
          {deferredLabel ??
            resolveToolLabel(toolName, displayNameProp, displayName)}
        </code>
        {target && <bdi className={styles.processFileTarget}>{target}</bdi>}
        {running ? (
          <span
            data-slot="ai-tool-live-dots"
            className={styles.inlineToolLiveDots}
            aria-hidden
          >
            <span className={styles.thinkingDot} />
            <span className={styles.thinkingDot} />
            <span className={styles.thinkingDot} />
          </span>
        ) : null}
        <span
          data-slot="ai-tool-status"
          className={cx(
            "ml-auto",
            styles.inlineToolStatus,
            status === "error" && styles.processFailure,
          )}
          aria-live="polite"
        >
          {statusLabel}
        </span>
        <ChevronRight
          size={14}
          className={cx(
            styles.inlineToolChevron,
            expanded && styles.inlineToolChevronOpen,
          )}
        />
      </button>
      {acpPermission && onAcpPermissionSelect && !isStreaming && (
        <div className={styles.inlineToolSection}>
          <div className={styles.inlineToolSectionLabel}>
            {t("acp.chatPermissionTitle", "外部 Agent 需要权限确认")}
          </div>
          <p className={styles.inlineToolHint}>{acpPermission.title}</p>
          <div className={styles.acpPermissionActions}>
            {acpPermission.options.map((opt) => (
              <Button
                key={opt.id}
                size="small"
                type="default"
                onClick={() =>
                  onAcpPermissionSelect(
                    buildAcpPermissionRespondMessage(
                      acpPermission.runner,
                      opt.id,
                    ),
                  )
                }
              >
                {opt.title}
              </Button>
            ))}
          </div>
        </div>
      )}

      {!hideMediaPreview && structuredOutput.images.length > 0 && (
        <div className={styles.inlineToolMediaPreview}>
          <ImageGallery images={structuredOutput.images} />
        </div>
      )}
      {!hideMediaPreview && structuredOutput.videos.length > 0 && (
        <div className={styles.inlineToolMediaPreview}>
          {structuredOutput.videos.map((video, idx) => (
            <video
              key={`${video.url}-${idx}`}
              className={styles.toolMediaVideo}
              src={video.url}
              controls
              preload="metadata"
              playsInline
            />
          ))}
        </div>
      )}
      {!hideMediaPreview && structuredOutput.files.length > 0 && (
        <div className={styles.inlineToolMediaPreview}>
          <div className={styles.messageFiles}>
            {structuredOutput.files.map((file, idx) => (
              <MessageFileCard
                key={`${file.url}-${idx}`}
                url={file.url}
                filename={file.filename}
                agentId={agentId}
              />
            ))}
          </div>
        </div>
      )}

      {expanded && (
        <div className={styles.inlineToolDetails}>
          {toolData.arguments !== undefined && (
            <div className={styles.inlineToolSection}>
              <div className={styles.inlineToolSectionLabel}>
                {t("chatUsage.arguments", "Arguments")}
              </div>
              <pre className={styles.inlineToolCode}>{formattedArgs}</pre>
            </div>
          )}
          {(hasResult || (!isStreaming && hasMediaPreview)) && !mediaOnly && (
            <div className={styles.inlineToolSection}>
              <div className={styles.inlineToolSectionLabel}>
                {t("chatUsage.result", "Result")}
              </div>
              {formattedOutput ? (
                <pre className={styles.inlineToolCode}>{formattedOutput}</pre>
              ) : (
                <pre className={styles.inlineToolCode}>
                  [{t("chatUsage.mediaOutput", "Media output")}]
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
