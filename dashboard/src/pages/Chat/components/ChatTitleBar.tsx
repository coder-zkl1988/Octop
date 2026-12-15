import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Dropdown, Switch } from "antd";
import type { MenuProps } from "antd";
import { useTranslation } from "react-i18next";
import {
  Activity,
  MoreVertical,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  PinOff,
  Pencil,
  Trash2,
  GitFork,
  Link2,
  Share2,
  UserRound,
  Waypoints,
} from "lucide-react";
import { useEnterpriseSettingsModal } from "../../../enterprise/SettingsModalContext";
import { isEnterpriseDesktopShell } from "../../../utils/enterpriseShell";
import { confirmDeleteConversation } from "../utils/deleteConversation";
import type { Session } from "../hooks/useSessions";
import SessionChannelIcon from "./SessionChannelIcon";
import SessionShareMark from "./SessionShareMark";
import TeamChatBadge from "./TeamChatBadge";
import RemoteExpertHint from "./RemoteExpertHint";
import styles from "../index.module.less";
import ExpertAgentAvatar from "./ExpertAgentAvatar";
import { isImeComposing } from "../../../utils/ime";
import { useCollapseThinking } from "../hooks/useCollapseThinking";

interface ChatTitleBarProps {
  session: Session;
  title: string;
  onRename: (id: string, name: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onFork: (id: string) => void;
  onDelete: (
    id: string,
    compact: boolean,
  ) => void | Promise<boolean | null | void>;
  /** Owner-only. Opens the read-only share-link dialog. */
  onShare?: () => void;
  /** Owner-only, when the expert can be shared with other users. */
  onContribute?: (contributed: boolean) => void;
  forkDisabled?: boolean;
  forkDisabledHint?: string;
  isTeam?: boolean;
  agent?: {
    name?: string | null;
    icon_url?: string | null;
    icon_name?: string | null;
    color?: string | null;
    bridge?: boolean | null;
    bridge_connection_name?: string | null;
    bridge_connection_icon?: string | null;
  } | null;
  /** Top-right control, usually the side-panel toggle. */
  sideSlot?: ReactNode;
  /** Optional profile drawer opener (used in enterprise mode where float rail is hidden). */
  onOpenProfile?: () => void;
  /** Optional trajectory drawer opener (used in enterprise mode where float rail is hidden). */
  onOpenTrajectory?: () => void;
}

export function ChatSidePanelToggle({
  open,
  disabled = false,
  disabledHint,
  onToggle,
}: {
  open: boolean;
  disabled?: boolean;
  disabledHint?: string;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const enterpriseShell = isEnterpriseDesktopShell();
  const label = open
    ? t("chat.closeSidePanel", "收起侧栏")
    : t("chat.openSidePanel", "展开侧栏");

  return (
    <span
      className={styles.chatSideToggleWrap}
      title={disabled ? disabledHint : label}
    >
      <button
        type="button"
        className={
          enterpriseShell ? styles.chatTitleToolBtn : styles.chatSideToggle
        }
        onClick={onToggle}
        disabled={disabled}
        aria-label={label}
        aria-expanded={open}
      >
        {open ? (
          <PanelRightClose size={16} strokeWidth={1.8} aria-hidden />
        ) : (
          <PanelRightOpen size={16} strokeWidth={1.8} aria-hidden />
        )}
        {!enterpriseShell && (
          <span className={styles.chatSideToggleLabel}>
            {t("chat.workspacePanel", "工作区")}
          </span>
        )}
      </button>
    </span>
  );
}

export default function ChatTitleBar({
  session,
  title,
  onRename,
  onPin,
  onFork,
  onDelete,
  onShare,
  onContribute,
  forkDisabled,
  forkDisabledHint,
  isTeam = false,
  agent = null,
  sideSlot = null,
  onOpenProfile,
  onOpenTrajectory,
}: ChatTitleBarProps) {
  const { t } = useTranslation();
  const { openSettings } = useEnterpriseSettingsModal();
  const enterpriseShell = isEnterpriseDesktopShell();
  const [collapseThinking, setCollapseThinking] = useCollapseThinking(isTeam);
  const [isEditing, setIsEditing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [editValue, setEditValue] = useState(title);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditing) setEditValue(title);
  }, [title, isEditing]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  const commitEdit = useCallback(() => {
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== session.name) {
      onRename(session.id, trimmed);
    } else {
      setEditValue(title);
    }
    setIsEditing(false);
  }, [editValue, session.id, session.name, onRename, title]);

  const collapseLabel = t(
    enterpriseShell ? "chat.collapseProcess" : "chat.collapseThinking",
  );
  const owned = session.owned !== false;
  const canShare = Boolean(onShare) && owned;
  const canContribute = Boolean(onContribute) && owned;
  const menuItems: MenuProps["items"] = useMemo(
    () => [
      {
        key: "collapse-thinking",
        label: collapseLabel,
        title: t(
          enterpriseShell
            ? "chat.collapseProcessHint"
            : "chat.collapseThinkingHint",
        ),
        icon: (
          <Switch
            size="small"
            checked={collapseThinking}
            tabIndex={-1}
            aria-label={collapseLabel}
          />
        ),
        onClick: () => setCollapseThinking(!collapseThinking),
      },
      ...(enterpriseShell && (onOpenProfile || onOpenTrajectory)
        ? [
            ...(onOpenProfile
              ? [
                  {
                    key: "agent-profile",
                    label: t("chat.openExpertProfile", "专家资料"),
                    icon: <UserRound size={14} />,
                    onClick: () => onOpenProfile(),
                  },
                ]
              : []),
            ...(onOpenTrajectory
              ? [
                  {
                    key: "trajectory",
                    label: t("chat.openTrajectory", "运行轨迹"),
                    icon: <Activity size={14} />,
                    onClick: () => onOpenTrajectory(),
                  },
                ]
              : []),
          ]
        : []),
      { type: "divider" },
      ...(canShare
        ? [
            {
              key: "share",
              label: t("chat.publicShare.action", "分享链接"),
              icon: <Link2 size={14} />,
              onClick: () => onShare?.(),
            },
          ]
        : []),
      ...(canContribute
        ? [
            {
              key: "contribute",
              label: session.contributed
                ? t("chat.uncontribute", "取消共享")
                : t("chat.contribute", "共享会话"),
              icon: <Share2 size={14} />,
              onClick: () => onContribute?.(!session.contributed),
            },
          ]
        : []),
      {
        key: "pin",
        label: session.pinned
          ? t("chat.unpin", "取消置顶")
          : t("chat.pin", "置顶"),
        icon: session.pinned ? <PinOff size={14} /> : <Pin size={14} />,
        onClick: () => onPin(session.id, !session.pinned),
      },
      {
        key: "fork",
        label: t("chat.fork", "分叉"),
        icon: <GitFork size={14} />,
        disabled: forkDisabled,
        title: forkDisabled && forkDisabledHint ? forkDisabledHint : undefined,
        onClick: () => onFork(session.id),
      },
      {
        key: "rename",
        label: t("common.rename"),
        icon: <Pencil size={14} />,
        onClick: () => setIsEditing(true),
      },
      {
        key: "delete",
        label: t("common.delete"),
        icon: <Trash2 size={14} />,
        danger: true,
        onClick: () => {
          confirmDeleteConversation(t, (compact) =>
            onDelete(session.id, compact),
          );
        },
      },
    ],
    [
      collapseLabel,
      collapseThinking,
      setCollapseThinking,
      session.id,
      session.pinned,
      onPin,
      onFork,
      onDelete,
      canShare,
      onShare,
      canContribute,
      onContribute,
      session.contributed,
      forkDisabled,
      forkDisabledHint,
      enterpriseShell,
      onOpenProfile,
      onOpenTrajectory,
      t,
    ],
  );

  return (
    <div className={styles.chatTitleBar}>
      <div className={styles.chatTitleLeft}>
        <SessionChannelIcon
          channelType={session.channelType}
          size={13}
          className={styles.chatTitleLeadingIcon}
        />
        <div className={styles.chatTitleCluster}>
          {isEditing ? (
            <input
              ref={inputRef}
              className={styles.chatTitleInput}
              value={editValue}
              onChange={(e) => setEditValue(e.target.value)}
              onBlur={commitEdit}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return;
                if (e.key === "Enter") commitEdit();
                if (e.key === "Escape") {
                  setEditValue(title);
                  setIsEditing(false);
                }
              }}
            />
          ) : (
            <div className={styles.chatTitleHeading}>
              <h1 className={styles.chatTitleText} title={title}>
                {title}
              </h1>
              <SessionShareMark
                contributed={session.contributed}
                owned={session.owned}
              />
              <TeamChatBadge show={isTeam} />
              <RemoteExpertHint agent={agent} />
              {!isTeam && agent?.name ? (
                <span
                  className={styles.chatTitleExpert}
                  title={agent.name}
                  role={onOpenProfile ? "button" : undefined}
                  tabIndex={onOpenProfile ? 0 : undefined}
                  style={onOpenProfile ? { cursor: "pointer" } : undefined}
                  onClick={onOpenProfile}
                  onKeyDown={
                    onOpenProfile
                      ? (e) => {
                          if (e.key === "Enter") onOpenProfile();
                        }
                      : undefined
                  }
                >
                  <ExpertAgentAvatar
                    iconName={agent.icon_name}
                    iconUrl={agent.icon_url}
                    color={agent.color}
                    size={16}
                    iconSize={10}
                  />
                  <span className={styles.chatTitleExpertName}>
                    {agent.name}
                  </span>
                </span>
              ) : null}
              {session.pinned ? (
                <Pin
                  size={13}
                  strokeWidth={2}
                  className={styles.chatTitlePinMark}
                  aria-hidden
                />
              ) : null}
            </div>
          )}
          <div
            className={
              isEditing || moreOpen
                ? `${styles.chatTitleActions} ${styles.chatTitleActionsOpen}`
                : styles.chatTitleActions
            }
          >
            <button
              type="button"
              className={styles.chatTitleEditBtn}
              onClick={() => setIsEditing(true)}
              onPointerDown={(event) => {
                // 避免失焦解除禁用后，同一次点击又重新打开编辑。
                if (isEditing) event.preventDefault();
              }}
              disabled={isEditing}
              aria-label={t("common.edit")}
              title={t("common.edit")}
            >
              <Pencil size={14} strokeWidth={2} aria-hidden />
            </button>
          </div>
        </div>
      </div>
      <div className={styles.chatTitleTools}>
        {enterpriseShell && !isTeam ? (
          <button
            type="button"
            className={styles.chatTitleToolBtn}
            onClick={() => openSettings("channels")}
            aria-label={t(
              "enterpriseShell.settings.sections.channels",
              "远程通道",
            )}
            title={t(
              "enterpriseShell.chat.remoteChannelTooltip",
              "配置当前专家的远程消息通道",
            )}
          >
            <Waypoints size={15} strokeWidth={1.8} aria-hidden />
          </button>
        ) : null}
        {canShare ? (
          <button
            type="button"
            className={styles.chatTitleToolBtn}
            onClick={() => onShare?.()}
            aria-label={t("chat.publicShare.action", "分享链接")}
            title={t("chat.publicShare.action", "分享链接")}
          >
            <Share2 size={14} strokeWidth={1.8} aria-hidden />
          </button>
        ) : null}
        {sideSlot}
        <Dropdown
          menu={{ items: menuItems }}
          trigger={["click"]}
          placement="bottomRight"
          open={moreOpen}
          onOpenChange={setMoreOpen}
        >
          <button
            type="button"
            className={styles.chatTitleToolBtn}
            aria-label={t("common.more", "更多")}
          >
            <MoreVertical size={14} strokeWidth={2} aria-hidden />
          </button>
        </Dropdown>
      </div>
    </div>
  );
}
