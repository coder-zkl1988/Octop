import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, Folder, X } from "lucide-react";
import { Popover } from "antd";
import cx from "classnames";
import RootDirSelect from "../../Experts/components/RootDirSelect";
import { fetchFilesystemDefaults } from "../../Experts/components/agentBackendForm";
import { HOST_FS_ROOT } from "../../Experts/components/rootDirTree";
import { useToolDisplayNames } from "../hooks/toolDisplayNames";
import {
  withoutAllowTools,
  type HitlSessionPolicy,
} from "../utils/hitlSessionPolicy";
import {
  isDraftExecutionThread,
  pathTail,
  readLocalExecution,
  writeLocalExecution,
  type LocalExecutionChoice,
} from "../localExecution";
import styles from "../index.module.less";

interface WorkspaceChipProps {
  agentId: string;
  threadId?: string | null;
  /** Bridge experts choose where a new chat runs; others run in their own workspace. */
  bridge?: boolean;
  hitlPolicy?: HitlSessionPolicy;
  /** Omit when this chat has no tool-approval policy to change. */
  onHitlPolicyChange?: (policy: HitlSessionPolicy) => void;
  hitlDisabled?: boolean;
}

function samePath(left: string, right: string): boolean {
  const norm = (value: string) =>
    value.trim().replace(/\\/g, "/").replace(/\/+$/, "") || "/";
  return norm(left) === norm(right);
}

/**
 * The composer's one chip for where this chat runs and how tools are approved
 * (design: desk-chat-thread, "本地 · tabby-desktop").
 */
export default function WorkspaceChip({
  agentId,
  threadId = null,
  bridge = false,
  hitlPolicy,
  onHitlPolicyChange,
  hitlDisabled = false,
}: WorkspaceChipProps) {
  const { t } = useTranslation();
  const toolLabelOf = useToolDisplayNames();
  const [open, setOpen] = useState(false);
  const [picking, setPicking] = useState(false);
  /** The tree dropdown is portaled to ``document.body``, outside this popover. */
  const treeOpen = useRef(false);
  /** A started chat keeps the place it began in. */
  const fixed = !bridge || !isDraftExecutionThread(threadId);
  const [choice, setChoice] = useState<LocalExecutionChoice>(() =>
    readLocalExecution(agentId, threadId),
  );
  const [browse, setBrowse] = useState<{
    roots: string[];
    home: string | null;
  } | null>(null);

  useEffect(() => {
    setChoice(readLocalExecution(agentId, threadId));
  }, [agentId, threadId]);

  useEffect(() => {
    let cancelled = false;
    setBrowse(null);
    fetchFilesystemDefaults(agentId)
      .then((defaults) => {
        if (cancelled) return;
        setBrowse({
          roots: defaults.browse_roots?.length
            ? defaults.browse_roots
            : [defaults.tree_root || HOST_FS_ROOT],
          home: defaults.default_agent_workspace?.trim() || null,
        });
      })
      .catch(() => {
        if (!cancelled) setBrowse({ roots: [HOST_FS_ROOT], home: null });
      });
    return () => {
      cancelled = true;
    };
  }, [agentId]);

  const home = browse?.home ?? null;
  const local = bridge ? choice.mode === "local" : true;
  const directory = bridge ? choice.directory.trim() || home || "" : home || "";
  const usingDefault =
    !directory || (home != null && samePath(directory, home));
  const others = bridge
    ? choice.workspaces.filter(
        (path) =>
          !samePath(path, directory) && (home == null || !samePath(path, home)),
      )
    : [];

  const update = (next: LocalExecutionChoice) => {
    setChoice(next);
    writeLocalExecution(agentId, null, next);
  };
  const selectDirectory = (path: string, remember = false) => {
    const known = choice.workspaces.some((item) => samePath(item, path));
    update({
      mode: "local",
      directory: path,
      workspaces:
        remember && !known ? [...choice.workspaces, path] : choice.workspaces,
    });
    setPicking(false);
  };

  const modeLabel = local
    ? t("chat.remoteExpert.executionLocal")
    : t("chat.remoteExpert.executionCloud");
  const place = local
    ? pathTail(directory, 1) || t("chat.remoteExpert.defaultWorkspace")
    : "";
  const chipLabel = place ? `${modeLabel} · ${place}` : modeLabel;

  const toolNames =
    hitlPolicy?.mode === "allow_tools" ? hitlPolicy.tools ?? [] : [];
  const changeHitl = hitlDisabled ? undefined : onHitlPolicyChange;

  const item = (
    key: string,
    title: string,
    hint: string | null,
    active: boolean,
    onClick: (() => void) | undefined,
  ) => (
    <button
      key={key}
      type="button"
      className={cx(
        styles.workspaceChipItem,
        active && styles.workspaceChipItemActive,
      )}
      aria-pressed={active}
      disabled={!onClick}
      onClick={onClick}
    >
      <span className={styles.workspaceChipItemTitle} title={title}>
        {title}
      </span>
      {hint ? (
        <span className={styles.workspaceChipItemHint}>{hint}</span>
      ) : null}
    </button>
  );

  const content = (
    <div className={styles.workspaceChipMenu} data-testid="workspace-chip-menu">
      <div className={styles.workspaceChipLabel}>
        {t("chat.remoteExpert.executionLabel")}
      </div>
      <div className={styles.workspaceChipTabs} role="tablist">
        {(["local", "cloud"] as const).map((mode) => {
          const active = (mode === "local") === local;
          return (
            <button
              key={mode}
              type="button"
              role="tab"
              aria-selected={active}
              className={cx(
                styles.workspaceChipTab,
                active && styles.workspaceChipTabActive,
              )}
              disabled={fixed && !active}
              title={
                !bridge && !active
                  ? t("chat.remoteExpert.executionFixedHint")
                  : undefined
              }
              onClick={() => {
                if (fixed || active) return;
                update({
                  ...choice,
                  mode,
                  directory:
                    mode === "local" ? choice.directory || home || "" : "",
                });
              }}
            >
              {mode === "local"
                ? t("chat.remoteExpert.executionLocal")
                : t("chat.remoteExpert.executionCloud")}
            </button>
          );
        })}
      </div>
      {local ? (
        <>
          <div className={styles.workspaceChipLabel}>
            {t("chat.remoteExpert.workspaceLabel")}
          </div>
          {directory
            ? item(
                "current",
                directory,
                t("chat.remoteExpert.workspaceCurrent"),
                true,
                undefined,
              )
            : null}
          {!fixed
            ? others.map((path) =>
                item(path, path, null, false, () => selectDirectory(path)),
              )
            : null}
          {!fixed && home && !usingDefault
            ? item(
                "default",
                t("chat.remoteExpert.defaultWorkspace"),
                null,
                false,
                () => selectDirectory(home),
              )
            : null}
          {!fixed && browse ? (
            picking ? (
              <div className={styles.workspaceAdd}>
                <RootDirSelect
                  manage
                  treeRoots={browse.roots}
                  placeholder={t("chat.remoteExpert.executionDirectory")}
                  getPopupContainer={() => document.body}
                  onDropdownOpenChange={(next) => {
                    treeOpen.current = next;
                  }}
                  onChange={(path) => selectDirectory(path, true)}
                />
              </div>
            ) : (
              item(
                "pick",
                t("chat.remoteExpert.executionDirectory"),
                null,
                false,
                () => setPicking(true),
              )
            )
          ) : null}
        </>
      ) : null}
      {hitlPolicy && onHitlPolicyChange ? (
        <>
          <div className={styles.workspaceChipLabel}>
            {t("chat.hitl.badge")}
          </div>
          {item(
            "ask",
            t("chat.hitl.policy.ask"),
            t("chat.hitl.policy.askHint"),
            hitlPolicy.mode === "ask",
            changeHitl ? () => changeHitl({ mode: "ask" }) : undefined,
          )}
          {toolNames.length > 0 ? (
            <div
              className={cx(
                styles.workspaceChipItem,
                styles.workspaceChipItemActive,
              )}
            >
              <span className={styles.workspaceChipItemTitle}>
                {t("chat.hitl.policy.allowToolsCount", {
                  count: toolNames.length,
                })}
              </span>
              <span className={styles.workspaceChipTools}>
                {toolNames.map((name) => {
                  const label = toolLabelOf(name) || name;
                  return (
                    <span key={name} className={styles.workspaceChipTool}>
                      {label}
                      {changeHitl ? (
                        <button
                          type="button"
                          aria-label={t("chat.hitl.policy.removeTool", {
                            tool: label,
                          })}
                          onClick={() =>
                            changeHitl(withoutAllowTools(hitlPolicy, name))
                          }
                        >
                          <X size={12} aria-hidden />
                        </button>
                      ) : null}
                    </span>
                  );
                })}
              </span>
            </div>
          ) : null}
          {item(
            "all",
            t("chat.hitl.policy.allowAll"),
            t("chat.hitl.policy.allowAllHint"),
            hitlPolicy.mode === "allow_all",
            changeHitl ? () => changeHitl({ mode: "allow_all" }) : undefined,
          )}
        </>
      ) : null}
    </div>
  );

  return (
    <Popover
      trigger="click"
      placement="topLeft"
      arrow={false}
      open={open}
      onOpenChange={(next) => {
        // Clicking in the portaled directory tree is outside this popover;
        // closing here would unmount the tree under the pointer.
        if (!next && treeOpen.current) return;
        setOpen(next);
        if (!next) setPicking(false);
      }}
      overlayClassName={styles.modelPopover}
      content={content}
    >
      <button
        type="button"
        className={styles.composerChip}
        aria-label={`${t("chat.remoteExpert.executionLabel")}: ${chipLabel}`}
        title={directory || undefined}
        data-testid="composer-workspace-chip"
      >
        <Folder size={14} aria-hidden />
        <span className={styles.workspaceChipText}>{chipLabel}</span>
        <ChevronDown size={14} aria-hidden />
      </button>
    </Popover>
  );
}
